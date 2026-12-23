import {
  APP_TIME_ZONE,
  type DateRange,
  type PeriodKey,
} from "@/lib/dates";
import { format, startOfMonth, subMonths } from "date-fns";
import { toZonedTime } from "date-fns-tz";

/**
 * Signed-estimate accrual timestamp used by /sales.
 * Prefer date_signed when present; otherwise jn_date_status_change
 * (every Approved/Invoiced row has status-change coverage).
 */
export const SIGNED_ESTIMATE_AT_SQL = `COALESCE(estimate.date_signed, estimate.jn_date_status_change)`;

/**
 * Estimates that count as signed/contracted for Total Estimates Signed.
 * Verified against public.estimates: status_name Approved/Invoiced are the
 * signed population; date_signed is sparse (~8/327 Approved) so status is
 * required. Void excluded.
 */
export const SIGNED_ESTIMATE_WHERE_SQL = `
  COALESCE(estimate.is_active, true)
  AND COALESCE(estimate.status_name, '') <> 'Void'
  AND (
    COALESCE(estimate.status_name, '') IN ('Approved', 'Invoiced')
    OR estimate.date_signed IS NOT NULL
    OR COALESCE(estimate.esigned, false)
  )
`;

export type CloseRateMonth = {
  monthStart: string;
  monthEndExclusive: string;
  label: string;
};

/** Calendar month (America/Chicago) used for the Monthly Close Rate card. */
export function resolveCloseRateMonth(
  period: PeriodKey,
  now = new Date(),
): CloseRateMonth {
  const localNow = toZonedTime(now, APP_TIME_ZONE);
  let monthLocal = startOfMonth(localNow);

  if (period === "last_month") {
    monthLocal = startOfMonth(subMonths(localNow, 1));
  } else if (period.startsWith("month:")) {
    const ym = period.slice("month:".length);
    const [y, m] = ym.split("-").map(Number);
    if (y > 0 && m >= 1 && m <= 12) {
      monthLocal = new Date(y, m - 1, 1);
    }
  }

  const y = monthLocal.getFullYear();
  const m = monthLocal.getMonth();
  const monthStart = `${y}-${String(m + 1).padStart(2, "0")}-01`;
  const next = m === 11 ? new Date(y + 1, 0, 1) : new Date(y, m + 1, 1);
  const monthEndExclusive = `${next.getFullYear()}-${String(next.getMonth() + 1).padStart(2, "0")}-01`;

  return {
    monthStart,
    monthEndExclusive,
    label: format(monthLocal, "MMMM yyyy"),
  };
}

export function periodBasisNote(range: DateRange): string {
  return `Estimate-signed accrual (${range.label}, America/Chicago): estimates with status Approved/Invoiced (or date_signed), dated by COALESCE(date_signed, jn_date_status_change).`;
}
