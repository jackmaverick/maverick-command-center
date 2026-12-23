import { queryReadOnly } from "@/lib/db";
import { formatDate } from "@/lib/dates";
import { formatInTimeZone } from "date-fns-tz";
import {
  NSLI_BENCHMARK_HIGH,
  NSLI_BENCHMARK_LOW,
  NSLI_TIME_ZONE,
  PROTECTED_TARGET_PCT,
  TRUE_GROSS_TARGET_HIGH_PCT,
  TRUE_GROSS_TARGET_LOW_PCT,
  type CloseRateMonthRow,
  type CohortMonthRow,
  type NsliAnalyticsPayload,
  type PeriodMonthRow,
  type Trailing90Period,
  type WindowRollup,
} from "@/lib/nsli-analytics-shared";

export * from "@/lib/nsli-analytics-shared";

type DbCohortRow = {
  month_start: Date | string;
  month_label: string;
  record_type: string;
  clean_leads: number | string;
  gross_sold_n: number | string;
  canceled_sold_n: number | string;
  net_sold_n: number | string;
  gross_sold_amt: number | string;
  canceled_sold_amt: number | string;
  net_sales_amt: number | string;
  nsli: number | string | null;
  zero_amount_sold_n: number | string;
  has_backfill_flag: boolean;
  is_mature: boolean;
  is_current_month: boolean;
  estimates_out_n: number | string;
  estimate_status_sent_n: number | string;
  non_zero_sold_n: number | string;
  avg_job_size: number | string | null;
  gross_non_zero_sold_n: number | string;
  avg_gross_job_size: number | string | null;
};

type DbPeriodRow = Omit<DbCohortRow, "is_mature" | "gross_non_zero_sold_n" | "avg_gross_job_size">;

type DbCloseRow = {
  month_start: Date | string;
  month_label: string;
  record_type: string;
  clean_leads: number | string;
  gross_sold_n: number | string;
  canceled_sold_n: number | string;
  net_sold_n: number | string;
  true_gross_close_rate_pct: number | string | null;
  gross_sold_close_rate_pct: number | string | null;
  true_gross_target_low_pct: number | string;
  true_gross_target_high_pct: number | string;
  held_n: number | string;
  held_sold_n: number | string;
  protected_close_rate_pct: number | string | null;
  protected_target_pct: number | string;
  has_backfill_flag: boolean;
  is_mature: boolean;
  is_current_month: boolean;
  estimates_out_n: number | string;
  non_zero_sold_n: number | string;
  avg_job_size: number | string | null;
};

function toDateKey(value: Date | string): string {
  if (value instanceof Date) {
    return formatInTimeZone(value, "UTC", "yyyy-MM-dd");
  }
  return String(value).slice(0, 10);
}

function num(value: number | string | null | undefined): number {
  if (value == null) return 0;
  const n = typeof value === "number" ? value : Number(value);
  return Number.isFinite(n) ? n : 0;
}

function numOrNull(value: number | string | null | undefined): number | null {
  if (value == null || value === "") return null;
  const n = typeof value === "number" ? value : Number(value);
  return Number.isFinite(n) ? n : null;
}

function round2(value: number | null): number | null {
  if (value == null || !Number.isFinite(value)) return null;
  return Math.round(value * 100) / 100;
}

function ratePct(numerator: number, denominator: number): number | null {
  if (denominator <= 0) return null;
  return round2((numerator / denominator) * 100);
}

function monthEndInclusive(monthStart: string): string {
  const [y, m] = monthStart.split("-").map(Number);
  const last = new Date(Date.UTC(y, m, 0)).getUTCDate();
  return `${y}-${String(m).padStart(2, "0")}-${String(last).padStart(2, "0")}`;
}

function formatMonthRangeLabel(starts: string[]): string {
  if (starts.length === 0) return "—";
  const first = starts[0];
  const last = starts[starts.length - 1];
  const fmt = (d: string) =>
    formatDate(`${d}T12:00:00.000Z`, starts.length === 1 ? "MMM yyyy" : "MMM yyyy");
  if (first === last) return fmt(first);
  return `${fmt(first)} – ${fmt(last)}`;
}

function formatDayRangeLabel(start: string, end: string): string {
  return `${formatDate(`${start}T12:00:00.000Z`, "MMM d")} – ${formatDate(`${end}T12:00:00.000Z`, "MMM d, yyyy")}`;
}

function mapCohort(row: DbCohortRow): CohortMonthRow {
  return {
    month_start: toDateKey(row.month_start),
    month_label: row.month_label,
    record_type: row.record_type,
    clean_leads: num(row.clean_leads),
    gross_sold_n: num(row.gross_sold_n),
    canceled_sold_n: num(row.canceled_sold_n),
    net_sold_n: num(row.net_sold_n),
    gross_sold_amt: num(row.gross_sold_amt),
    canceled_sold_amt: num(row.canceled_sold_amt),
    net_sales_amt: num(row.net_sales_amt),
    nsli: numOrNull(row.nsli),
    zero_amount_sold_n: num(row.zero_amount_sold_n),
    has_backfill_flag: Boolean(row.has_backfill_flag),
    is_mature: Boolean(row.is_mature),
    is_current_month: Boolean(row.is_current_month),
    estimates_out_n: num(row.estimates_out_n),
    estimate_status_sent_n: num(row.estimate_status_sent_n),
    non_zero_sold_n: num(row.non_zero_sold_n),
    avg_job_size: numOrNull(row.avg_job_size),
    gross_non_zero_sold_n: num(row.gross_non_zero_sold_n),
    avg_gross_job_size: numOrNull(row.avg_gross_job_size),
  };
}

function mapPeriod(row: DbPeriodRow): PeriodMonthRow {
  const hasBackfill = Boolean(row.has_backfill_flag);
  return {
    month_start: toDateKey(row.month_start),
    month_label: row.month_label,
    record_type: row.record_type,
    clean_leads: num(row.clean_leads),
    gross_sold_n: num(row.gross_sold_n),
    canceled_sold_n: num(row.canceled_sold_n),
    net_sold_n: num(row.net_sold_n),
    gross_sold_amt: num(row.gross_sold_amt),
    canceled_sold_amt: num(row.canceled_sold_amt),
    net_sales_amt: num(row.net_sales_amt),
    nsli: hasBackfill ? null : numOrNull(row.nsli),
    zero_amount_sold_n: num(row.zero_amount_sold_n),
    has_backfill_flag: hasBackfill,
    is_current_month: Boolean(row.is_current_month),
    estimates_out_n: num(row.estimates_out_n),
    estimate_status_sent_n: num(row.estimate_status_sent_n),
    non_zero_sold_n: num(row.non_zero_sold_n),
    avg_job_size: numOrNull(row.avg_job_size),
  };
}

function mapClose(row: DbCloseRow): CloseRateMonthRow {
  return {
    month_start: toDateKey(row.month_start),
    month_label: row.month_label,
    record_type: row.record_type,
    clean_leads: num(row.clean_leads),
    gross_sold_n: num(row.gross_sold_n),
    canceled_sold_n: num(row.canceled_sold_n),
    net_sold_n: num(row.net_sold_n),
    true_gross_close_rate_pct: numOrNull(row.true_gross_close_rate_pct),
    gross_sold_close_rate_pct: numOrNull(row.gross_sold_close_rate_pct),
    true_gross_target_low_pct: num(row.true_gross_target_low_pct) || TRUE_GROSS_TARGET_LOW_PCT,
    true_gross_target_high_pct: num(row.true_gross_target_high_pct) || TRUE_GROSS_TARGET_HIGH_PCT,
    held_n: num(row.held_n),
    held_sold_n: num(row.held_sold_n),
    protected_close_rate_pct: numOrNull(row.protected_close_rate_pct),
    protected_target_pct: num(row.protected_target_pct) || PROTECTED_TARGET_PCT,
    has_backfill_flag: Boolean(row.has_backfill_flag),
    is_mature: Boolean(row.is_mature),
    is_current_month: Boolean(row.is_current_month),
    estimates_out_n: num(row.estimates_out_n),
    non_zero_sold_n: num(row.non_zero_sold_n),
    avg_job_size: numOrNull(row.avg_job_size),
  };
}

function rollupCohort(
  rows: CohortMonthRow[],
  closeRows: CloseRateMonthRow[],
  opts: {
    windowKey: "matured" | "ytd";
    asOfDate: string;
    filter: (row: CohortMonthRow) => boolean;
  },
): WindowRollup {
  const filtered = rows.filter(opts.filter).sort((a, b) => a.month_start.localeCompare(b.month_start));
  const closeByMonth = new Map(closeRows.map((r) => [r.month_start, r]));
  const starts = filtered.map((r) => r.month_start);
  const nCleanLeads = filtered.reduce((s, r) => s + r.clean_leads, 0);
  const nGrossSold = filtered.reduce((s, r) => s + r.gross_sold_n, 0);
  const nCanceledSold = filtered.reduce((s, r) => s + r.canceled_sold_n, 0);
  const nNetSold = filtered.reduce((s, r) => s + r.net_sold_n, 0);
  const nEstimatesOut = filtered.reduce((s, r) => s + r.estimates_out_n, 0);
  const nEstimateStatusSent = filtered.reduce((s, r) => s + r.estimate_status_sent_n, 0);
  const nNonZeroSold = filtered.reduce((s, r) => s + r.non_zero_sold_n, 0);
  const nZeroAmountSold = filtered.reduce((s, r) => s + r.zero_amount_sold_n, 0);
  const netSalesAmt = round2(filtered.reduce((s, r) => s + r.net_sales_amt, 0)) ?? 0;
  const nHeld = filtered.reduce((s, r) => s + (closeByMonth.get(r.month_start)?.held_n ?? 0), 0);
  const nHeldSold = filtered.reduce((s, r) => s + (closeByMonth.get(r.month_start)?.held_sold_n ?? 0), 0);
  const startDate = starts[0] ?? `${opts.asOfDate.slice(0, 7)}-01`;
  const endDate = starts.length
    ? monthEndInclusive(starts[starts.length - 1])
    : opts.asOfDate;

  return {
    basis: "cohort",
    windowKey: opts.windowKey,
    label: formatMonthRangeLabel(starts),
    startDate,
    endDate: opts.windowKey === "ytd" ? opts.asOfDate : endDate,
    timeZone: NSLI_TIME_ZONE,
    nCleanLeads,
    nGrossSold,
    nCanceledSold,
    nNetSold,
    nEstimatesOut,
    nEstimateStatusSent,
    nNonZeroSold,
    nZeroAmountSold,
    nHeld,
    nHeldSold,
    netSalesAmt,
    nsli: nCleanLeads > 0 ? round2(netSalesAmt / nCleanLeads) : null,
    avgJobSize: nNonZeroSold > 0 ? round2(netSalesAmt / nNonZeroSold) : null,
    trueGrossCloseRatePct: ratePct(nNetSold, nCleanLeads),
    grossSoldCloseRatePct: ratePct(nGrossSold, nCleanLeads),
    protectedCloseRatePct: ratePct(nHeldSold, nHeld),
    monthCount: filtered.length,
    excludedBackfillMonths: rows.filter((r) => r.has_backfill_flag).length,
  };
}

async function fetchTrailing90Period(recordType: string): Promise<Trailing90Period> {
  const typeFilter =
    recordType === "ALL" ? "" : "AND l.record_type_name = $1";
  const soldTypeFilter =
    recordType === "ALL" ? "" : "AND s.record_type_name = $1";
  const params = recordType === "ALL" ? [] : [recordType];

  const rows = await queryReadOnly<{
    start_ct: Date | string;
    end_ct: Date | string;
    day_span: number | string;
    clean_leads: number | string;
    net_sold_n: number | string;
    net_sales_amt: number | string;
    period_nsli: number | string | null;
  }>(
    `
    WITH bounds AS (
      SELECT
        ((now() AT TIME ZONE 'America/Chicago')::date - 89)::date AS start_ct,
        (now() AT TIME ZONE 'America/Chicago')::date AS end_ct
    ),
    leads AS (
      SELECT COUNT(*)::int AS clean_leads
      FROM metrics.v_csr_clean_leads l
      CROSS JOIN bounds b
      WHERE l.created_ct >= b.start_ct
        AND l.created_ct <= b.end_ct
        ${typeFilter}
    ),
    sold AS (
      SELECT
        COUNT(*) FILTER (WHERE NOT COALESCE(s.canceled, false))::int AS net_sold_n,
        COALESCE(
          SUM(CASE WHEN NOT COALESCE(s.canceled, false) THEN s.sold_amount ELSE 0 END),
          0
        )::numeric AS net_sales_amt
      FROM metrics.v_csr_sold_jobs s
      CROSS JOIN bounds b
      WHERE (s.sold_at AT TIME ZONE 'America/Chicago')::date >= b.start_ct
        AND (s.sold_at AT TIME ZONE 'America/Chicago')::date <= b.end_ct
        ${soldTypeFilter}
    )
    SELECT
      b.start_ct,
      b.end_ct,
      (b.end_ct - b.start_ct + 1) AS day_span,
      l.clean_leads,
      s.net_sold_n,
      s.net_sales_amt,
      CASE
        WHEN l.clean_leads > 0 THEN ROUND(s.net_sales_amt / l.clean_leads, 2)
        ELSE NULL
      END AS period_nsli
    FROM bounds b
    CROSS JOIN leads l
    CROSS JOIN sold s
    `,
    params,
  );

  const row = rows[0];
  const startDate = row ? toDateKey(row.start_ct) : "";
  const endDate = row ? toDateKey(row.end_ct) : "";
  const nCleanLeads = num(row?.clean_leads);
  const netSalesAmt = num(row?.net_sales_amt);

  return {
    basis: "period",
    label: startDate && endDate ? formatDayRangeLabel(startDate, endDate) : "Trailing 90 days",
    startDate,
    endDate,
    timeZone: NSLI_TIME_ZONE,
    nCleanLeads,
    nNetSold: num(row?.net_sold_n),
    netSalesAmt,
    nsli: numOrNull(row?.period_nsli) ?? (nCleanLeads > 0 ? round2(netSalesAmt / nCleanLeads) : null),
    daySpan: num(row?.day_span) || 90,
  };
}

export async function getNsliAnalytics(recordType = "ALL"): Promise<NsliAnalyticsPayload> {
  const asOfDate = formatInTimeZone(new Date(), NSLI_TIME_ZONE, "yyyy-MM-dd");
  const yearStart = `${asOfDate.slice(0, 4)}-01-01`;

  const [cohortRaw, periodRaw, closeRaw, typeRows, trailing90Period] = await Promise.all([
    queryReadOnly<DbCohortRow>(
      `
      SELECT
        month_start, month_label, record_type,
        clean_leads, gross_sold_n, canceled_sold_n, net_sold_n,
        gross_sold_amt, canceled_sold_amt, net_sales_amt, nsli,
        zero_amount_sold_n, has_backfill_flag, is_mature, is_current_month,
        estimates_out_n, estimate_status_sent_n, non_zero_sold_n,
        avg_job_size, gross_non_zero_sold_n, avg_gross_job_size
      FROM metrics.v_nsli_cohort_monthly
      WHERE record_type = $1
      ORDER BY month_start
      `,
      [recordType],
    ),
    queryReadOnly<DbPeriodRow>(
      `
      SELECT
        month_start, month_label, record_type,
        clean_leads, gross_sold_n, canceled_sold_n, net_sold_n,
        gross_sold_amt, canceled_sold_amt, net_sales_amt, nsli,
        zero_amount_sold_n, has_backfill_flag, is_current_month,
        estimates_out_n, estimate_status_sent_n, non_zero_sold_n, avg_job_size
      FROM metrics.v_nsli_period_monthly
      WHERE record_type = $1
      ORDER BY month_start
      `,
      [recordType],
    ),
    queryReadOnly<DbCloseRow>(
      `
      SELECT
        month_start, month_label, record_type,
        clean_leads, gross_sold_n, canceled_sold_n, net_sold_n,
        true_gross_close_rate_pct, gross_sold_close_rate_pct,
        true_gross_target_low_pct, true_gross_target_high_pct,
        held_n, held_sold_n, protected_close_rate_pct, protected_target_pct,
        has_backfill_flag, is_mature, is_current_month,
        estimates_out_n, non_zero_sold_n, avg_job_size
      FROM metrics.v_true_close_rate_monthly
      WHERE record_type = $1
      ORDER BY month_start
      `,
      [recordType],
    ),
    queryReadOnly<{ record_type: string }>(
      `
      SELECT record_type
      FROM (
        SELECT DISTINCT record_type
        FROM metrics.v_nsli_cohort_monthly
      ) t
      ORDER BY
        CASE WHEN record_type = 'ALL' THEN 0 ELSE 1 END,
        record_type
      `,
    ),
    fetchTrailing90Period(recordType),
  ]);

  const cohortMonthly = cohortRaw.map(mapCohort);
  const periodMonthly = periodRaw.map(mapPeriod);
  const closeRateMonthly = closeRaw.map(mapClose);
  const recordTypes = typeRows.map((r) => r.record_type);

  const matured = rollupCohort(cohortMonthly, closeRateMonthly, {
    windowKey: "matured",
    asOfDate,
    filter: (r) => r.is_mature && !r.has_backfill_flag,
  });

  const ytd = rollupCohort(cohortMonthly, closeRateMonthly, {
    windowKey: "ytd",
    asOfDate,
    filter: (r) => r.month_start >= yearStart && r.month_start <= asOfDate,
  });

  return {
    timeZone: NSLI_TIME_ZONE,
    asOfDate,
    recordType,
    recordTypes,
    benchmarks: {
      nsliLow: NSLI_BENCHMARK_LOW,
      nsliHigh: NSLI_BENCHMARK_HIGH,
      trueGrossLowPct: TRUE_GROSS_TARGET_LOW_PCT,
      trueGrossHighPct: TRUE_GROSS_TARGET_HIGH_PCT,
      protectedTargetPct: PROTECTED_TARGET_PCT,
    },
    definitions: {
      cohort:
        "Cohort basis: leads created in the month; outcomes counted as of today (Central time).",
      period:
        "Period basis: sales closed in the month ÷ leads created in the same month (not the same jobs).",
      matured:
        "Matured cohort: is_mature = true and has_backfill_flag = false (month end + 60 days has passed).",
      trueGross: "True Gross Close Rate = net_sold_n ÷ clean_leads (cohort).",
      protected:
        "Protected Close Rate = held_sold_n ÷ held_n (Sold ÷ Held), cohorted by first held appointment month.",
      avgJobSize:
        "Average job size = net_sales_amt ÷ non_zero_sold_n ($0 estimate sold jobs excluded from the denominator).",
      estimatesOut:
        "Estimates out = clean leads that reached Estimate Sent / Proposal Sent or Sold (floor). estimate_status_sent_n is status-only.",
      periodBackfill:
        "Period NSLI for months with has_backfill_flag = true is never displayed and is excluded from period rollups.",
    },
    matured,
    ytd,
    trailing90Period,
    cohortMonthly,
    periodMonthly,
    closeRateMonthly,
  };
}
