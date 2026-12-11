import { describe, expect, it } from "vitest";
import {
  addDays,
  AVERAGE_WEEKS,
  averageStartOf,
  buildDayByDay,
  buildLizCalls,
  buildSourceDistribution,
  buildWeeklyCohorts,
  chicagoToday,
  pctVsAvg,
  weekStartOf,
} from "./inbound-sales-weekly";

describe("week helpers (Mon–Sun, Central)", () => {
  it("finds Monday of any day", () => {
    expect(weekStartOf("2026-12-11")).toBe("2026-12-07"); // Friday
    expect(weekStartOf("2026-12-07")).toBe("2026-12-07"); // Monday
    expect(weekStartOf("2026-12-13")).toBe("2026-12-07"); // Sunday
  });
  it("starts the 13-week average on 9/7 when this week starts 12/7", () => {
    expect(AVERAGE_WEEKS).toBe(13);
    expect(averageStartOf("2026-12-11")).toBe("2026-09-07");
  });
  it("uses the Chicago calendar day, not UTC", () => {
    expect(chicagoToday(new Date("2026-12-12T03:00:00Z"))).toBe("2026-12-11"); // 9pm CST Dec 11
  });
  it("computes pct vs average and refuses a zero baseline", () => {
    expect(pctVsAvg(30, 20)).toBe(50);
    expect(pctVsAvg(10, 20)).toBe(-50);
    expect(pctVsAvg(5, 0)).toBeNull();
  });
});

describe("buildDayByDay", () => {
  // 13 complete weeks 9/7–12/6: 2 jobs every Monday, 1 every Friday; last week overridden below
  const map = new Map<string, { day: string; all: number; website: number }>();
  for (let ws = "2026-09-07"; ws < "2026-12-07"; ws = addDays(ws, 7)) {
    map.set(ws, { day: ws, all: 2, website: 1 });
    map.set(addDays(ws, 4), { day: addDays(ws, 4), all: 1, website: 0 });
  }
  map.set("2026-11-30", { day: "2026-11-30", all: 5, website: 2 }); // last Monday
  map.set("2026-12-02", { day: "2026-12-02", all: 3, website: 1 }); // last Wednesday
  map.set("2026-12-07", { day: "2026-12-07", all: 4, website: 1 }); // this Monday
  map.set("2026-12-09", { day: "2026-12-09", all: 1, website: 0 }); // this Wednesday
  map.set("2025-01-01", { day: "2025-01-01", all: 50, website: 0 }); // before the window: ignored
  const data = [...map.values()];
  const r = buildDayByDay(data, "2026-12-09"); // Wednesday

  it("compares this week vs last week day by day", () => {
    expect(r.thisWeekStart).toBe("2026-12-07");
    expect(r.lastWeekStart).toBe("2026-11-30");
    expect(r.days.map((d) => d.label)).toEqual(["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"]);
    expect(r.days.map((d) => d.lastWeek)).toEqual([5, 0, 3, 0, 1, 0, 0]);
    expect(r.days.map((d) => d.thisWeek)).toEqual([4, 0, 1, null, null, null, null]); // future = null, not 0
    expect(r.thisWeekToDate).toBe(5);
    expect(r.lastWeekTotal).toBe(9);
    expect(r.daysElapsed).toBe(3);
  });
  it("averages the 13 complete weeks (includes last week, excludes this week)", () => {
    expect(r.weeksInAverage).toBe(13);
    expect(r.averageStart).toBe("2026-09-07");
    expect(r.averageEnd).toBe("2026-12-06");
    expect(r.days[0].avg).toBeCloseTo((12 * 2 + 5) / 13, 6); // Monday
    expect(r.days[2].avg).toBeCloseTo(3 / 13, 6); // Wednesday: only last week had jobs
    expect(r.days[4].avg).toBeCloseTo(1, 6);
    expect(r.avgWeek).toBeCloseTo(r.days.reduce((s, d) => s + d.avg, 0), 6);
    expect(r.avgThroughToday).toBeCloseTo(r.days[0].avg + r.days[1].avg + r.days[2].avg, 6);
  });
  it("on a Monday only today has elapsed; on a Sunday all seven have", () => {
    const m = buildDayByDay(data, "2026-12-07");
    expect(m.daysElapsed).toBe(1);
    expect(m.days.filter((d) => d.thisWeek !== null)).toHaveLength(1);
    const s = buildDayByDay(data, "2026-12-13");
    expect(s.daysElapsed).toBe(7);
    expect(s.days.every((d) => d.thisWeek !== null)).toBe(true);
  });
  it("returns zeros, not NaN, with no data", () => {
    const e = buildDayByDay([], "2026-12-09");
    expect(e.avgWeek).toBe(0);
    expect(e.thisWeekToDate).toBe(0);
  });
});

describe("buildWeeklyCohorts", () => {
  const rows = [
    { day: "2026-11-23", leads: 10, booked: 4, sold: 1 },
    { day: "2026-11-25", leads: 10, booked: 6, sold: 2 },
    { day: "2026-11-30", leads: 20, booked: 5, sold: 0 },
    { day: "2026-12-08", leads: 3, booked: 0, sold: 0 },
    { day: "2026-08-01", leads: 99, booked: 99, sold: 99 }, // older than the window: ignored
  ];
  const c = buildWeeklyCohorts(rows, "2026-12-09");
  it("buckets by Monday and marks the current week incomplete", () => {
    expect(c.weeks).toHaveLength(14);
    expect(c.weeks[c.weeks.length - 1]).toMatchObject({ weekStart: "2026-12-07", complete: false, leads: 3 });
    expect(c.weeks.find((w) => w.weekStart === "2026-11-23")).toMatchObject({ leads: 20, booked: 10, sold: 3, complete: true });
  });
  it("averages the 13 complete weeks and recomputes the rate from pooled counts", () => {
    expect(c.weeksInAverage).toBe(13);
    expect(c.avg.leads).toBeCloseTo(40 / 13, 6);
    expect(c.avg.bookedRate).toBeCloseTo(15 / 40 * 100, 6); // never an average of weekly rates
  });
  it("gives a null rate when there are no leads", () => {
    expect(buildWeeklyCohorts([], "2026-12-09").avg.bookedRate).toBeNull();
  });
});

describe("buildSourceDistribution", () => {
  it("returns this week and last week separately, only sources with leads, team referrals grouped", () => {
    const out = buildSourceDistribution([
      { label: "Website", last_week: 4, this_week: 5 },
      { label: "Bob's Referral", last_week: 3, this_week: 0 },
      { label: "Michael's Referral", last_week: 1, this_week: 0 },
      { label: "Unknown", last_week: 7, this_week: 6 },
      { label: "Direct Mail", last_week: 6, this_week: 0 },
      { label: "ChatGPT", last_week: 0, this_week: 1 },
    ]);
    expect(out.thisWeek).toEqual([{ label: "Unknown", count: 6 }, { label: "Website", count: 5 }, { label: "ChatGPT", count: 1 }]);
    expect(out.lastWeek).toEqual([
      { label: "Unknown", count: 7 }, { label: "Direct Mail", count: 6 }, { label: "Team referral", count: 4 }, { label: "Website", count: 4 },
    ]);
  });
});

describe("buildLizCalls", () => {
  const rows = [
    { week_start: "2026-11-16", outbound: 1, outbound_conversations: 0, inbound_answered: 0 }, // before her start week
    { week_start: "2026-11-30", outbound: 103, outbound_conversations: 26, inbound_answered: 25 },
    { week_start: "2026-12-07", outbound: 42, outbound_conversations: 20, inbound_answered: 28 },
  ];
  it("total calls = outbound + inbound answered; this week vs last week", () => {
    const r = buildLizCalls(rows, "2026-12-11");
    expect(r.thisWeek).toEqual({ totalCalls: 70, outbound: 42, outboundConversations: 20, inboundAnswered: 28 });
    expect(r.lastWeek).toEqual({ totalCalls: 128, outbound: 103, outboundConversations: 26, inboundAnswered: 25 });
  });
  it("averages only complete weeks since Liz started, ignoring the stray earlier call", () => {
    const r = buildLizCalls(rows, "2026-12-11");
    expect(r.weeksInAverage).toBe(1);
    expect(r.averageStart).toBe("2026-11-30");
    expect(r.avg?.totalCalls).toBe(128);
    const later = buildLizCalls(rows, "2026-12-16"); // next week: 2 complete weeks
    expect(later.weeksInAverage).toBe(2);
    expect(later.avg?.outbound).toBeCloseTo((103 + 42) / 2, 6);
  });
  it("caps the average at 13 weeks and has no average in Liz's first week", () => {
    expect(buildLizCalls([], "2027-06-01").weeksInAverage).toBe(13);
    const first = buildLizCalls([], "2026-12-02");
    expect(first.avg).toBeNull();
    expect(first.lastWeek).toBeNull();
  });
});
