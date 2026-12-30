import { NextRequest, NextResponse } from "next/server";
import { getDateRange, isValidPeriodKey, type PeriodKey } from "@/lib/dates";
import { SEGMENT_SQL, segmentWhereClause } from "@/lib/segment";
import { TRADE_CF_YES_VALUES } from "@/lib/constants";
import type { Segment, TradeFilter } from "@/lib/constants";
import {
  SIGNED_ESTIMATE_AT_SQL,
  SIGNED_ESTIMATE_WHERE_SQL,
  resolveCloseRateWindow,
} from "@/lib/sales-period";
import {
  buildSalesPayload,
  type CloseRateRow,
  type RepCoreSegmentRow,
  type RepSignedRow,
  type SalesSectionErrors,
} from "@/lib/sales-payload";
import {
  mapWithConcurrency,
  querySalesReadOnly,
  sectionErrorMessage,
} from "@/lib/sales-query";
import {
  cachedReport,
  getReportLastGoodCache,
  salesReportCacheKey,
  type LastGoodMode,
} from "@/lib/report-cache";
import { wantsFresh } from "@/lib/fresh-query";
import { fetchSalesSnapshotStatus } from "@/lib/sales-snapshots";
import {
  SALES_LIVE_JOBS_CLEAN,
  SALES_SNAPSHOT_RELATIONS,
} from "@/lib/sales-snapshots-shared";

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

const salesCache = getReportLastGoodCache<ReturnType<typeof buildSalesPayload>>(
  "sales",
  {
    onRefreshError: (error) =>
      console.error(
        "[sales] background refresh",
        error instanceof Error ? error.message : error,
      ),
  },
);

function buildTradeFilter(trade: TradeFilter): string {
  if (trade === "all") return "";
  if (trade === "none") {
    return `AND (${Object.entries(TRADE_CF_YES_VALUES)
      .map(
        ([field, yesValue]) =>
          `j.${field} IS DISTINCT FROM '${yesValue.replace(/'/g, "''")}'`,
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

type LoadArgs = {
  period: PeriodKey;
  segment: Segment | null;
  repJnid: string | null;
  trade: TradeFilter;
};

async function loadSalesPayload(args: LoadArgs) {
  const { period, segment, repJnid, trade } = args;
  const range = getDateRange(period);
  const window = resolveCloseRateWindow(period);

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
    EXCLUDE_WARRANTY_SQL,
  ];
  const signedQueryParams: unknown[] = [
    range.start.toISOString(),
    range.end.toISOString(),
  ];
  let sIdx = 3;
  const signedJobJoin =
    `JOIN ${SALES_LIVE_JOBS_CLEAN} j ON j.jnid = estimate.job_jnid`;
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

  // Combined core + segment: one scan of v_sales_metrics_jobs, aggregated in JS.
  const coreSegmentSql = `SELECT
       COALESCE(sales_job.sales_rep_jnid, 'unassigned') AS rep_id,
       MAX(sales_job.sales_rep_name) AS rep_name,
       (${SEGMENT_SQL})::text AS segment,
       COUNT(*)::text AS total_jobs,
       COUNT(*) FILTER (WHERE sales_job.sold)::text AS sold_jobs,
       COUNT(*) FILTER (WHERE sales_job.closed_lost)::text AS lost_jobs,
       COUNT(*) FILTER (
         WHERE sales_job.rep_source IN ('estimate_rep', 'job_owner')
       )::text AS fallback_jobs,
       COALESCE(SUM(${CYCLE_DAYS_EXPR}) FILTER (WHERE ${CYCLE_VALID_SQL}), 0)::text
         AS cycle_days_sum,
       COUNT(*) FILTER (WHERE ${CYCLE_VALID_SQL})::text AS cycle_sample_n
     FROM ${SALES_SNAPSHOT_RELATIONS.salesMetricsJobs} sales_job
     JOIN ${SALES_LIVE_JOBS_CLEAN} j ON j.jnid = sales_job.job_jnid
     ${SIGNED_EST_LATERAL}
     WHERE ${where}
     GROUP BY
       COALESCE(sales_job.sales_rep_jnid, 'unassigned'),
       segment
     ORDER BY MAX(sales_job.sales_rep_name)`;

  const signedSql = `SELECT
       COALESCE(estimate.sales_rep_jnid, 'unassigned') AS rep_id,
       MAX(estimate.sales_rep_name) AS rep_name,
       COUNT(*)::text AS signed_count,
       COALESCE(SUM(estimate.total), 0)::text AS signed_total
     FROM public.estimates estimate
     ${signedJobJoin}
     WHERE ${signedWhere}
     GROUP BY COALESCE(estimate.sales_rep_jnid, 'unassigned')`;

  // True gross (same-window) + Protected (first-held in window) in one round-trip.
  // Warranty excluded. Weeks/months use the selected period bounds (CT dates).
  const closeRateSql = `WITH bounds AS (
       SELECT $1::date AS start_date, $2::date AS end_date_exclusive
     ),
     leads AS (
       SELECT COUNT(*)::int AS clean_leads
       FROM ${SALES_SNAPSHOT_RELATIONS.cleanLeads} l
       CROSS JOIN bounds b
       WHERE l.created_ct >= b.start_date
         AND l.created_ct < b.end_date_exclusive
         AND COALESCE(l.record_type_name, '') <> 'Warranty'
     ),
     same_period_sold AS (
       SELECT COUNT(*)::int AS same_period_net_sold
       FROM ${SALES_SNAPSHOT_RELATIONS.soldJobs} s
       JOIN ${SALES_SNAPSHOT_RELATIONS.cleanLeads} l ON l.job_jnid = s.job_jnid
       CROSS JOIN bounds b
       WHERE NOT COALESCE(s.canceled, false)
         AND COALESCE(l.record_type_name, '') <> 'Warranty'
         AND l.created_ct >= b.start_date
         AND l.created_ct < b.end_date_exclusive
         AND (s.sold_at AT TIME ZONE 'America/Chicago')::date >= b.start_date
         AND (s.sold_at AT TIME ZONE 'America/Chicago')::date < b.end_date_exclusive
     ),
     held AS (
       SELECT
         COUNT(*)::int AS held_n,
         COUNT(*) FILTER (WHERE h.sold_now)::int AS held_sold_n
       FROM metrics.v_csr_appts_held h
       CROSS JOIN bounds b
       WHERE h.held
         AND h.is_first_held_week
         AND (h.first_scheduled_at AT TIME ZONE 'America/Chicago')::date >= b.start_date
         AND (h.first_scheduled_at AT TIME ZONE 'America/Chicago')::date < b.end_date_exclusive
         AND COALESCE(h.record_type_name, '') <> 'Warranty'
     )
     SELECT
       l.clean_leads::text AS clean_leads,
       s.same_period_net_sold::text AS same_period_net_sold,
       h.held_n::text AS held_n,
       h.held_sold_n::text AS held_sold_n
     FROM leads l
     CROSS JOIN same_period_sold s
     CROSS JOIN held h`;

  type SectionKey = "reps" | "signed" | "closeRates";
  const tasks: Array<{
    key: SectionKey;
    run: () => Promise<unknown>;
  }> = [
    {
      key: "reps",
      run: () =>
        querySalesReadOnly<RepCoreSegmentRow>(coreSegmentSql, params),
    },
    {
      key: "signed",
      run: () =>
        querySalesReadOnly<RepSignedRow>(signedSql, signedQueryParams),
    },
    {
      key: "closeRates",
      run: () =>
        querySalesReadOnly<CloseRateRow>(closeRateSql, [
          window.startDate,
          window.endDateExclusive,
        ]),
    },
  ];

  // Cap concurrent heavy scans so a cold pool is not hit with three at once.
  const settled = await mapWithConcurrency(tasks, 2, (task) => task.run());

  const sectionErrors: SalesSectionErrors = {};
  let coreSegmentRows: RepCoreSegmentRow[] | null = null;
  let signedRows: RepSignedRow[] | null = null;
  let closeRateRow: CloseRateRow | null = null;

  settled.forEach((result, i) => {
    const key = tasks[i].key;
    if (result.status === "fulfilled") {
      if (key === "reps") {
        coreSegmentRows = result.value as RepCoreSegmentRow[];
      } else if (key === "signed") {
        signedRows = result.value as RepSignedRow[];
      } else {
        const rows = result.value as CloseRateRow[];
        closeRateRow = rows[0] ?? {
          clean_leads: "0",
          same_period_net_sold: "0",
          held_n: "0",
          held_sold_n: "0",
        };
      }
    } else {
      const message = sectionErrorMessage(result.reason);
      console.error(`[sales] section ${key} failed:`, message);
      sectionErrors[key] = message;
    }
  });

  // If every heavy section failed, surface as a route error (nothing to cache).
  if (
    coreSegmentRows == null &&
    signedRows == null &&
    closeRateRow == null
  ) {
    throw new Error(
      sectionErrors.reps ||
        sectionErrors.signed ||
        sectionErrors.closeRates ||
        "Sales queries failed",
    );
  }

  return buildSalesPayload({
    period,
    range,
    filters: { segment, rep: repJnid, trade },
    window,
    coreSegmentRows,
    signedRows,
    closeRateRow,
    sectionErrors,
    generatedAt: new Date().toISOString(),
  });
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
              tradeParam || "",
            )
          ? (tradeParam as TradeFilter)
          : "all";

    if (segment && !VALID_SEGMENTS.includes(segment)) {
      return NextResponse.json({ error: "Invalid segment" }, { status: 400 });
    }

    const cacheKey = salesReportCacheKey({
      route: "sales",
      period,
      filters: { segment, rep: repJnid, trade },
      excludeWarranty: true,
    });
    const mode: LastGoodMode = wantsFresh(request) ? "fresh" : "swr";

    // Only complete payloads enter last-good cache. Partial section failures
    // still return 200 to the client but never overwrite a good entry.
    // Snapshot status is always read fresh (not cached) so "Numbers updated"
    // reflects last_successful_started_at, never page-load/cache time.
    const loadComplete = async () => {
      const payload = await loadSalesPayload({
        period,
        segment,
        repJnid,
        trade,
      });
      if (payload.sectionErrors) {
        const partial = new Error("partial sales payload") as Error & {
          partial: typeof payload;
        };
        partial.partial = payload;
        throw partial;
      }
      return payload;
    };

    const attachSnapshotStatus = async <T extends Record<string, unknown>>(
      body: T,
    ) => {
      const snapshotStatus = await fetchSalesSnapshotStatus();
      return { ...body, snapshotStatus };
    };

    try {
      const result = await salesCache.get(cacheKey, loadComplete, mode);
      const payload = await attachSnapshotStatus({
        ...result.value,
        generatedAt: result.fetchedAt,
        stale: result.stale,
        refreshError: result.refreshError || undefined,
      });
      return NextResponse.json(payload, {
        headers: {
          "Cache-Control": result.stale
            ? "private, no-store"
            : "private, max-age=60",
          "X-Report-Cache": result.stale
            ? "stale"
            : result.cached
              ? "hit"
              : "miss",
        },
      });
    } catch (error) {
      const partial = (error as { partial?: ReturnType<typeof buildSalesPayload> })
        ?.partial;
      if (partial) {
        const body = await attachSnapshotStatus({
          ...partial,
          stale: false,
          refreshError: undefined,
        });
        return NextResponse.json(body, {
          headers: {
            "Cache-Control": "private, no-store",
            "X-Report-Cache": "miss",
            "X-Partial-Data": Object.keys(partial.sectionErrors ?? {}).join(
              ",",
            ),
          },
        });
      }
      throw error;
    }
  } catch (error) {
    console.error("Sales API error:", error);
    return NextResponse.json(
      { error: String(error) },
      { status: 500, headers: { "Cache-Control": "private, no-store" } },
    );
  }
}

/** Warm default This Month / This Week paths via #71 Runtime Cache; other URLs skip it. */
export const GET = cachedReport(
  ["/api/sales?period=month", "/api/sales?period=week"],
  60,
  loadReport,
);
