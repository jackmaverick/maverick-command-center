import {
  APP_TIME_ZONE,
  getCtDateBounds,
  getDateRange,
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

/**
 * Close-rate window aligned to the Sales Performance period selector.
 * Weeks are Monday–Sunday America/Chicago (via getDateRange).
 * True gross and protected cards use these bounds — not a fixed calendar month
 * when the selector is This Week / This Month / last week / etc.
 */
export type CloseRateWindow = {
  startDate: string;
  endDateExclusive: string;
  label: string;
  rangeLabel: string;
  periodKey: PeriodKey;
};

/** Calendar month (America/Chicago) — kept for callers that still need a month key. */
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

/**
 * Period window for True close rate and Protected close rate on /sales.
 * Uses the same America/Chicago range as getDateRange (Mon–Sun weeks).
 */
/**
 * Resolve the close-rate window for a period key.
 * Freeze timers in tests — getDateRange reads Date.now().
 */
export function resolveCloseRateWindow(period: PeriodKey): CloseRateWindow {
  const range = getDateRange(period);
  const bounds = getCtDateBounds(range);
  return {
    startDate: bounds.startDate,
    endDateExclusive: bounds.endDateExclusive,
    label: range.label,
    rangeLabel: formatCloseRateRangeLabel(bounds.startDate, bounds.endDateExclusive),
    periodKey: period,
  };
}

/** Human range for close-rate cards, e.g. "Mar 24 – Mar 30, 2026". */
export function formatCloseRateRangeLabel(
  startDate: string,
  endDateExclusive: string,
): string {
  const start = new Date(`${startDate}T12:00:00`);
  // Exclusive end → last inclusive day
  const endInclusive = new Date(`${endDateExclusive}T12:00:00`);
  endInclusive.setDate(endInclusive.getDate() - 1);
  const sameYear = start.getFullYear() === endInclusive.getFullYear();
  const left = format(start, sameYear ? "MMM d" : "MMM d, yyyy");
  const right = format(endInclusive, "MMM d, yyyy");
  if (startDate === format(endInclusive, "yyyy-MM-dd")) {
    return format(start, "MMM d, yyyy");
  }
  return `${left} – ${right}`;
}

/**
 * True gross close rate for a period window:
 * net sold (lead created in window AND sold in window) ÷ clean leads created in window.
 * Returns null when the denominator is 0 (UI shows "No data", not 0%).
 */
export function computeTrueGrossCloseRate(
  cleanLeads: number,
  netSoldInWindow: number,
): number | null {
  if (cleanLeads <= 0) return null;
  return Math.round((netSoldInWindow / cleanLeads) * 1000) / 10;
}

/**
 * Protected close rate: sold ÷ jobs first held in the window (each job once).
 * Returns null when heldN is 0.
 */
export function computeProtectedCloseRate(
  heldN: number,
  heldSoldN: number,
): number | null {
  if (heldN <= 0) return null;
  return Math.round((heldSoldN / heldN) * 1000) / 10;
}

export function periodBasisNote(range: DateRange): string {
  return `Estimate-signed accrual (${range.label}, America/Chicago): estimates with status Approved/Invoiced (or date_signed), dated by COALESCE(date_signed, jn_date_status_change).`;
}
