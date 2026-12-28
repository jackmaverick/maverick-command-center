// Canonical CSR (Liz) weekly scorecard: parsing, averages and trend series for /inbound-sales.
// Source of truth is Metrics Chief's metrics.v_csr_weekly_kpis / v_csr_calls_weekly / csr_weekly_coaching
// (contract: CSR_VIEWS_CONTRACT.md). READ-ONLY: plain SELECTs. Aggregate counts and coaching text only; no phone numbers.
// Weeks run Monday to Sunday in America/Chicago; the views build them, so the Monday-morning reset needs no job.

/** Liz's first full week on the phones and in the booking funnel; averages for Liz-attributed metrics start here. */
export const CSR_LIZ_START_WEEK = "2026-11-30";
export const CSR_AVERAGE_WEEKS = 13;

const KPI_COLUMNS = [
  "inbound_leads", "bookings_total", "bookings_inspections", "bookings_sales_appts", "bookings_all_creators", "bookings_all_inspections",
  "bookings_all_sales_appts", "cohort_leads_booked_by_csr", "csr_booked_rate_pct", "cohort_leads_booked", "booked_rate_pct", "appts_due",
  "appts_held", "appt_held_rate_pct", "held_jobs_first_time", "held_cohort_sold", "close_ratio_pct", "sold_jobs", "avg_signed_sale_ticket",
  "sold_jobs_with_amount", "canceled_sold_jobs", "canceled_sold_rate_pct", "speed_to_lead_median_min", "speed_to_lead_covered_leads",
  "speed_to_lead_responded_leads", "speed_to_lead_coverage_pct", "speed_to_lead_within_15_pct",
] as const;
// numeric columns are cast to float8 so pg does not hand back strings; dates are formatted in SQL so pg does not hand back Date objects
export const CSR_KPIS_SQL = `
  SELECT to_char(week_start, 'YYYY-MM-DD') AS week_start, to_char(week_end, 'YYYY-MM-DD') AS week_end, is_current_week,
         ${KPI_COLUMNS.map((c) => c + "::float8 AS " + c).join(", ")}
  FROM metrics.v_csr_weekly_kpis
  ORDER BY week_start`;

export const CSR_CALLS_SQL = `
  SELECT to_char(week_start, 'YYYY-MM-DD') AS week_start, is_current_week, total_calls::int, outbound_calls_made::int,
         outbound_calls_connected::int, outbound_calls_with_conversation::int, inbound_calls_answered::int, unique_customers::int,
         excluded_internal_or_vendor_calls::int
  FROM metrics.v_csr_calls_weekly
  ORDER BY week_start`;

/** Latest coaching row only. */
export const CSR_COACHING_SQL = `
  SELECT to_char(week_start, 'YYYY-MM-DD') AS week_start, csr_name, calls_reviewed, went_well, to_improve, summary, updated_by,
         to_char(updated_at AT TIME ZONE 'America/Chicago', 'YYYY-MM-DD"T"HH24:MI:SS') AS updated_at_ct
  FROM metrics.csr_weekly_coaching
  ORDER BY week_start DESC
  LIMIT 1`;

/** Pooled median minutes to first human response across the 13 complete weeks ($1 first Monday, $2 current Monday). */
export const CSR_SPEED_POOLED_SQL = `
  SELECT percentile_cont(0.5) WITHIN GROUP (ORDER BY response_min)::float8 AS median_min, count(*)::int AS responded
  FROM metrics.v_csr_speed_to_lead
  WHERE week_start >= $1::date AND week_start < $2::date AND response_min IS NOT NULL`;

/** Clean (spam/test/duplicate/out-of-area/admin excluded) leads by Chicago creation day, from the same view as the leads KPI. $1 = first day. */
export const CSR_CLEAN_DAILY_SQL = `
  SELECT to_char(created_ct, 'YYYY-MM-DD') AS day, count(*)::int AS leads,
         (count(*) FILTER (WHERE source_name = ANY($2::text[])))::int AS website
  FROM metrics.v_csr_clean_leads
  WHERE created_ct >= $1::date
  GROUP BY 1 ORDER BY 1`;

/** Lead sources for last week and this week from the clean view (blank = Unknown). $1 = last Monday, $2 = this Monday. */
export const CSR_CLEAN_SOURCES_SQL = `
  SELECT COALESCE(NULLIF(btrim(source_name), ''), 'Unknown') AS label,
         (count(*) FILTER (WHERE created_ct < $2::date))::int AS last_week,
         (count(*) FILTER (WHERE created_ct >= $2::date))::int AS this_week
  FROM metrics.v_csr_clean_leads
  WHERE created_ct >= $1::date
  GROUP BY 1`;

type Raw = Record<string, unknown>;
const num = (v: unknown): number | null => {
  if (v === null || v === undefined || v === "") return null;
  const n = typeof v === "number" ? v : Number(v);
  return Number.isFinite(n) ? n : null;
};
const int = (v: unknown): number => num(v) ?? 0;

export type CsrKpiWeek = {
  weekStart: string;
  weekEnd: string;
  isCurrent: boolean;
  inboundLeads: number;
  bookingsTotal: number;
  bookingsInspections: number;
  bookingsSalesAppts: number;
  bookingsAllCreators: number;
  bookingsAllInspections: number;
  bookingsAllSalesAppts: number;
  cohortBookedByCsr: number;
  csrBookedRatePct: number | null;
  cohortBooked: number;
  bookedRatePct: number | null;
  apptsDue: number;
  apptsHeld: number;
  apptHeldRatePct: number | null;
  heldJobsFirstTime: number;
  heldCohortSold: number;
  closeRatioPct: number | null;
  soldJobs: number;
  avgSignedSaleTicket: number | null;
  soldJobsWithAmount: number;
  canceledSoldJobs: number;
  canceledSoldRatePct: number | null;
  speedMedianMin: number | null;
  speedCovered: number;
  speedResponded: number;
  speedCoveragePct: number | null;
  speedWithin15Pct: number | null;
};

/** Parses v_csr_weekly_kpis rows (numbers may arrive as strings) into camelCase weeks, oldest first. */
export function parseKpiRows(rows: Raw[]): CsrKpiWeek[] {
  return rows
    .map((r): CsrKpiWeek => ({
      weekStart: String(r.week_start),
      weekEnd: String(r.week_end),
      isCurrent: r.is_current_week === true,
      inboundLeads: int(r.inbound_leads),
      bookingsTotal: int(r.bookings_total),
      bookingsInspections: int(r.bookings_inspections),
      bookingsSalesAppts: int(r.bookings_sales_appts),
      bookingsAllCreators: int(r.bookings_all_creators),
      bookingsAllInspections: int(r.bookings_all_inspections),
      bookingsAllSalesAppts: int(r.bookings_all_sales_appts),
      cohortBookedByCsr: int(r.cohort_leads_booked_by_csr),
      csrBookedRatePct: num(r.csr_booked_rate_pct),
      cohortBooked: int(r.cohort_leads_booked),
      bookedRatePct: num(r.booked_rate_pct),
      apptsDue: int(r.appts_due),
      apptsHeld: int(r.appts_held),
      apptHeldRatePct: num(r.appt_held_rate_pct),
      heldJobsFirstTime: int(r.held_jobs_first_time),
      heldCohortSold: int(r.held_cohort_sold),
      closeRatioPct: num(r.close_ratio_pct),
      soldJobs: int(r.sold_jobs),
      avgSignedSaleTicket: num(r.avg_signed_sale_ticket),
      soldJobsWithAmount: int(r.sold_jobs_with_amount),
      canceledSoldJobs: int(r.canceled_sold_jobs),
      canceledSoldRatePct: num(r.canceled_sold_rate_pct),
      speedMedianMin: num(r.speed_to_lead_median_min),
      speedCovered: int(r.speed_to_lead_covered_leads),
      speedResponded: int(r.speed_to_lead_responded_leads),
      speedCoveragePct: num(r.speed_to_lead_coverage_pct),
      speedWithin15Pct: num(r.speed_to_lead_within_15_pct),
    }))
    .sort((a, b) => a.weekStart.localeCompare(b.weekStart));
}

const sum = (xs: number[]) => xs.reduce((a, b) => a + b, 0);
const mean = (xs: number[]): number | null => (xs.length ? sum(xs) / xs.length : null);
const ratio = (num_: number, den: number): number | null => (den > 0 ? (num_ / den) * 100 : null);

export type CsrAverages = {
  weeksInAverage: number; // complete weeks used for the company-wide measures (max 13)
  averageStart: string | null;
  averageEnd: string | null;
  lizWeeksInAverage: number; // complete weeks since Liz started (max 13); drives her bookings and calls
  lizAverageStart: string | null;
  leads: number | null;
  bookingsTotal: number | null;
  bookingsInspections: number | null;
  bookingsSalesAppts: number | null;
  csrBookedRatePct: number | null;
  apptHeldRatePct: number | null;
  closeRatioPct: number | null;
  avgSignedSaleTicket: number | null;
  canceledSoldRatePct: number | null;
  speedMedianMin: number | null;
  speedCoveragePct: number | null;
};

/** The complete weeks (not the in-progress one), newest last, capped at 13. */
export const completeWeeks = (weeks: CsrKpiWeek[]) => weeks.filter((w) => !w.isCurrent).slice(-CSR_AVERAGE_WEEKS);

/**
 * Weekly averages over the trailing 13 complete weeks. Counts are means; rates are pooled from counts (never an average of
 * percentages). Liz's bookings average only covers weeks since she started. The pooled speed-to-lead median comes from its own
 * query because a median of weekly medians is not the median.
 */
export function buildAverages(weeks: CsrKpiWeek[], pooledSpeedMedianMin: number | null, lizStartWeek: string = CSR_LIZ_START_WEEK): CsrAverages {
  const done = completeWeeks(weeks);
  const liz = done.filter((w) => w.weekStart >= lizStartWeek);
  const ticketN = sum(done.map((w) => w.soldJobsWithAmount));
  return {
    weeksInAverage: done.length,
    averageStart: done.length ? done[0].weekStart : null,
    averageEnd: done.length ? done[done.length - 1].weekEnd : null,
    lizWeeksInAverage: liz.length,
    lizAverageStart: liz.length ? liz[0].weekStart : null,
    leads: mean(done.map((w) => w.inboundLeads)),
    bookingsTotal: mean(liz.map((w) => w.bookingsTotal)),
    bookingsInspections: mean(liz.map((w) => w.bookingsInspections)),
    bookingsSalesAppts: mean(liz.map((w) => w.bookingsSalesAppts)),
    csrBookedRatePct: ratio(sum(liz.map((w) => w.cohortBookedByCsr)), sum(liz.map((w) => w.inboundLeads))),
    apptHeldRatePct: ratio(sum(done.map((w) => w.apptsHeld)), sum(done.map((w) => w.apptsDue))),
    closeRatioPct: ratio(sum(done.map((w) => w.heldCohortSold)), sum(done.map((w) => w.heldJobsFirstTime))),
    avgSignedSaleTicket: ticketN > 0 ? sum(done.map((w) => (w.avgSignedSaleTicket ?? 0) * w.soldJobsWithAmount)) / ticketN : null,
    canceledSoldRatePct: ratio(sum(done.map((w) => w.canceledSoldJobs)), sum(done.map((w) => w.soldJobs))),
    speedMedianMin: pooledSpeedMedianMin,
    speedCoveragePct: ratio(sum(done.map((w) => w.speedCovered)), sum(done.map((w) => w.inboundLeads))),
  };
}

export type CsrCallWeek = {
  weekStart: string;
  isCurrent: boolean;
  totalCalls: number;
  outboundMade: number;
  outboundConnected: number;
  outboundConversations: number;
  inboundAnswered: number;
  uniqueCustomers: number;
  excluded: number;
};
export const CALL_MEASURES = ["totalCalls", "outboundMade", "outboundConnected", "outboundConversations", "inboundAnswered"] as const;
export type CallMeasure = (typeof CALL_MEASURES)[number];
export type CsrCalls = {
  thisWeek: CsrCallWeek | null;
  lastWeek: CsrCallWeek | null;
  avg: Record<CallMeasure, number> | null; // mean of complete weeks since Liz started (max 13); null until one exists
  weeksInAverage: number;
  averageStart: string | null;
};

export function parseCallRows(rows: Raw[]): CsrCallWeek[] {
  return rows
    .map((r): CsrCallWeek => ({
      weekStart: String(r.week_start),
      isCurrent: r.is_current_week === true,
      totalCalls: int(r.total_calls),
      outboundMade: int(r.outbound_calls_made),
      outboundConnected: int(r.outbound_calls_connected),
      outboundConversations: int(r.outbound_calls_with_conversation),
      inboundAnswered: int(r.inbound_calls_answered),
      uniqueCustomers: int(r.unique_customers),
      excluded: int(r.excluded_internal_or_vendor_calls),
    }))
    .sort((a, b) => a.weekStart.localeCompare(b.weekStart));
}

export function buildCalls(weeks: CsrCallWeek[], lizStartWeek: string = CSR_LIZ_START_WEEK): CsrCalls {
  const done = weeks.filter((w) => !w.isCurrent);
  const inAvg = done.filter((w) => w.weekStart >= lizStartWeek).slice(-CSR_AVERAGE_WEEKS);
  const avg = inAvg.length ? (Object.fromEntries(CALL_MEASURES.map((k) => [k, sum(inAvg.map((w) => w[k])) / inAvg.length])) as Record<CallMeasure, number>) : null;
  return {
    thisWeek: weeks.find((w) => w.isCurrent) ?? null,
    lastWeek: done.length ? done[done.length - 1] : null,
    avg,
    weeksInAverage: inAvg.length,
    averageStart: inAvg.length ? inAvg[0].weekStart : null,
  };
}

export type CsrCoaching = {
  weekStart: string;
  csrName: string;
  callsReviewed: number | null;
  wentWell: string[];
  toImprove: string[];
  summary: string | null;
  updatedBy: string | null;
  updatedAtCt: string | null;
};

/** Coaching text is shown to managers only, but phone numbers and emails never leave the API even if someone pastes one in. */
export function scrubText(text: string): string {
  return text
    .replace(/[\w.+-]+@[\w-]+(?:\.[\w-]+)+/g, "[email removed]")
    .replace(/(?:\+?1[\s.-]?)?\(?\b\d{3}\)?[\s.-]?\d{3}[\s.-]?\d{4}\b/g, "[phone removed]");
}

const toStrings = (v: unknown): string[] => {
  let arr: unknown = v;
  if (typeof v === "string") {
    try { arr = JSON.parse(v); } catch { arr = [v]; }
  }
  return Array.isArray(arr) ? arr.filter((x): x is string => typeof x === "string" && x.trim() !== "").map((x) => scrubText(x.trim())) : [];
};

/** null when the table has no row yet (the page shows an empty state). */
export function parseCoachingRow(rows: Raw[]): CsrCoaching | null {
  const r = rows[0];
  if (!r) return null;
  const summary = typeof r.summary === "string" && r.summary.trim() ? scrubText(r.summary.trim()) : null;
  return {
    weekStart: String(r.week_start),
    csrName: typeof r.csr_name === "string" && r.csr_name ? r.csr_name : "Liz",
    callsReviewed: num(r.calls_reviewed),
    wentWell: toStrings(r.went_well),
    toImprove: toStrings(r.to_improve),
    summary,
    updatedBy: typeof r.updated_by === "string" ? r.updated_by : null,
    updatedAtCt: typeof r.updated_at_ct === "string" ? r.updated_at_ct : null,
  };
}

export type CsrWeekly = {
  weeks: CsrKpiWeek[]; // up to 17, oldest first; the last is usually the in-progress week
  thisWeek: CsrKpiWeek | null;
  lastWeek: CsrKpiWeek | null; // latest complete week = the headline
  avg: CsrAverages;
  calls: CsrCalls;
  coaching: CsrCoaching | null;
};

export function buildCsrWeekly(input: { kpiRows: Raw[]; callRows: Raw[]; coachingRows: Raw[]; pooledSpeedMedianMin: number | null }): CsrWeekly {
  const weeks = parseKpiRows(input.kpiRows);
  const done = weeks.filter((w) => !w.isCurrent);
  return {
    weeks,
    thisWeek: weeks.find((w) => w.isCurrent) ?? null,
    lastWeek: done.length ? done[done.length - 1] : null,
    avg: buildAverages(weeks, input.pooledSpeedMedianMin),
    calls: buildCalls(parseCallRows(input.callRows)),
    coaching: parseCoachingRow(input.coachingRows),
  };
}

export type SeriesKey = "leads" | "bookings" | "bookedRate" | "heldRate" | "close" | "ticket" | "canceled" | "speed";
export type SeriesKind = "count" | "percent" | "money" | "minutes";
export type SeriesDef = {
  key: SeriesKey;
  label: string;
  unit: string;
  kind: SeriesKind;
  lowerIsBetter?: boolean;
  /** Per-week value; null = no defensible value (empty denominator), drawn as a gap, never 0. */
  get: (w: CsrKpiWeek) => number | null;
  /** Optional stacked parts that add up to get() (bookings: inspections + sales appointments). */
  parts?: (w: CsrKpiWeek) => { label: string; value: number }[];
  avg: (a: CsrAverages) => number | null;
  caveat: string;
};

export const SERIES: Record<SeriesKey, SeriesDef> = {
  leads: { key: "leads", label: "Total inbound leads", unit: "clean CRM jobs created per week", kind: "count", get: (w) => w.inboundLeads, avg: (a) => a.leads, caveat: "Jobs created that week with spam, test, duplicate, out-of-area, admin and storm-alert jobs removed (metrics.lead_exclusions). Not deduplicated people." },
  bookings: { key: "bookings", label: "Bookings by Liz (first appointment per lead)", unit: "bookings per week", kind: "count", get: (w) => w.bookingsTotal, parts: (w) => [{ label: "Inspections", value: w.bookingsInspections }, { label: "Sales appointments", value: w.bookingsSalesAppts }], avg: (a) => a.bookingsTotal, caveat: "Clean-lead jobs whose first approved appointment task was created by Liz, dated by task creation. Reschedules and second appointments do not count again. Her history starts the week of Nov 30, so the average only covers weeks since then." },
  bookedRate: { key: "bookedRate", label: "Booked rate (Liz)", unit: "% of the week's inbound leads", kind: "percent", get: (w) => w.csrBookedRatePct, avg: (a) => a.csrBookedRatePct, caveat: "Leads created that week that Liz booked, at any later time, divided by that week's inbound leads. Recent weeks keep rising as appointments get booked. Liz-only; Michelle and other staff are excluded." },
  heldRate: { key: "heldRate", label: "Appointment held rate", unit: "% of appointments due", kind: "percent", get: (w) => w.apptHeldRatePct, avg: (a) => a.apptHeldRatePct, caveat: "Appointments with an approved task scheduled that week (only up to now) whose task is checked off, divided by appointments due." },
  close: { key: "close", label: "Protected Close Rate (Sold ÷ Held)", unit: "% of first-held jobs sold", kind: "percent", get: (w) => w.closeRatioPct, avg: (a) => a.closeRatioPct, caveat: "Protected Close Rate = Sold ÷ Held. Each job counts once, in the week of its first held appointment; sold means sold today. Distinct from True Gross (Net Sold ÷ Clean Leads) on /sales. Recent weeks are immature and keep rising as jobs close. Target 40%." },
  ticket: { key: "ticket", label: "Avg signed sale ticket", unit: "USD per signed sale", kind: "money", get: (w) => w.avgSignedSaleTicket, avg: (a) => a.avgSignedSaleTicket, caveat: "Average approved-estimate (else last estimate) total of jobs that first entered a sold status that week, amounts above $0 only. Small samples swing widely; the weekly average is weighted by sample size." },
  canceled: { key: "canceled", label: "Canceled sold job rate", unit: "% of jobs sold that week", kind: "percent", lowerIsBetter: true, get: (w) => w.canceledSoldRatePct, avg: (a) => a.canceledSoldRatePct, caveat: "Jobs sold that week that later moved to Lost or Dead. The counts are tiny and there is no cancel-reason field, so read the counts, not the percentage." },
  speed: { key: "speed", label: "Speed to lead (median)", unit: "minutes to first human response", kind: "minutes", lowerIsBetter: true, get: (w) => w.speedMedianMin, avg: (a) => a.speedMedianMin, caveat: "Median business-hours minutes (Mon–Fri 8:00 AM–6:00 PM CT; weekends, holidays, and office closures like Nov 25–27, Dec 23–27, and Dec 31–Jan 1 excluded; after-hours starts at next 8:00 AM open) from first inbound contact (up to 7 days before JobNimbus job creation) to a live answered Quo call or first human outbound Quo call/text (live Gmail sync pending). Excludes Bob Blake's jobs (kept in company funnel), Storm/Hail Alert auto-jobs, and spam/non-leads." },
};

/** Which trend series each scorecard tile explores. */
export const METRIC_SERIES: Record<string, SeriesKey[]> = {
  leads: ["leads"],
  booked: ["bookings", "bookedRate"],
  held: ["heldRate"],
  close: ["close"],
  ticket: ["ticket"],
  canceled: ["canceled"],
  speed: ["speed"],
};
