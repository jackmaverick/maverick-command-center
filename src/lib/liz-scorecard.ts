// Personal scorecard for /liz. Pure mapping over the weekly and monthly API payloads.
// Those payloads already come from the read-only metrics.v_csr_* views (see inbound-sales-weekly-api.ts
// and the monthly route). This module does not query or write anything.
//
// Her average is the complete weeks since Mon Nov 30, 2026 (Liz's first week on the phones), capped at 13
// by the shared data layer. The week in progress is never included. Team measures (held, close, ticket,
// canceled, speed to lead) use the trailing 13 complete weeks and are labeled as team, not as hers.

import { CSR_LIZ_START_WEEK, scrubText, type CsrCoaching, type CsrKpiWeek, type CsrWeekly } from "./inbound-sales-csr";
import { CLOSE_RATIO_TARGET_PCT, type InboundMonthlyResponse, type MetricId } from "./inbound-sales-monthly";
import { weekToDate24h, type ApptTrendWeek, type SpeedToAppt } from "./inbound-sales-speed-to-appt";
import type { InboundWeeklyResponse } from "./inbound-sales-weekly";

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const CALL_LINES = [
  { key: "outboundMade", label: "Outbound made" },
  { key: "outboundConnected", label: "Connected" },
  { key: "outboundConversations", label: "With a conversation" },
  { key: "inboundAnswered", label: "Inbound answered" },
  { key: "totalCalls", label: "Total" },
] as const;

export type CallLineKey = (typeof CALL_LINES)[number]["key"];

/** Log-scale bar height for a median (0–100). Null stays null so a week with no bookings is a gap, never a zero-height bar. */
const BAR_FLOOR_H = 5 / 60;
const BAR_CEIL_H = 384;
export function medianBarPercent(hours: number | null): number | null {
  if (hours === null || !Number.isFinite(hours)) return null;
  const v = Math.min(Math.max(hours, BAR_FLOOR_H), BAR_CEIL_H);
  return ((Math.log(v) - Math.log(BAR_FLOOR_H)) / (Math.log(BAR_CEIL_H) - Math.log(BAR_FLOOR_H))) * 100;
}

/** Compact chart label. Null is a gap, not zero hours. */
export function shortHours(hours: number | null): string {
  if (hours === null || !Number.isFinite(hours)) return "gap";
  if (hours < 1) return Math.round(Math.max(hours, 0) * 60) + "m";
  if (hours < 48) return (hours < 10 ? hours.toFixed(1) : String(Math.round(hours))) + "h";
  return (hours / 24).toFixed(1).replace(/\.0$/, "") + "d";
}

export function shortDay(day: string): string {
  return `${MONTHS[Number(day.slice(5, 7)) - 1]} ${Number(day.slice(8, 10))}`;
}

const sumBy = (weeks: CsrKpiWeek[], pick: (w: CsrKpiWeek) => number) => weeks.reduce((a, w) => a + pick(w), 0);

function teamWeeks(csr: CsrWeekly): CsrKpiWeek[] {
  return csr.weeks.filter((w) => !w.isCurrent).slice(-Math.max(csr.avg.weeksInAverage, 0));
}

function lizWeeks(csr: CsrWeekly): CsrKpiWeek[] {
  return teamWeeks(csr).filter((w) => w.weekStart >= CSR_LIZ_START_WEEK);
}

export function herAverageLabel(weeks: number, start: string | null): string {
  if (weeks <= 0 || !start) return "No complete week since Nov 30";
  const noun = weeks === 1 ? "complete week" : "complete weeks";
  if (start === CSR_LIZ_START_WEEK) return `${weeks} ${noun} since Nov 30`;
  return `${weeks} ${noun} since ${shortDay(start)}`;
}

export type NumTrio = { thisWeek: number | null; lastWeek: number | null; average: number | null };

export type RatioCard = {
  thisPct: number | null;
  lastPct: number | null;
  averagePct: number | null;
  thisNum: number | null;
  thisDen: number | null;
  lastNum: number | null;
  lastDen: number | null;
  averageNum: number;
  averageDen: number;
  averageWeeks: number;
  averageStart: string | null;
  averageEnd: string | null;
};

export type ApptTrendPoint = {
  weekStart: string;
  isCurrent: boolean;
  /** Week starts before Liz was booking (Nov 30). A slow number here is not her pace. */
  beforeLiz: boolean;
  /** True when she booked nothing: the median is omitted (a gap), never plotted as 0. */
  gap: boolean;
  lizMedianHours: number | null;
  lizBooked: number;
  lizLeads: number;
  /** Percent of all leads that week. The in-progress week uses leads old enough for 24h. */
  lizPctWithin24h: number | null;
  barPercent: number | null;
};

export type MonthlyCallPace = {
  id: MetricId;
  label: string;
  mtd: number;
  projected: number;
  lastMonth: number | null;
  lastMonthPartial: boolean;
  trailingAvg: number | null;
};

export type LizScorecardModel = {
  today: string;
  thisWeekStart: string | null;
  thisWeekEnd: string | null;
  lastWeekStart: string | null;
  lastWeekEnd: string | null;
  herAverage: { weeks: number; start: string | null; label: string };
  bookings: { total: NumTrio; inspections: NumTrio; salesAppts: NumTrio };
  bookedRate: {
    thisPct: number | null;
    lastPct: number | null;
    averagePct: number | null;
    thisBooked: number | null;
    thisLeads: number | null;
    lastBooked: number | null;
    lastLeads: number | null;
    averageBooked: number;
    averageLeads: number;
  };
  calls: {
    lines: { key: CallLineKey; label: string; thisWeek: number | null; lastWeek: number | null; average: number | null }[];
    weeksInAverage: number;
    averageStart: string | null;
    excludedThis: number | null;
    excludedLast: number | null;
  };
  held: RatioCard;
  close: RatioCard & { targetPct: number };
  ticket: NumTrio & { thisN: number | null; lastN: number | null; averageN: number; averageWeeks: number; averageStart: string | null; averageEnd: string | null };
  canceled: RatioCard;
  speedToLead: {
    thisMedianMin: number | null;
    lastMedianMin: number | null;
    pooledMedianMin: number | null;
    thisCovered: number | null;
    thisLeads: number | null;
    thisCoveragePct: number | null;
    lastCovered: number | null;
    lastLeads: number | null;
    lastCoveragePct: number | null;
    thisWithin15Pct: number | null;
    lastWithin15Pct: number | null;
    pooledCoveragePct: number | null;
    pooledWeeks: number;
  };
  speedToAppt: {
    lastLizMedianHours: number | null;
    lastLizPctWithin24h: number | null;
    lastLizPctWithin1h: number | null;
    lastLizPctWithin48h: number | null;
    lastLizAvgHours: number | null;
    lastLizLeads: number | null;
    lastLizBooked: number | null;
    lastTeamMedianHours: number | null;
    lastTeamPctWithin24h: number | null;
    lastTeamLeads: number | null;
    lastTeamBooked: number | null;
    weekToDateText: string;
    weekToDateN: number;
    weekToDateSmallSample: boolean;
    trend: ApptTrendPoint[];
  };
  monthly: null | {
    monthStart: string;
    daysElapsed: number;
    daysInMonth: number;
    goalsSet: boolean;
    lizStartDay: string;
    calls: MonthlyCallPace[];
    /** Strict status-history booked rate for all staff. Not Liz's task-creator rate. */
    teamStrictBooked: { rate: number | null; booked: number; leads: number };
  };
  coaching: CsrCoaching | null;
};

const trio = (thisWeek: number | null, lastWeek: number | null, average: number | null): NumTrio => ({ thisWeek, lastWeek, average });

function pick(week: CsrKpiWeek | null, value: number | null | undefined): number | null {
  if (!week) return null;
  return value ?? null;
}

function ratioCard(csr: CsrWeekly, num: (w: CsrKpiWeek) => number, den: (w: CsrKpiWeek) => number, pct: (w: CsrKpiWeek) => number | null, averagePct: number | null): RatioCard {
  const done = teamWeeks(csr);
  const tw = csr.thisWeek;
  const lw = csr.lastWeek;
  return {
    thisPct: tw ? pct(tw) : null,
    lastPct: lw ? pct(lw) : null,
    averagePct,
    thisNum: tw ? num(tw) : null,
    thisDen: tw ? den(tw) : null,
    lastNum: lw ? num(lw) : null,
    lastDen: lw ? den(lw) : null,
    averageNum: sumBy(done, num),
    averageDen: sumBy(done, den),
    averageWeeks: csr.avg.weeksInAverage,
    averageStart: csr.avg.averageStart,
    averageEnd: csr.avg.averageEnd,
  };
}

function lizPct24(slot: ApptTrendWeek): number | null {
  const liz = slot.liz;
  if (!liz) return null;
  if (slot.isCurrent) return liz.leadsAged24h > 0 ? liz.pctWithin24hAged : null;
  return liz.pctWithin24h;
}

function trendPoint(slot: ApptTrendWeek): ApptTrendPoint {
  const liz = slot.liz;
  const median = liz && liz.booked > 0 ? liz.medianHours : null;
  return {
    weekStart: slot.weekStart,
    isCurrent: slot.isCurrent,
    beforeLiz: slot.weekStart < CSR_LIZ_START_WEEK,
    gap: median === null,
    lizMedianHours: median,
    lizBooked: liz?.booked ?? 0,
    lizLeads: liz?.leads ?? 0,
    lizPctWithin24h: lizPct24(slot),
    barPercent: medianBarPercent(median),
  };
}

const MONTHLY_CALLS: { id: MetricId; label: string }[] = [
  { id: "lizTotalCalls", label: "Total calls" },
  { id: "lizOutbound", label: "Outbound made" },
  { id: "lizOutboundConversations", label: "With a conversation" },
  { id: "lizInboundAnswered", label: "Inbound answered" },
];

function emptySpeed(speed: SpeedToAppt | undefined): LizScorecardModel["speedToAppt"] {
  const lastLiz = speed?.lastWeek?.liz ?? null;
  const lastTeam = speed?.lastWeek?.team ?? null;
  const wtd = weekToDate24h(speed?.thisWeek?.liz ?? null);
  return {
    lastLizMedianHours: lastLiz?.medianHours ?? null,
    lastLizPctWithin24h: lastLiz?.pctWithin24h ?? null,
    lastLizPctWithin1h: lastLiz?.pctWithin1h ?? null,
    lastLizPctWithin48h: lastLiz?.pctWithin48h ?? null,
    lastLizAvgHours: lastLiz?.avgHours ?? null,
    lastLizLeads: lastLiz?.leads ?? null,
    lastLizBooked: lastLiz?.booked ?? null,
    lastTeamMedianHours: lastTeam?.medianHours ?? null,
    lastTeamPctWithin24h: lastTeam?.pctWithin24h ?? null,
    lastTeamLeads: lastTeam?.leads ?? null,
    lastTeamBooked: lastTeam?.booked ?? null,
    weekToDateText: wtd.text,
    weekToDateN: wtd.n,
    weekToDateSmallSample: wtd.smallSample,
    trend: (speed?.trend ?? []).map(trendPoint),
  };
}

/** Maps the existing weekly (and optional monthly) payloads into Liz's scorecard. Read-only. */
export function buildLizScorecard(weekly: InboundWeeklyResponse, monthly: InboundMonthlyResponse | null = null): LizScorecardModel {
  const csr = weekly.csr;
  const tw = csr.thisWeek;
  const lw = csr.lastWeek;
  const hers = lizWeeks(csr);
  const calls = csr.calls;
  return {
    today: weekly.crm.today,
    thisWeekStart: tw?.weekStart ?? null,
    thisWeekEnd: tw?.weekEnd ?? null,
    lastWeekStart: lw?.weekStart ?? null,
    lastWeekEnd: lw?.weekEnd ?? null,
    herAverage: {
      weeks: csr.avg.lizWeeksInAverage,
      start: csr.avg.lizAverageStart,
      label: herAverageLabel(csr.avg.lizWeeksInAverage, csr.avg.lizAverageStart),
    },
    bookings: {
      total: trio(pick(tw, tw?.bookingsTotal), pick(lw, lw?.bookingsTotal), csr.avg.bookingsTotal),
      inspections: trio(pick(tw, tw?.bookingsInspections), pick(lw, lw?.bookingsInspections), csr.avg.bookingsInspections),
      salesAppts: trio(pick(tw, tw?.bookingsSalesAppts), pick(lw, lw?.bookingsSalesAppts), csr.avg.bookingsSalesAppts),
    },
    bookedRate: {
      thisPct: tw?.csrBookedRatePct ?? null,
      lastPct: lw?.csrBookedRatePct ?? null,
      averagePct: csr.avg.csrBookedRatePct,
      thisBooked: tw ? tw.cohortBookedByCsr : null,
      thisLeads: tw ? tw.inboundLeads : null,
      lastBooked: lw ? lw.cohortBookedByCsr : null,
      lastLeads: lw ? lw.inboundLeads : null,
      averageBooked: sumBy(hers, (w) => w.cohortBookedByCsr),
      averageLeads: sumBy(hers, (w) => w.inboundLeads),
    },
    calls: {
      lines: CALL_LINES.map((line) => ({
        key: line.key,
        label: line.label,
        thisWeek: calls.thisWeek ? calls.thisWeek[line.key] : null,
        lastWeek: calls.lastWeek ? calls.lastWeek[line.key] : null,
        average: calls.avg ? calls.avg[line.key] : null,
      })),
      weeksInAverage: calls.weeksInAverage,
      averageStart: calls.averageStart,
      excludedThis: calls.thisWeek?.excluded ?? null,
      excludedLast: calls.lastWeek?.excluded ?? null,
    },
    held: ratioCard(csr, (w) => w.apptsHeld, (w) => w.apptsDue, (w) => w.apptHeldRatePct, csr.avg.apptHeldRatePct),
    close: { ...ratioCard(csr, (w) => w.heldCohortSold, (w) => w.heldJobsFirstTime, (w) => w.closeRatioPct, csr.avg.closeRatioPct), targetPct: monthly?.closeRatioTargetPct ?? CLOSE_RATIO_TARGET_PCT },
    ticket: {
      ...trio(pick(tw, tw?.avgSignedSaleTicket ?? null), pick(lw, lw?.avgSignedSaleTicket ?? null), csr.avg.avgSignedSaleTicket),
      thisN: tw ? tw.soldJobsWithAmount : null,
      lastN: lw ? lw.soldJobsWithAmount : null,
      averageN: sumBy(teamWeeks(csr), (w) => w.soldJobsWithAmount),
      averageWeeks: csr.avg.weeksInAverage,
      averageStart: csr.avg.averageStart,
      averageEnd: csr.avg.averageEnd,
    },
    canceled: ratioCard(csr, (w) => w.canceledSoldJobs, (w) => w.soldJobs, (w) => w.canceledSoldRatePct, csr.avg.canceledSoldRatePct),
    speedToLead: {
      thisMedianMin: tw?.speedMedianMin ?? null,
      lastMedianMin: lw?.speedMedianMin ?? null,
      pooledMedianMin: csr.avg.speedMedianMin,
      thisCovered: tw ? tw.speedCovered : null,
      thisLeads: tw ? tw.inboundLeads : null,
      thisCoveragePct: tw?.speedCoveragePct ?? null,
      lastCovered: lw ? lw.speedCovered : null,
      lastLeads: lw ? lw.inboundLeads : null,
      lastCoveragePct: lw?.speedCoveragePct ?? null,
      thisWithin15Pct: tw?.speedWithin15Pct ?? null,
      lastWithin15Pct: lw?.speedWithin15Pct ?? null,
      pooledCoveragePct: csr.avg.speedCoveragePct,
      pooledWeeks: csr.avg.weeksInAverage,
    },
    speedToAppt: emptySpeed(weekly.speedToAppt),
    monthly: monthly
      ? {
          monthStart: monthly.windows.thisStart,
          daysElapsed: monthly.windows.daysElapsed,
          daysInMonth: monthly.windows.thisDays,
          goalsSet: monthly.goalsSet,
          lizStartDay: monthly.lizStartDay,
          calls: MONTHLY_CALLS.map((row) => {
            const m = monthly.metrics[row.id];
            return { id: row.id, label: row.label, mtd: m.mtd, projected: m.projected, lastMonth: m.lastMonth, lastMonthPartial: m.lastMonthPartial, trailingAvg: m.trailingAvg };
          }),
          teamStrictBooked: { rate: monthly.bookedRate.mtd.rate, booked: monthly.bookedRate.mtd.booked, leads: monthly.bookedRate.mtd.leads },
        }
      : null,
    coaching: cleanCoaching(csr.coaching),
  };
}

/** Coaching is shown to managers, and a pasted phone or email still never reaches the page. */
function cleanCoaching(note: CsrCoaching | null): CsrCoaching | null {
  if (!note) return null;
  return {
    ...note,
    summary: note.summary ? scrubText(note.summary) : null,
    wentWell: note.wentWell.map(scrubText),
    toImprove: note.toImprove.map(scrubText),
    updatedBy: note.updatedBy ? scrubText(note.updatedBy) : null,
    csrName: scrubText(note.csrName),
  };
}
