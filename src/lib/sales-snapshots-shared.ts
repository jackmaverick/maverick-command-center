import { formatInTimeZone } from "date-fns-tz";
import { APP_TIME_ZONE } from "@/lib/dates";

/**
 * Pre-calculated sales dashboard snapshots (refreshed every 10 minutes).
 * Required DB dependency for /sales — already applied in production.
 * Rollback: revert this app code first, then drop the snapshots.
 */
export const SALES_SNAPSHOT_RELATIONS = {
  cleanLeads: "metrics.mv_csr_clean_leads",
  soldJobs: "metrics.mv_csr_sold_jobs",
  nsliCohortMonthly: "metrics.mv_nsli_cohort_monthly",
  nsliPeriodMonthly: "metrics.mv_nsli_period_monthly",
  trueCloseRateMonthly: "metrics.mv_true_close_rate_monthly",
  salesMetricsJobs: "metrics.mv_sales_metrics_jobs",
} as const;

/** Live views that must NOT appear in /sales SQL after the snapshot cutover. */
export const SALES_FORBIDDEN_LIVE_VIEWS = [
  "metrics.v_csr_clean_leads",
  "metrics.v_csr_sold_jobs",
  "metrics.v_nsli_cohort_monthly",
  "metrics.v_nsli_period_monthly",
  "metrics.v_true_close_rate_monthly",
  "metrics.v_sales_metrics_jobs",
] as const;

/**
 * Still live on /sales (no snapshot yet). Protected close joins this for
 * first-held-in-window counts.
 */
export const SALES_LIVE_SLOW_VIEWS = ["metrics.v_csr_appts_held"] as const;

/** Keep joining live for job filters / Warranty exclusion. */
export const SALES_LIVE_JOBS_CLEAN = "metrics.v_jobs_clean";

/** Warn when last_successful_started_at is older than this. */
export const SNAPSHOT_STALE_MS = 30 * 60 * 1000;

export type SalesSnapshotStatus = {
  lastSuccessfulStartedAt: string | null;
  lastSuccessfulRefreshAt: string | null;
  /** True when started_at is older than SNAPSHOT_STALE_MS. */
  mayBeOutOfDate: boolean;
};

/** "Numbers updated 9:15 AM CT" from last_successful_started_at. */
export function numbersUpdatedLabel(startedAtIso: string): string {
  const clock = formatInTimeZone(
    new Date(startedAtIso),
    APP_TIME_ZONE,
    "h:mm a",
  ).replace(/\s+/g, " ");
  return `Numbers updated ${clock} CT`;
}

export const SNAPSHOT_OUT_OF_DATE_WARNING =
  "These numbers may be out of date.";
