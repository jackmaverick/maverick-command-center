import { cachedReport } from "@/lib/report-cache";
import { NextRequest, NextResponse } from "next/server";
import { query, queryReadOnly } from "@/lib/db";
import { getDateRange, isValidPeriodKey, type PeriodKey } from "@/lib/dates";
import { SEGMENT_SQL, segmentWhereClause } from "@/lib/segment";
import { TRADE_CF_YES_VALUES } from "@/lib/constants";
import type { Segment, TradeFilter } from "@/lib/constants";
import {
  SIGNED_ESTIMATE_AT_SQL,
  SIGNED_ESTIMATE_WHERE_SQL,
  resolveCloseRateMonth,
} from "@/lib/sales-period";
import { evictServerCache, withServerCache, DEFAULT_TTL_MS } from "@/lib/server-cache";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

/** Warranty is excluded from /sales by standing rule. */
const VALID_SEGMENTS: Segment[] = [
  "real_estate",
  "retail",
  "insurance",
  "repairs",
];

/** Added to every query that touches v_jobs_clean to exclude Warranty. */
const EXCLUDE_WARRANTY_SQL = `j.record_type_name <> 'Warranty'`;

/** Production/field — not a sales rep. Excluded from rep-level /sales metrics only. */
const EXCLUDED_REP_NAMES_SQL = `LOWER(BTRIM(COALESCE(sales_job.sales_rep_name, ''))) <> 'jose franco'`;
const EXCLUDED_ESTIMATE_REP_NAMES_SQL = `LOWER(BTRIM(COALESCE(estimate.sales_rep_name, ''))) <> 'jose franco'`;

/**
 * Cycle days: created_at → first sold_at or signed-estimate timestamp.
 * Drop negatives (backfill anomalies) and absurd outliers (>= 365 days).
 */
const CYCLE_DAYS_EXPR = `EXTRACT(EPOCH FROM (
  COALESCE(sales_job.sold_at, signed_est.first_signed_at) - sales_job.created_at
)) / 86400.0`;

const CYCLE_VALID_SQL = `
  COALESCE(sales_job.sold_at, signed_est.first_signed_at) IS NOT NULL
  AND COALESCE(sales_job.sold_at, signed_est.first_signed_at) >= sales_job.created_at
  AND ${CYCLE_DAYS_EXPR} < 365
`;

const SIGNED_EST_LATERAL = `
  LEFT JOIN LATERAL (
    SELECT MIN(${SIGNED_ESTIMATE_AT_SQL}) AS first_signed_at
    FROM public.estimates estimate
    WHERE estimate.job_jnid = sales_job.job_jnid
      AND ${SIGNED_ESTIMATE_WHERE_SQL}
  ) signed_est ON true
`;

type RepCoreRow = {
  rep_id: string;
  rep_name: string;
  total_jobs: string;
  sold_jobs: string;
  lost_jobs: string;
  fallback_jobs: string;
  avg_cycle_days: string | null;
  cycle_sample_n: string;
};

type RepSignedRow = {
  rep_id: string;
  rep_name: string;
  signed_count: string;
  signed_total: string;
};

type RepSegmentRow = {
  rep_id: string;
  segment: Segment;
  total_jobs: string;
  sold_jobs: string;
};

type SameMonthCloseRow = {
  clean_leads: string;
  same_month_net_sold: string;
};

type ProtectedCloseRow = {
  held_n: string;
  held_sold_n: string;
  protected_close_rate_pct: string | null;
  true_gross_close_rate_pct: string | null;
  net_sold_n: string;
  clean_leads: string;
};

function buildTradeFilter(trade: TradeFilter): string {
  if (trade === "all") return "";
  if (trade === "none") {
    return `AND (${Object.entries(TRADE_CF_YES_VALUES)
      .map(
        ([field, yesValue]) =>
          `j.${field} IS DISTINCT FROM '${yesValue.replace(/'/g, "''")}'`
      )
      .join(" AND ")})`;
  }

  const tradeMap = {
    roof: { field: "cf_string_24", value: "🏠 Y" },
    gutters: { field: "cf_string_26", value: "💧Y" },
    windows: { field: "cf_string_27", value: "🪟 Y" },
  } as const;
  const config = tradeMap[trade as keyof typeof tradeMap];
  return config
    ? `AND j.${config.field} = '${config.value.replace(/'/g, "''")}'`
    : "";
}

function round1(value: number): number {
  return Math.round(value * 10) / 10;
}

function round2(value: number): number {
  return Math.round(value * 100) / 100;
}

async function loadReport(request: NextRequest) {
  try {
    const { searchParams } = new URL(request.url);
    const requestedPeriod = searchParams.get("period") ?? "reference";
    if (!isValidPeriodKey(requestedPeriod)) {
      return NextResponse.json({ error: "Invalid period" }, { status: 400 });
    }
    const period = requestedPeriod as PeriodKey;
    const segment = (searchParams.get("segment") as Segment | null) || null;
    const repJnid = searchParams.get("rep_jnid") || null;
    const tradeParam = searchParams.get("trade") || searchParams.get("roofOnly");
    const trade: TradeFilter =
      tradeParam === "1" || tradeParam === "true"
        ? "roof"
        : ["all", "none", "roof", "gutters", "windows"].includes(
              tradeParam || ""
            )
          ? (tradeParam as TradeFilter)
          : "all";

    if (segment && !VALID_SEGMENTS.includes(segment)) {
      return NextResponse.json({ error: "Invalid segment" }, { status: 400 });
    }

    const range = getDateRange(period);
    const closeMonth = resolveCloseRateMonth(period);
    const cacheKey = `sales:${range.start.toISOString()}:${period}:${segment ?? ""}:${repJnid ?? ""}:${trade}`;

    // Jobs enter the period when they have a signed estimate in-window
    // (accrual / contract-signed basis), not by job created_at or invoice date.
    // Warranty is excluded from /sales by Jack's standing rule.
    const jobPeriodConditions = [
      `EXISTS (
         SELECT 1
         FROM public.estimates estimate
         WHERE estimate.job_jnid = sales_job.job_jnid
           AND ${SIGNED_ESTIMATE_WHERE_SQL}
           AND ${SIGNED_ESTIMATE_AT_SQL} >= $1::timestamptz
           AND ${SIGNED_ESTIMATE_AT_SQL} < $2::timestamptz
       )`,
      EXCLUDED_REP_NAMES_SQL,
      EXCLUDE_WARRANTY_SQL,
    ];
    const params: unknown[] = [
      range.start.toISOString(),
      range.end.toISOString(),
    ];
    let index = 3;

    if (segment) {
      jobPeriodConditions.push(segmentWhereClause(index));
      params.push(segment);
      index++;
    }
    if (repJnid === "unassigned") {
      jobPeriodConditions.push("sales_job.sales_rep_jnid IS NULL");
    } else if (repJnid) {
      jobPeriodConditions.push(`sales_job.sales_rep_jnid = $${index}`);
      params.push(repJnid);
      index++;
    }

    const tradeFilter = buildTradeFilter(trade);
    if (tradeFilter) {
      jobPeriodConditions.push(tradeFilter.replace(/^AND /, ""));
    }
    const where = jobPeriodConditions.join(" AND ");

    const signedWhereParts = [
      SIGNED_ESTIMATE_WHERE_SQL,
      `${SIGNED_ESTIMATE_AT_SQL} >= $1::timestamptz`,
      `${SIGNED_ESTIMATE_AT_SQL} < $2::timestamptz`,
      EXCLUDED_ESTIMATE_REP_NAMES_SQL,
    ];
    const signedQueryParams: unknown[] = [
      range.start.toISOString(),
      range.end.toISOString(),
    ];
    let sIdx = 3;
    // Always join v_jobs_clean so we can apply the Warranty exclusion.
    const signedJobJoin = "JOIN metrics.v_jobs_clean j ON j.jnid = estimate.job_jnid";
    signedWhereParts.push(EXCLUDE_WARRANTY_SQL);
    if (segment) {
      signedWhereParts.push(segmentWhereClause(sIdx));
      signedQueryParams.push(segment);
      sIdx++;
    }
    if (repJnid === "unassigned") {
      signedWhereParts.push("estimate.sales_rep_jnid IS NULL");
    } else if (repJnid) {
      signedWhereParts.push(`estimate.sales_rep_jnid = $${sIdx}`);
      signedQueryParams.push(repJnid);
      sIdx++;
    }
    if (tradeFilter) {
      signedWhereParts.push(tradeFilter.replace(/^AND /, ""));
    }
    const signedWhere = signedWhereParts.join(" AND ");

    const payload = await withServerCache(cacheKey, DEFAULT_TTL_MS, async () => {
    const [
      coreRows,
      signedRows,
      segmentRows,
      sameMonthRows,
      protectedRows,
    ] = await Promise.all([
      query<RepCoreRow>(
        `SELECT
           COALESCE(sales_job.sales_rep_jnid, 'unassigned') AS rep_id,
           MAX(sales_job.sales_rep_name) AS rep_name,
           COUNT(*)::text AS total_jobs,
           COUNT(*) FILTER (WHERE sales_job.sold)::text AS sold_jobs,
           COUNT(*) FILTER (WHERE sales_job.closed_lost)::text AS lost_jobs,
           COUNT(*) FILTER (
             WHERE sales_job.rep_source IN ('estimate_rep', 'job_owner')
           )::text AS fallback_jobs,
           ROUND(AVG(${CYCLE_DAYS_EXPR}) FILTER (WHERE ${CYCLE_VALID_SQL})::numeric, 1)::text
             AS avg_cycle_days,
           COUNT(*) FILTER (WHERE ${CYCLE_VALID_SQL})::text AS cycle_sample_n
         FROM metrics.v_sales_metrics_jobs sales_job
         JOIN metrics.v_jobs_clean j ON j.jnid = sales_job.job_jnid
         ${SIGNED_EST_LATERAL}
         WHERE ${where}
         GROUP BY COALESCE(sales_job.sales_rep_jnid, 'unassigned')
         ORDER BY MAX(sales_job.sales_rep_name)`,
        params
      ),
      query<RepSignedRow>(
        `SELECT
           COALESCE(estimate.sales_rep_jnid, 'unassigned') AS rep_id,
           MAX(estimate.sales_rep_name) AS rep_name,
           COUNT(*)::text AS signed_count,
           COALESCE(SUM(estimate.total), 0)::text AS signed_total
         FROM public.estimates estimate
         ${signedJobJoin}
         WHERE ${signedWhere}
         GROUP BY COALESCE(estimate.sales_rep_jnid, 'unassigned')`,
        signedQueryParams
      ),
      query<RepSegmentRow>(
        `SELECT
           COALESCE(sales_job.sales_rep_jnid, 'unassigned') AS rep_id,
           (${SEGMENT_SQL})::text AS segment,
           COUNT(*)::text AS total_jobs,
           COUNT(*) FILTER (WHERE sales_job.sold)::text AS sold_jobs
         FROM metrics.v_sales_metrics_jobs sales_job
         JOIN metrics.v_jobs_clean j ON j.jnid = sales_job.job_jnid
         WHERE ${where}
         GROUP BY
           COALESCE(sales_job.sales_rep_jnid, 'unassigned'),
           segment`,
        params
      ),
      // Same-month Monthly Close Rate (company-wide, not rep-scoped).
      // Warranty excluded by standing rule.
      withServerCache(`sales:same-month:${closeMonth.monthStart}`, DEFAULT_TTL_MS, () => queryReadOnly<SameMonthCloseRow>(
        `WITH bounds AS (
           SELECT $1::date AS month_start, $2::date AS month_end_exclusive
         ),
         leads AS (
           SELECT COUNT(*)::int AS clean_leads
           FROM metrics.v_csr_clean_leads l
           CROSS JOIN bounds b
           WHERE l.created_ct >= b.month_start
             AND l.created_ct < b.month_end_exclusive
             AND COALESCE(l.record_type_name, '') <> 'Warranty'
         ),
         same_month_sold AS (
           SELECT COUNT(*)::int AS same_month_net_sold
           FROM metrics.v_csr_sold_jobs s
           JOIN metrics.v_csr_clean_leads l ON l.job_jnid = s.job_jnid
           CROSS JOIN bounds b
           WHERE NOT COALESCE(s.canceled, false)
             AND COALESCE(l.record_type_name, '') <> 'Warranty'
             AND l.created_ct >= b.month_start
             AND l.created_ct < b.month_end_exclusive
             AND date_trunc(
                   'month',
                   (s.sold_at AT TIME ZONE 'America/Chicago')::date
                 )::date = b.month_start
         )
         SELECT
           l.clean_leads::text AS clean_leads,
           s.same_month_net_sold::text AS same_month_net_sold
         FROM leads l
         CROSS JOIN same_month_sold s`,
        [closeMonth.monthStart, closeMonth.monthEndExclusive]
      )),
      // Protected & lifetime true-gross close rate — sum across non-Warranty record types
      // rather than reading the pre-rolled 'ALL' row (which includes Warranty).
      withServerCache(`sales:protected:${closeMonth.monthStart}`, DEFAULT_TTL_MS, () => queryReadOnly<ProtectedCloseRow>(
        `SELECT
           SUM(held_n)::text AS held_n,
           SUM(held_sold_n)::text AS held_sold_n,
           CASE
             WHEN SUM(held_n) > 0
             THEN ROUND(SUM(held_sold_n)::numeric / SUM(held_n) * 100, 1)::text
             ELSE NULL
           END AS protected_close_rate_pct,
           CASE
             WHEN SUM(clean_leads) > 0
             THEN ROUND(SUM(net_sold_n)::numeric / SUM(clean_leads) * 100, 1)::text
             ELSE NULL
           END AS true_gross_close_rate_pct,
           SUM(net_sold_n)::text AS net_sold_n,
           SUM(clean_leads)::text AS clean_leads
         FROM metrics.v_true_close_rate_monthly
         WHERE record_type NOT IN ('ALL', 'Warranty')
           AND month_start = $1::date`,
        [closeMonth.monthStart],
        10_000
      )).catch((error) => {
        console.error("[sales] Appointment close rate unavailable", error instanceof Error ? error.message : "Query failed");
        return null;
      }),
    ]);

    const signedByRep = new Map(
      signedRows.map((row) => [
        row.rep_id,
        {
          count: parseInt(row.signed_count, 10) || 0,
          total: parseFloat(row.signed_total) || 0,
          name: row.rep_name,
        },
      ])
    );
    const coreByRep = new Map(coreRows.map((row) => [row.rep_id, row]));
    const segmentByRep = new Map<string, Record<string, number>>();
    for (const row of segmentRows) {
      const rates = segmentByRep.get(row.rep_id) ?? {};
      const total = parseInt(row.total_jobs, 10) || 0;
      const sold = parseInt(row.sold_jobs, 10) || 0;
      rates[row.segment] = total > 0 ? round1((sold / total) * 100) : 0;
      segmentByRep.set(row.rep_id, rates);
    }

    const repIds = new Set([
      ...coreRows.map((row) => row.rep_id),
      ...signedRows.map((row) => row.rep_id),
    ]);
    const reps = Array.from(repIds).map((repId) => {
      const row = coreByRep.get(repId);
      const signed = signedByRep.get(repId);
      const totalJobs = parseInt(row?.total_jobs ?? "0", 10) || 0;
      const wonJobs = parseInt(row?.sold_jobs ?? "0", 10) || 0;
      const cycleSampleN = parseInt(row?.cycle_sample_n ?? "0", 10) || 0;
      const avgCycleDays =
        cycleSampleN > 0 && row?.avg_cycle_days != null
          ? round1(parseFloat(row.avg_cycle_days) || 0)
          : null;

      return {
        repId,
        repName: row?.rep_name ?? signed?.name ?? "Unassigned",
        totalJobs,
        wonJobs,
        lostJobs: parseInt(row?.lost_jobs ?? "0", 10) || 0,
        closeRate: totalJobs > 0 ? round1((wonJobs / totalJobs) * 100) : 0,
        segmentCloseRates: segmentByRep.get(repId) ?? {},
        // Keep `revenue` key for existing UI/sort; value is signed-estimate $.
        revenue: round2(signed?.total ?? 0),
        estimatesSignedCount: signed?.count ?? 0,
        estimatesSignedTotal: round2(signed?.total ?? 0),
        avgCycleDays,
        cycleSampleN,
        fallbackAssignments: parseInt(row?.fallback_jobs ?? "0", 10) || 0,
        statusConversions: [],
        followUpMetrics: {
          avgAfterEstimate: 0,
          avgAfterAppointment: 0,
          jobsWithZeroFollowUp: 0,
        },
        timeBetweenStatuses: [],
      };
    });

    reps.sort((a, b) => b.estimatesSignedTotal - a.estimatesSignedTotal);

    const totalJobs = reps.reduce((sum, rep) => sum + rep.totalJobs, 0);
    const totalWon = reps.reduce((sum, rep) => sum + rep.wonJobs, 0);
    const totalEstimatesSignedCount = reps.reduce(
      (sum, rep) => sum + rep.estimatesSignedCount,
      0
    );
    const totalEstimatesSignedTotal = round2(
      reps.reduce((sum, rep) => sum + rep.estimatesSignedTotal, 0)
    );

    // Weighted top-level cycle average across reps with valid samples.
    let cycleWeightedSum = 0;
    let cycleSampleN = 0;
    for (const rep of reps) {
      if (rep.avgCycleDays != null && rep.cycleSampleN > 0) {
        cycleWeightedSum += rep.avgCycleDays * rep.cycleSampleN;
        cycleSampleN += rep.cycleSampleN;
      }
    }
    const avgCycleTimeDays =
      cycleSampleN > 0 ? round1(cycleWeightedSum / cycleSampleN) : null;

    const sameMonth = sameMonthRows[0];
    const cleanLeads = parseInt(sameMonth?.clean_leads ?? "0", 10) || 0;
    const sameMonthNetSold =
      parseInt(sameMonth?.same_month_net_sold ?? "0", 10) || 0;
    const monthlyCloseRate =
      cleanLeads > 0 ? round1((sameMonthNetSold / cleanLeads) * 100) : 0;

    const protectedRow = protectedRows?.[0];
    const heldN = parseInt(protectedRow?.held_n ?? "0", 10) || 0;
    const heldSoldN = parseInt(protectedRow?.held_sold_n ?? "0", 10) || 0;
    const protectedCloseRate =
      protectedRow?.protected_close_rate_pct != null
        ? round1(parseFloat(protectedRow.protected_close_rate_pct) || 0)
        : heldN > 0
          ? round1((heldSoldN / heldN) * 100)
          : 0;
    const lifetimeTrueGrossCloseRate =
      protectedRow?.true_gross_close_rate_pct != null
        ? round1(parseFloat(protectedRow.true_gross_close_rate_pct) || 0)
        : null;
    const lifetimeNetSold = parseInt(protectedRow?.net_sold_n ?? "0", 10) || 0;
    const lifetimeCleanLeads =
      parseInt(protectedRow?.clean_leads ?? "0", 10) || 0;

      return {
        period: {
          key: period,
          label: range.label,
          start: range.start.toISOString(),
          end: range.end.toISOString(),
          timeZone: "America/Chicago",
          basis: "estimate_signed",
          basisNote:
            "Rep/period metrics use estimate-signed accrual: COALESCE(date_signed, jn_date_status_change) on Approved/Invoiced estimates (America/Chicago).",
        },
        filters: { segment, rep: repJnid, trade },
        summary: {
          totalEstimatesSignedCount,
          totalEstimatesSignedTotal,
          // Back-compat alias (pipeline / older clients).
          totalRevenue: totalEstimatesSignedTotal,
          monthlyCloseRate,
          monthlyCloseRateMonth: closeMonth.label,
          monthlyCloseRateMonthStart: closeMonth.monthStart,
          monthlyCloseSample: {
            cleanLeads,
            sameMonthNetSold,
          },
          protectedCloseRate: protectedRow ? protectedCloseRate : null,
          protectedCloseSample: protectedRow ? { heldN, heldSoldN } : null,
          lifetimeTrueGrossCloseRate,
          lifetimeTrueGrossSample: {
            cleanLeads: lifetimeCleanLeads,
            netSold: lifetimeNetSold,
          },
          trueGrossTargetLowPct: 14,
          trueGrossTargetHighPct: 17,
          protectedTargetPct: 40,
          // avgCloseRate mirrors same-month Monthly Close Rate for /pipeline.
          avgCloseRate: monthlyCloseRate,
          avgCycleTimeDays,
          cycleSampleN,
          cycleBasis:
            "Average days from job created_at to sold_at (else first signed estimate). Negatives and ≥365-day outliers excluded.",
          activeReps: reps.length,
          totalJobs,
          totalWon,
          totalLost: reps.reduce((sum, rep) => sum + rep.lostJobs, 0),
          fallbackAssignments: reps.reduce(
            (sum, rep) => sum + rep.fallbackAssignments,
            0
          ),
          excludedReps: ["Jose Franco"],
        },
        reps,
      };
    }); // end withServerCache

    if (!payload.summary.protectedCloseSample) {
      // Never turn an unavailable appointment count into a zero or cache it.
      evictServerCache(cacheKey);
      return NextResponse.json(payload, {
        headers: { "Cache-Control": "private, no-store", "X-Partial-Data": "appointment-close-rate" },
      });
    }
    return NextResponse.json(payload, {
      headers: { "Cache-Control": "private, s-maxage=300, stale-while-revalidate=60" },
    });
  } catch (error) {
    console.error("Sales API error:", error);
    return NextResponse.json({ error: String(error) }, { status: 500 });
  }
}

export const GET = cachedReport(["/api/sales?period=month","/api/sales?period=week"], 60, loadReport);
