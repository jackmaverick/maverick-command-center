export const NSLI_TIME_ZONE = "America/Chicago";
export const NSLI_BENCHMARK_LOW = 4000;
export const NSLI_BENCHMARK_HIGH = 4500;
export const TRUE_GROSS_TARGET_LOW_PCT = 14;
export const TRUE_GROSS_TARGET_HIGH_PCT = 17;
export const PROTECTED_TARGET_PCT = 40;

export type CohortMonthRow = {
  month_start: string;
  month_label: string;
  record_type: string;
  clean_leads: number;
  gross_sold_n: number;
  canceled_sold_n: number;
  net_sold_n: number;
  gross_sold_amt: number;
  canceled_sold_amt: number;
  net_sales_amt: number;
  nsli: number | null;
  zero_amount_sold_n: number;
  has_backfill_flag: boolean;
  is_mature: boolean;
  is_current_month: boolean;
  estimates_out_n: number;
  estimate_status_sent_n: number;
  non_zero_sold_n: number;
  avg_job_size: number | null;
  gross_non_zero_sold_n: number;
  avg_gross_job_size: number | null;
};

export type PeriodMonthRow = {
  month_start: string;
  month_label: string;
  record_type: string;
  clean_leads: number;
  gross_sold_n: number;
  canceled_sold_n: number;
  net_sold_n: number;
  gross_sold_amt: number;
  canceled_sold_amt: number;
  net_sales_amt: number;
  /** Null when has_backfill_flag — never display period NSLI for backfilled months. */
  nsli: number | null;
  zero_amount_sold_n: number;
  has_backfill_flag: boolean;
  is_current_month: boolean;
  estimates_out_n: number;
  estimate_status_sent_n: number;
  non_zero_sold_n: number;
  avg_job_size: number | null;
};

export type CloseRateMonthRow = {
  month_start: string;
  month_label: string;
  record_type: string;
  clean_leads: number;
  gross_sold_n: number;
  canceled_sold_n: number;
  net_sold_n: number;
  true_gross_close_rate_pct: number | null;
  gross_sold_close_rate_pct: number | null;
  true_gross_target_low_pct: number;
  true_gross_target_high_pct: number;
  held_n: number;
  held_sold_n: number;
  protected_close_rate_pct: number | null;
  protected_target_pct: number;
  has_backfill_flag: boolean;
  is_mature: boolean;
  is_current_month: boolean;
  estimates_out_n: number;
  non_zero_sold_n: number;
  avg_job_size: number | null;
};

export type WindowRollup = {
  basis: "cohort" | "period";
  windowKey: "matured" | "ytd" | "trailing_90_period";
  label: string;
  startDate: string;
  endDate: string;
  timeZone: string;
  nCleanLeads: number;
  nGrossSold: number;
  nCanceledSold: number;
  nNetSold: number;
  nEstimatesOut: number;
  nEstimateStatusSent: number;
  nNonZeroSold: number;
  nZeroAmountSold: number;
  nHeld: number;
  nHeldSold: number;
  netSalesAmt: number;
  nsli: number | null;
  avgJobSize: number | null;
  trueGrossCloseRatePct: number | null;
  grossSoldCloseRatePct: number | null;
  protectedCloseRatePct: number | null;
  monthCount: number;
  excludedBackfillMonths: number;
};

export type Trailing90Period = {
  basis: "period";
  label: string;
  startDate: string;
  endDate: string;
  timeZone: string;
  nCleanLeads: number;
  nNetSold: number;
  netSalesAmt: number;
  nsli: number | null;
  daySpan: number;
};

export type NsliAnalyticsPayload = {
  timeZone: string;
  asOfDate: string;
  recordType: string;
  recordTypes: string[];
  benchmarks: {
    nsliLow: number;
    nsliHigh: number;
    trueGrossLowPct: number;
    trueGrossHighPct: number;
    protectedTargetPct: number;
  };
  definitions: {
    cohort: string;
    period: string;
    matured: string;
    trueGross: string;
    protected: string;
    avgJobSize: string;
    estimatesOut: string;
    periodBackfill: string;
  };
  matured: WindowRollup;
  ytd: WindowRollup;
  trailing90Period: Trailing90Period;
  cohortMonthly: CohortMonthRow[];
  periodMonthly: PeriodMonthRow[];
  closeRateMonthly: CloseRateMonthRow[];
};

/** Precise currency for NSLI tiles (never invents; formats provided values). */
export function formatNsliCurrency(value: number | null | undefined): string {
  if (value == null || !Number.isFinite(value)) return "—";
  return `$${Math.round(value).toLocaleString("en-US")}`;
}

export function formatNsliPercent(value: number | null | undefined): string {
  if (value == null || !Number.isFinite(value)) return "—";
  return `${value.toFixed(1)}%`;
}
