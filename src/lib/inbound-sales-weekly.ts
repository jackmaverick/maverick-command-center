// Weekly-only helpers for /inbound-sales. Pure functions: the API route feeds them SELECT results.
// Week convention: Monday to Sunday in America/Chicago. A "complete" week is one that has fully ended.

export const INBOUND_TZ = "America/Chicago";
export const WEEKDAY_LABELS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"] as const;

/** Raw job rows are counted as in the Dec 7 historical review: public.jobs by CRM creation date, no spam filter. */
export const WEBSITE_LABELS = ["Website", "Website - Contact Form", "Website Form - JNM", "Roofle"] as const;

export type DailyCrmRow = { day: string; all: number; website: number };
export type DailyCohortRow = { day: string; leads: number; booked: number; sold: number; website?: number };

const DAY_MS = 86_400_000;
const parse = (day: string) => Date.parse(`${day}T00:00:00Z`);
const fmt = (ms: number) => new Date(ms).toISOString().slice(0, 10);
export const addDays = (day: string, n: number) => fmt(parse(day) + n * DAY_MS);

/** Monday (YYYY-MM-DD) of the week containing `day`. */
export function weekStartOf(day: string): string {
  const dow = (new Date(parse(day)).getUTCDay() + 6) % 7; // Mon=0 … Sun=6
  return addDays(day, -dow);
}

/** Today's calendar date in America/Chicago as YYYY-MM-DD. */
export function chicagoToday(now: Date = new Date()): string {
  const p = new Intl.DateTimeFormat("en-CA", { timeZone: INBOUND_TZ, year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(now);
  const get = (t: string) => p.find((x) => x.type === t)!.value;
  return `${get("year")}-${get("month")}-${get("day")}`;
}

/** The weekly average is the trailing 13 complete Mon–Sun weeks (same basis as Sales Metrics Manager's audit). */
export const AVERAGE_WEEKS = 13;

/** Monday of the first week in the average: AVERAGE_WEEKS complete weeks before the current one. */
export function averageStartOf(today: string): string {
  return addDays(weekStartOf(today), -7 * AVERAGE_WEEKS);
}

const sum = (xs: number[]) => xs.reduce((a, b) => a + b, 0);

/** Percent difference vs. a baseline. null when the baseline is 0/missing, so the page shows — instead of a fake 0%. */
export function pctVsAvg(value: number, avg: number): number | null {
  if (!Number.isFinite(avg) || avg <= 0) return null;
  return (value - avg) / avg * 100;
}

export type DayCompare = {
  label: (typeof WEEKDAY_LABELS)[number];
  thisDate: string;
  lastDate: string;
  thisWeek: number | null; // null = day has not happened yet
  lastWeek: number;
  avg: number; // average for this weekday across complete weeks
  thisWeekWebsite: number | null;
  lastWeekWebsite: number;
};

export type DayByDay = {
  today: string;
  thisWeekStart: string;
  lastWeekStart: string;
  days: DayCompare[];
  daysElapsed: number; // 1–7, including today
  thisWeekToDate: number;
  avgThroughToday: number; // sum of the weekday averages for the days already elapsed
  lastWeekTotal: number;
  avgWeek: number; // sum of the 7 weekday averages = average complete week
  weeksInAverage: number;
  averageStart: string; // Monday of the first complete week in the average
  averageEnd: string; // Sunday of the last complete week in the average
};

export function buildDayByDay(rows: DailyCrmRow[], today: string): DayByDay {
  const byDay = new Map(rows.map((r) => [r.day, r]));
  const thisWeekStart = weekStartOf(today);
  const lastWeekStart = addDays(thisWeekStart, -7);
  const averageStart = averageStartOf(today);
  const weeksInAverage = AVERAGE_WEEKS;
  const totals = Array<number>(7).fill(0);
  for (let w = 0; w < weeksInAverage; w++) {
    const ws = addDays(averageStart, w * 7);
    for (let d = 0; d < 7; d++) totals[d] += byDay.get(addDays(ws, d))?.all ?? 0;
  }
  const avgFor = (d: number) => (weeksInAverage > 0 ? totals[d] / weeksInAverage : 0);
  const daysElapsed = Math.round((parse(today) - parse(thisWeekStart)) / DAY_MS) + 1;
  const days: DayCompare[] = WEEKDAY_LABELS.map((label, d) => {
    const thisDate = addDays(thisWeekStart, d);
    const lastDate = addDays(lastWeekStart, d);
    const happened = thisDate <= today;
    return {
      label,
      thisDate,
      lastDate,
      thisWeek: happened ? byDay.get(thisDate)?.all ?? 0 : null,
      lastWeek: byDay.get(lastDate)?.all ?? 0,
      avg: avgFor(d),
      thisWeekWebsite: happened ? byDay.get(thisDate)?.website ?? 0 : null,
      lastWeekWebsite: byDay.get(lastDate)?.website ?? 0,
    };
  });
  return {
    today,
    thisWeekStart,
    lastWeekStart,
    days,
    daysElapsed,
    thisWeekToDate: sum(days.map((d) => d.thisWeek ?? 0)),
    avgThroughToday: sum(days.slice(0, daysElapsed).map((d) => d.avg)),
    lastWeekTotal: sum(days.map((d) => d.lastWeek)),
    avgWeek: sum(days.map((d) => d.avg)),
    weeksInAverage,
    averageStart,
    averageEnd: addDays(thisWeekStart, -1),
  };
}

export type WeekCohort = { weekStart: string; complete: boolean; leads: number; booked: number; sold: number };
export type WeeklyCohorts = {
  weeks: WeekCohort[]; // the 13 average weeks plus the current (incomplete) one
  avg: { leads: number; booked: number; sold: number; bookedRate: number | null };
  weeksInAverage: number;
};

/** Buckets daily cohort rows (jobs created that day) into Mon–Sun weeks; the average uses complete weeks only. */
export function buildWeeklyCohorts(rows: DailyCohortRow[], today: string): WeeklyCohorts {
  const thisWeekStart = weekStartOf(today);
  const first = averageStartOf(today);
  const buckets = new Map<string, WeekCohort>();
  for (let ws = first; ws <= thisWeekStart; ws = addDays(ws, 7)) buckets.set(ws, { weekStart: ws, complete: ws < thisWeekStart, leads: 0, booked: 0, sold: 0 });
  for (const r of rows) {
    const b = buckets.get(weekStartOf(r.day));
    if (!b) continue;
    b.leads += r.leads;
    b.booked += r.booked;
    b.sold += r.sold;
  }
  const weeks = [...buckets.values()];
  const done = weeks.filter((w) => w.complete);
  const n = done.length;
  const total = (k: "leads" | "booked" | "sold") => sum(done.map((w) => w[k]));
  return {
    weeks,
    weeksInAverage: n,
    avg: {
      leads: n ? total("leads") / n : 0,
      booked: n ? total("booked") / n : 0,
      sold: n ? total("sold") / n : 0,
      bookedRate: total("leads") > 0 ? total("booked") / total("leads") * 100 : null,
    },
  };
}

export type SourceCountRow = { label: string; last_week: number; this_week: number };
export type SourceCount = { label: string; count: number };
export type SourceDistribution = { thisWeek: SourceCount[]; lastWeek: SourceCount[] };

/** Team members' personal referral labels ("Bob's Referral") are grouped, matching the anonymized Dec 7 snapshot. */
export const sourceDisplayLabel = (label: string) => (/['’]s Referral$/i.test(label) ? "Team referral" : label);

/** This week's and last week's lead sources: only sources with at least one lead, largest first. */
export function buildSourceDistribution(rows: SourceCountRow[]): SourceDistribution {
  const pick = (key: "this_week" | "last_week"): SourceCount[] => {
    const merged = new Map<string, number>();
    for (const r of rows) merged.set(sourceDisplayLabel(r.label), (merged.get(sourceDisplayLabel(r.label)) ?? 0) + r[key]);
    return [...merged.entries()].filter(([, n]) => n > 0).map(([label, count]) => ({ label, count })).sort((x, y) => y.count - x.count || x.label.localeCompare(y.label));
  };
  return { thisWeek: pick("this_week"), lastWeek: pick("last_week") };
}

/** Liz's first full week on the phones (scorecard window starts Mon 11/30; one stray call the week of 11/16). */
export const LIZ_START_WEEK = "2026-11-30";

export type LizCallRow = { week_start: string; outbound: number; outbound_conversations: number; inbound_answered: number };
export type LizCallWeek = { totalCalls: number; outbound: number; outboundConversations: number; inboundAnswered: number };
export type LizCalls = {
  thisWeekStart: string;
  lastWeekStart: string;
  thisWeek: LizCallWeek;
  lastWeek: LizCallWeek | null; // null if last week was before Liz started
  avg: LizCallWeek | null; // null until one complete week exists
  weeksInAverage: number; // complete weeks since LIZ_START_WEEK, capped at AVERAGE_WEEKS
  averageStart: string | null;
};

const toWeek = (r: LizCallRow | undefined): LizCallWeek => {
  const outbound = r?.outbound ?? 0;
  const inboundAnswered = r?.inbound_answered ?? 0;
  return { totalCalls: outbound + inboundAnswered, outbound, outboundConversations: r?.outbound_conversations ?? 0, inboundAnswered };
};

/** Weekly Liz call metrics: this week vs last week vs the average of complete weeks since she started (max 13). */
export function buildLizCalls(rows: LizCallRow[], today: string, startWeek: string = LIZ_START_WEEK): LizCalls {
  const byWeek = new Map(rows.map((r) => [r.week_start, r]));
  const thisWeekStart = weekStartOf(today);
  const lastWeekStart = addDays(thisWeekStart, -7);
  const avgStart = [averageStartOf(today), startWeek].sort()[1];
  const weeks: string[] = [];
  for (let ws = avgStart; ws < thisWeekStart; ws = addDays(ws, 7)) weeks.push(ws);
  const n = weeks.length;
  const keys = ["totalCalls", "outbound", "outboundConversations", "inboundAnswered"] as const;
  let avg: LizCallWeek | null = null;
  if (n > 0) {
    const ws = weeks.map((w) => toWeek(byWeek.get(w)));
    avg = Object.fromEntries(keys.map((k) => [k, sum(ws.map((w) => w[k])) / n])) as LizCallWeek;
  }
  return {
    thisWeekStart,
    lastWeekStart,
    thisWeek: toWeek(byWeek.get(thisWeekStart)),
    lastWeek: lastWeekStart >= startWeek ? toWeek(byWeek.get(lastWeekStart)) : null,
    avg,
    weeksInAverage: n,
    averageStart: n > 0 ? avgStart : null,
  };
}

export type InboundWeeklyResponse = {
  generatedAt: string;
  timeZone: string;
  crm: DayByDay;
  cohorts: WeeklyCohorts;
  sources: SourceDistribution;
  lizCalls: LizCalls;
};
