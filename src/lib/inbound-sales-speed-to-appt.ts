// Speed to appointment for /inbound-sales: clock hours from lead created to the first approved appointment task created.
// Source: metrics.v_csr_speed_to_appt_weekly (Sales Metrics Manager, SPEED_TO_APPT_UI_SPEC.md; contract CSR_VIEWS_CONTRACT.md).
// READ-ONLY: one plain SELECT (SPEED_TO_APPT_WEEKLY_SQL in inbound-sales-sql.ts). Aggregate counts only: no names, phones or emails.
// Percent-within figures are out of ALL clean leads that week, not only booked ones. Liz's row keeps the team denominator.

export const SPEED_TO_APPT_TREND_WEEKS = 8;
/** Below this many leads 24h old, the week-to-date card is tagged as a small sample. */
export const SPEED_TO_APPT_SMALL_SAMPLE = 5;

type Raw = Record<string, unknown>;
const num = (v: unknown): number | null => {
  if (v === null || v === undefined || v === "") return null;
  const n = typeof v === "number" ? v : Number(v);
  return Number.isFinite(n) ? n : null;
};
const int = (v: unknown): number => num(v) ?? 0;

export type ApptScope = "team" | "liz";
export type ApptWeek = {
  weekStart: string;
  weekEnd: string;
  isCurrent: boolean;
  scope: ApptScope;
  leads: number;
  booked: number;
  bookedPct: number | null;
  /** null when nothing was booked (drawn as a gap, never 0). */
  medianHours: number | null;
  avgHours: number | null;
  bookedWithin1h: number;
  bookedWithin24h: number;
  bookedWithin48h: number;
  pctWithin1h: number | null;
  pctWithin24h: number | null;
  pctWithin48h: number | null;
  leadsAged1h: number;
  leadsAged24h: number;
  leadsAged48h: number;
  pctWithin1hAged: number | null;
  pctWithin24hAged: number | null;
  pctWithin48hAged: number | null;
  apptsWithStart: number;
  medianDaysToAppt: number | null;
  avgDaysToAppt: number | null;
  bookedBeforeLead: number;
  apptStartMissing: number;
  apptStartBeforeLead: number;
};

export function parseSpeedToApptRows(rows: Raw[]): ApptWeek[] {
  return rows
    .filter((r) => r.scope === "team" || r.scope === "liz")
    .map((r): ApptWeek => {
      const booked = int(r.booked);
      return {
        weekStart: String(r.week_start),
        weekEnd: String(r.week_end),
        isCurrent: r.is_current_week === true,
        scope: r.scope as ApptScope,
        leads: int(r.leads),
        booked,
        bookedPct: num(r.booked_pct),
        // a week with no bookings has no defensible median: keep it null even if the view ever sent 0
        medianHours: booked > 0 ? num(r.median_hours_to_book) : null,
        avgHours: booked > 0 ? num(r.avg_hours_to_book) : null,
        bookedWithin1h: int(r.booked_within_1h),
        bookedWithin24h: int(r.booked_within_24h),
        bookedWithin48h: int(r.booked_within_48h),
        pctWithin1h: num(r.pct_within_1h),
        pctWithin24h: num(r.pct_within_24h),
        pctWithin48h: num(r.pct_within_48h),
        leadsAged1h: int(r.leads_aged_1h),
        leadsAged24h: int(r.leads_aged_24h),
        leadsAged48h: int(r.leads_aged_48h),
        pctWithin1hAged: num(r.pct_within_1h_aged),
        pctWithin24hAged: num(r.pct_within_24h_aged),
        pctWithin48hAged: num(r.pct_within_48h_aged),
        apptsWithStart: int(r.appts_with_start),
        medianDaysToAppt: num(r.median_days_to_appt),
        avgDaysToAppt: num(r.avg_days_to_appt),
        bookedBeforeLead: int(r.booked_before_lead),
        apptStartMissing: int(r.appt_start_missing),
        apptStartBeforeLead: int(r.appt_start_before_lead),
      };
    })
    .sort((a, b) => a.weekStart.localeCompare(b.weekStart) || a.scope.localeCompare(b.scope));
}

/** One trend slot: the team row and the Liz row for the same week (Liz may be missing). */
export type ApptTrendWeek = { weekStart: string; isCurrent: boolean; team: ApptWeek | null; liz: ApptWeek | null };

export type SpeedToAppt = {
  /** Oldest first, at most 8 (current + 7). */
  trend: ApptTrendWeek[];
  /** Latest complete week: the headline. */
  lastWeek: ApptTrendWeek | null;
  /** Week in progress: the week-to-date line (uses the _aged columns). */
  thisWeek: ApptTrendWeek | null;
};

export function buildSpeedToAppt(rows: Raw[]): SpeedToAppt {
  const parsed = parseSpeedToApptRows(rows);
  const byWeek = new Map<string, ApptTrendWeek>();
  for (const w of parsed) {
    const slot = byWeek.get(w.weekStart) ?? { weekStart: w.weekStart, isCurrent: w.isCurrent, team: null, liz: null };
    slot[w.scope] = w;
    slot.isCurrent = slot.isCurrent || w.isCurrent;
    byWeek.set(w.weekStart, slot);
  }
  const trend = [...byWeek.values()].sort((a, b) => a.weekStart.localeCompare(b.weekStart)).slice(-SPEED_TO_APPT_TREND_WEEKS);
  const done = trend.filter((w) => !w.isCurrent);
  return {
    trend,
    lastWeek: done.length ? done[done.length - 1] : null,
    thisWeek: trend.find((w) => w.isCurrent) ?? null,
  };
}

/** Under 1 h in minutes (0.4 -> "24 min"), 1-47 h as "x.x h", 48 h or more in days. null -> "n/a". */
export function formatHoursToBook(hours: number | null): string {
  if (hours === null || !Number.isFinite(hours)) return "n/a";
  if (hours < 1) return Math.round(Math.max(hours, 0) * 60) + " min";
  if (hours < 48) return hours.toFixed(1) + " h";
  return (hours / 24).toFixed(1) + " days";
}

export const fmtApptPct = (v: number | null): string => (v === null ? "n/a" : v.toFixed(1) + "%");

/** Week-to-date 24h figure: "n/a, no leads 24h old yet" until a lead is 24h old; small-sample flag under 5 aged leads. */
export function weekToDate24h(w: ApptWeek | null): { text: string; n: number; smallSample: boolean } {
  if (!w) return { text: "n/a", n: 0, smallSample: true };
  const n = w.leadsAged24h;
  if (n === 0) return { text: "n/a, no leads 24h old yet", n, smallSample: true };
  return { text: fmtApptPct(w.pctWithin24hAged) + " booked within 24h", n, smallSample: n < SPEED_TO_APPT_SMALL_SAMPLE };
}

export const SPEED_TO_APPT_TOOLTIP =
  "Clock hours from lead created to first appointment task created. Percent is of all new leads that week. Credit goes to who created the task. Leads that arrive outside Mon-Fri 8-5 CT book slower.";

export const SPEED_TO_APPT_CAVEATS = [
  "Clock hours, not business hours. Over 10/19-12/7, leads created outside Mon-Fri 8-5 CT (N=31) had a median of 51.8 h and 6.5% booked within 24h, against 0.5 h and 39.0% for in-hours leads (N=118).",
  "For Speed to Appointment, the start clock is the JobNimbus job created time (every booked appointment needs a job attached). Speed to Lead is separate and starts at first inbound contact up to 7 days earlier.",
  "Liz began making bookings the week of Nov 30, so earlier weeks show her with almost none. Don't read that as slow.",
  "A booking logged before the job record (negative time) counts as 0 hours.",
  "Recent weeks still rise as late bookings arrive.",
];
