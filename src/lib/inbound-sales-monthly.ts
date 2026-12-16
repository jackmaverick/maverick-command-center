// Monthly-pace helpers for /monthly-pace. Pure functions: the API route feeds them SELECT results.
// Month convention: calendar month in America/Chicago. A "complete" month is one that has fully ended.
// Stat definitions are the SAME as /inbound-sales (see inbound-sales-sql.ts); only the period changes.

import { INBOUND_TZ, LIZ_START_WEEK, addDays, pctVsAvg, sourceDisplayLabel, type DailyCohortRow } from "./inbound-sales-weekly";

export { INBOUND_TZ };

/** Months in the "trailing average": the last 3 complete calendar months before the current one. */
export const TRAILING_MONTHS = 3;
/** First day Liz is on the phones (scorecard window starts Mon 11/30). Months before this are not full for her. */
export const LIZ_START_DAY = LIZ_START_WEEK;
/** The 40% close ratio target is the only specified benchmark (completed-appointment basis). Reference only. */
export const CLOSE_RATIO_TARGET_PCT = 40;

export type MetricId = "leads" | "booked" | "lizTotalCalls" | "lizOutbound" | "lizOutboundConversations" | "lizInboundAnswered";
/**
 * Verified monthly goals. NONE exist today: none in the repo, shared metrics docs, or Supabase (checked Dec 11, 2026).
 * Set a number here once Jack approves one; the page then paces against it instead of the trailing 3-month average.
 */
export const MONTHLY_GOALS: Record<MetricId, number | null> = {
  leads: null,
  booked: null,
  lizTotalCalls: null,
  lizOutbound: null,
  lizOutboundConversations: null,
  lizInboundAnswered: null,
};

export const METRIC_IDS = Object.keys(MONTHLY_GOALS) as MetricId[];

export const monthStartOf = (day: string): string => `${day.slice(0, 7)}-01`;

export function addMonths(monthStart: string, n: number): string {
  const [y, m] = monthStart.split("-").map(Number);
  const idx = y * 12 + (m - 1) + n;
  const year = Math.floor(idx / 12);
  return `${year}-${String((idx % 12) + 1).padStart(2, "0")}-01`;
}

export function daysInMonth(monthStart: string): number {
  const [y, m] = monthStart.split("-").map(Number);
  return new Date(Date.UTC(y, m, 0)).getUTCDate();
}

export type MonthWindows = {
  today: string;
  thisStart: string;
  thisDays: number;
  daysElapsed: number; // 1..thisDays, including today
  lastStart: string;
  lastDays: number;
  trailingStarts: string[]; // oldest first, ends with last month
  queryFrom: string; // oldest trailing month start
};

export function buildWindows(today: string): MonthWindows {
  const thisStart = monthStartOf(today);
  const trailingStarts = Array.from({ length: TRAILING_MONTHS }, (_, i) => addMonths(thisStart, -(TRAILING_MONTHS - i)));
  const lastStart = trailingStarts[trailingStarts.length - 1];
  return {
    today,
    thisStart,
    thisDays: daysInMonth(thisStart),
    daysElapsed: Number(today.slice(8, 10)),
    lastStart,
    lastDays: daysInMonth(lastStart),
    trailingStarts,
    queryFrom: trailingStarts[0],
  };
}

const sum = (xs: number[]) => xs.reduce((a, b) => a + b, 0);
const round1 = (v: number) => Math.round(v * 10) / 10;

/** Daily values for one calendar month, index 0 = day 1. `limit` caps how many days are read (null after = not yet). */
export function dailyValues(byDay: Map<string, number>, monthStart: string, days: number): number[] {
  return Array.from({ length: days }, (_, i) => byDay.get(addDays(monthStart, i)) ?? 0);
}

const cumulative = (xs: number[]) => {
  let run = 0;
  return xs.map((v) => (run += v));
};

export type MonthlyMetric = {
  id: MetricId;
  mtd: number;
  /** Linear pace: mtd / days elapsed x days in month. Rounded to 1 decimal. */
  projected: number;
  lastMonth: number | null; // null if the month is entirely before the metric's data starts
  lastMonthPartial: boolean; // data starts mid-month (Liz)
  trailing: { month: string; total: number }[]; // only complete months with data, oldest first
  trailingAvg: number | null; // mean of those months; null if none
  trailingMonthsUsed: number;
  goal: number | null;
  benchmarkKind: "goal" | "trailing-average" | "none";
  /** Benchmark for the whole month: the goal, else the trailing monthly average. */
  benchmark: number | null;
  /** Benchmark through today: benchmark paced linearly (goal) or the trailing months' average cumulative through the same day. */
  benchmarkToDate: number | null;
  /** (mtd - benchmarkToDate) / benchmarkToDate, null if there is no benchmark or it is 0. */
  pctVsPace: number | null;
  /** (projected - benchmark) / benchmark. */
  projectedPctVsBenchmark: number | null;
  /** 1..31 chart series. thisMonth is null for days that have not happened. */
  daily: { thisMonth: (number | null)[]; lastMonth: number[]; avg: number[] };
  cumulative: { thisMonth: (number | null)[]; lastMonth: number[]; avg: number[]; projected: (number | null)[] };
};

/** `dataStart` = first day the metric has data (Liz: Nov 30). Months starting before it are partial, not in the average. */
export function buildMonthlyMetric(id: MetricId, byDay: Map<string, number>, w: MonthWindows, goal: number | null = MONTHLY_GOALS[id], dataStart: string | null = null): MonthlyMetric {
  const lastEnd = addDays(w.lastStart, w.lastDays - 1);
  const thisDaily = dailyValues(byDay, w.thisStart, w.thisDays).map((v, i) => (i < w.daysElapsed ? v : null));
  const mtd = sum(thisDaily.map((v) => v ?? 0));
  const projected = round1((mtd / w.daysElapsed) * w.thisDays);

  const monthsUsable = w.trailingStarts.filter((s) => dataStart === null || s >= dataStart);
  const trailingDaily = monthsUsable.map((s) => dailyValues(byDay, s, daysInMonth(s)));
  const trailing = monthsUsable.map((s, i) => ({ month: s, total: sum(trailingDaily[i]) }));
  const trailingAvg = trailing.length ? sum(trailing.map((t) => t.total)) / trailing.length : null;

  const lastDaily = dailyValues(byDay, w.lastStart, w.lastDays);
  const lastMonthExists = dataStart === null || dataStart <= lastEnd;
  const lastMonthPartial = dataStart !== null && dataStart > w.lastStart && dataStart <= lastEnd;

  // Day-aligned averages across the usable trailing months. A day past a short month's end carries that month's total.
  const avgDaily = Array.from({ length: 31 }, (_, d) => (trailingDaily.length ? sum(trailingDaily.map((t) => t[d] ?? 0)) / trailingDaily.length : 0));
  const trailingCum = trailingDaily.map(cumulative);
  const avgCum = Array.from({ length: 31 }, (_, d) => (trailingCum.length ? sum(trailingCum.map((c) => c[Math.min(d, c.length - 1)])) / trailingCum.length : 0));

  const benchmarkKind: MonthlyMetric["benchmarkKind"] = goal !== null ? "goal" : trailingAvg !== null ? "trailing-average" : "none";
  const benchmark = goal !== null ? goal : trailingAvg;
  const benchmarkToDate = goal !== null ? (goal * w.daysElapsed) / w.thisDays : trailingAvg !== null ? avgCum[w.daysElapsed - 1] : null;

  const thisCum = cumulative(thisDaily.map((v) => v ?? 0)).map((v, i) => (i < w.daysElapsed ? v : null));
  const perDay = mtd / w.daysElapsed;
  const projectedLine = thisCum.map((v, i) => (i < w.daysElapsed - 1 ? null : round1(perDay * (i + 1))));

  return {
    id,
    mtd,
    projected,
    lastMonth: lastMonthExists ? sum(lastDaily) : null,
    lastMonthPartial,
    trailing,
    trailingAvg,
    trailingMonthsUsed: trailing.length,
    goal,
    benchmarkKind,
    benchmark,
    benchmarkToDate,
    pctVsPace: benchmarkToDate === null ? null : pctVsAvg(mtd, benchmarkToDate),
    projectedPctVsBenchmark: benchmark === null ? null : pctVsAvg(projected, benchmark),
    daily: { thisMonth: thisDaily, lastMonth: lastDaily, avg: avgDaily.slice(0, 31) },
    cumulative: { thisMonth: thisCum, lastMonth: cumulative(lastDaily), avg: avgCum, projected: projectedLine },
  };
}

export type RateBucket = { month: string; booked: number; leads: number; rate: number | null };
export type MonthlyBookedRate = {
  mtd: RateBucket;
  lastMonth: RateBucket;
  trailing: RateBucket[]; // each complete trailing month
  trailingAvg: { booked: number; leads: number; rate: number | null }; // recalculated from counts, never averaged
  /** Percentage points: MTD rate minus trailing rate. null if either side has no leads. */
  ptsVsTrailing: number | null;
};

const bucket = (month: string, rows: Map<string, DailyCohortRow>, days: number, limitDays = days): RateBucket => {
  let booked = 0, leads = 0;
  for (let i = 0; i < limitDays; i++) {
    const r = rows.get(addDays(month, i));
    if (r) { booked += r.booked; leads += r.leads; }
  }
  return { month, booked, leads, rate: leads > 0 ? (booked / leads) * 100 : null };
};

/** Strict booked rate (Jack, Dec 11) from counts: jobs created in the month whose history reached a strict scheduled status. */
export function buildBookedRate(rows: DailyCohortRow[], w: MonthWindows): MonthlyBookedRate {
  const byDay = new Map(rows.map((r) => [r.day, r]));
  const trailing = w.trailingStarts.map((s) => bucket(s, byDay, daysInMonth(s)));
  const booked = sum(trailing.map((t) => t.booked));
  const leads = sum(trailing.map((t) => t.leads));
  const mtd = bucket(w.thisStart, byDay, w.thisDays, w.daysElapsed);
  const trailingRate = leads > 0 ? (booked / leads) * 100 : null;
  return {
    mtd,
    lastMonth: trailing[trailing.length - 1],
    trailing,
    trailingAvg: { booked, leads, rate: trailingRate },
    ptsVsTrailing: mtd.rate !== null && trailingRate !== null ? mtd.rate - trailingRate : null,
  };
}

export type MonthSourceRow = { month_start: string; label: string; n: number };
export type MonthlySource = { label: string; count: number };
export type MonthlySources = { thisMonth: MonthlySource[]; lastMonth: MonthlySource[] };

/** One selected month, labels merged (team members' personal referrals -> Team referral), zero-count sources dropped. */
export function buildMonthlySources(rows: MonthSourceRow[], monthStart: string): MonthlySource[] {
  const merged = new Map<string, number>();
  for (const r of rows) {
    if (r.month_start !== monthStart) continue;
    const label = sourceDisplayLabel(r.label);
    merged.set(label, (merged.get(label) ?? 0) + r.n);
  }
  return [...merged.entries()]
    .filter(([, count]) => count > 0)
    .map(([label, count]) => ({ label, count }))
    .sort((a, b) => b.count - a.count || a.label.localeCompare(b.label));
}

export type DailyCallRow = { day: string; outbound: number; outbound_conversations: number; inbound_answered: number };

export type InboundMonthlyResponse = {
  generatedAt: string;
  /** When this payload was successfully fetched. Present on API responses. */
  fetched_at?: string;
  /** True when the response is a previously fetched payload served after a failed or stale refresh. */
  stale?: boolean;
  timeZone: string;
  windows: MonthWindows;
  lizStartDay: string;
  closeRatioTargetPct: number;
  goalsSet: boolean;
  metrics: Record<MetricId, MonthlyMetric>;
  bookedRate: MonthlyBookedRate;
  sources: MonthlySources;
};

export function buildMonthlyResponse(args: { today: string; cohorts: DailyCohortRow[]; calls: DailyCallRow[]; sources: MonthSourceRow[]; generatedAt: string; goals?: Record<MetricId, number | null> }): InboundMonthlyResponse {
  const w = buildWindows(args.today);
  const goals = args.goals ?? MONTHLY_GOALS;
  const map = (rows: { day: string }[], pick: (r: never) => number) => new Map(rows.map((r) => [r.day, pick(r as never)]));
  const cohortMap = (pick: (r: DailyCohortRow) => number) => map(args.cohorts, pick as (r: never) => number);
  const callMap = (pick: (r: DailyCallRow) => number) => map(args.calls, pick as (r: never) => number);
  const m = (id: MetricId, by: Map<string, number>, dataStart: string | null = null) => buildMonthlyMetric(id, by, w, goals[id], dataStart);
  return {
    generatedAt: args.generatedAt,
    timeZone: INBOUND_TZ,
    windows: w,
    lizStartDay: LIZ_START_DAY,
    closeRatioTargetPct: CLOSE_RATIO_TARGET_PCT,
    goalsSet: METRIC_IDS.some((id) => goals[id] !== null),
    metrics: {
      leads: m("leads", cohortMap((r) => r.leads)),
      booked: m("booked", cohortMap((r) => r.booked)),
      lizTotalCalls: m("lizTotalCalls", callMap((r) => r.outbound + r.inbound_answered), LIZ_START_DAY),
      lizOutbound: m("lizOutbound", callMap((r) => r.outbound), LIZ_START_DAY),
      lizOutboundConversations: m("lizOutboundConversations", callMap((r) => r.outbound_conversations), LIZ_START_DAY),
      lizInboundAnswered: m("lizInboundAnswered", callMap((r) => r.inbound_answered), LIZ_START_DAY),
    },
    bookedRate: buildBookedRate(args.cohorts, w),
    sources: { thisMonth: buildMonthlySources(args.sources, w.thisStart), lastMonth: buildMonthlySources(args.sources, w.lastStart) },
  };
}
