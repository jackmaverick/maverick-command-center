import { describe, expect, it } from "vitest";
import { chicagoToday } from "./inbound-sales-weekly";
import {
  addMonths,
  buildBookedRate,
  buildMonthlyMetric,
  buildMonthlyResponse,
  buildMonthlySources,
  buildWindows,
  daysInMonth,
  monthStartOf,
  MONTHLY_GOALS,
  type DailyCallRow,
} from "./inbound-sales-monthly";
import { COHORT_SQL, LIZ_CALLS_DAILY_SQL, LIZ_CALLS_WEEKLY_SQL, SOURCE_MONTHLY_SQL } from "./inbound-sales-sql";

const day = (monthStart: string, n: number) => `${monthStart.slice(0, 8)}${String(n).padStart(2, "0")}`;

describe("month boundaries (America/Chicago)", () => {
  it("knows month lengths including leap Februaries", () => {
    expect(daysInMonth("2026-12-01")).toBe(31);
    expect(daysInMonth("2026-11-01")).toBe(30);
    expect(daysInMonth("2026-02-01")).toBe(28);
    expect(daysInMonth("2028-02-01")).toBe(29);
  });
  it("adds months across year boundaries", () => {
    expect(addMonths("2026-12-01", 1)).toBe("2027-01-01");
    expect(addMonths("2027-01-01", -3)).toBe("2026-10-01");
    expect(addMonths("2026-12-01", -12)).toBe("2025-12-01");
  });
  it("uses the Chicago calendar day, not UTC, around midnight and month end", () => {
    // 2026-12-01 03:00 UTC is still Nov 30, 9pm in Chicago.
    expect(chicagoToday(new Date("2026-12-01T03:00:00Z"))).toBe("2026-11-30");
    expect(monthStartOf(chicagoToday(new Date("2026-12-01T03:00:00Z")))).toBe("2026-11-01");
    expect(chicagoToday(new Date("2026-12-01T07:00:00Z"))).toBe("2026-12-01");
  });
  it("windows: this month, last month and the 3 complete trailing months", () => {
    const w = buildWindows("2026-12-11");
    expect(w).toMatchObject({ thisStart: "2026-12-01", thisDays: 31, daysElapsed: 11, lastStart: "2026-11-01", lastDays: 30, queryFrom: "2026-09-01" });
    expect(w.trailingStarts).toEqual(["2026-09-01", "2026-10-01", "2026-11-01"]);
  });
  it("windows in January look back across the year end; on day 1 one day has elapsed", () => {
    const w = buildWindows("2027-01-01");
    expect(w.trailingStarts).toEqual(["2026-10-01", "2026-11-01", "2026-12-01"]);
    expect(w.daysElapsed).toBe(1);
  });
});

describe("monthly pace math", () => {
  const w = buildWindows("2026-12-11");
  // Dec: 2 leads a day for the first 11 days = 22. Nov: 3/day for 30 days = 90. Oct: 90 total (3/day for 30 of 31). Sep: 60 (2/day).
  const by = new Map<string, number>();
  for (let d = 1; d <= 11; d++) by.set(day("2026-12-01", d), 2);
  for (let d = 1; d <= 30; d++) by.set(day("2026-11-01", d), 3);
  for (let d = 1; d <= 30; d++) by.set(day("2026-10-01", d), 3);
  for (let d = 1; d <= 30; d++) by.set(day("2026-09-01", d), 2);
  const m = buildMonthlyMetric("leads", by, w);

  it("month to date and linear projected month-end pace", () => {
    expect(m.mtd).toBe(22);
    expect(m.projected).toBe(62); // 22 / 11 * 31
  });
  it("last month and the trailing 3-month average", () => {
    expect(m.lastMonth).toBe(90);
    expect(m.trailing.map((t) => t.total)).toEqual([60, 90, 90]);
    expect(m.trailingAvg).toBe(80);
    expect(m.trailingMonthsUsed).toBe(3);
  });
  it("paces against the trailing average through the same day when no goal is set", () => {
    expect(m.benchmarkKind).toBe("trailing-average");
    // avg cumulative through day 11 = mean(22, 33, 33) = 29.333
    expect(m.benchmarkToDate).toBeCloseTo(29.333, 2);
    expect(m.pctVsPace).toBeCloseTo((22 - 29.333) / 29.333 * 100, 1);
    expect(m.projectedPctVsBenchmark).toBeCloseTo((62 - 80) / 80 * 100, 5);
  });
  it("a set goal wins over the trailing average and paces linearly over the month", () => {
    const g = buildMonthlyMetric("leads", by, w, 93);
    expect(g.benchmarkKind).toBe("goal");
    expect(g.benchmarkToDate).toBeCloseTo((93 * 11) / 31, 5);
    expect(g.projectedPctVsBenchmark).toBeCloseTo((62 - 93) / 93 * 100, 5);
  });
  it("no goals are set today", () => {
    expect(Object.values(MONTHLY_GOALS).every((g) => g === null)).toBe(true);
  });
  it("chart series: future days are null, cumulative is monotonic, projected starts at today", () => {
    expect(m.cumulative.thisMonth).toHaveLength(31);
    expect(m.cumulative.thisMonth[10]).toBe(22);
    expect(m.cumulative.thisMonth[11]).toBeNull();
    expect(m.daily.thisMonth[11]).toBeNull();
    expect(m.cumulative.lastMonth[29]).toBe(90);
    expect(m.cumulative.projected[9]).toBeNull();
    expect(m.cumulative.projected[10]).toBe(22);
    expect(m.cumulative.projected[30]).toBe(62);
    const cum = m.cumulative.avg;
    for (let i = 1; i < cum.length; i++) expect(cum[i]).toBeGreaterThanOrEqual(cum[i - 1]);
  });
  it("a zero benchmark gives no percent instead of a fake one", () => {
    const empty = buildMonthlyMetric("leads", new Map(), w);
    expect(empty.mtd).toBe(0);
    expect(empty.projected).toBe(0);
    expect(empty.pctVsPace).toBeNull();
    expect(empty.projectedPctVsBenchmark).toBeNull();
  });
  it("day one projects the single day across the month", () => {
    const w1 = buildWindows("2026-12-01");
    const x = buildMonthlyMetric("leads", new Map([["2026-12-01", 3]]), w1);
    expect(x.projected).toBe(93);
  });
});

describe("Liz metrics start Nov 30", () => {
  const w = buildWindows("2026-12-11");
  const calls = new Map<string, number>([["2026-11-30", 40], ["2026-12-01", 20], ["2026-12-02", 10]]);
  const m = buildMonthlyMetric("lizTotalCalls", calls, w, null, "2026-11-30");
  it("last month is partial and there is no trailing average yet", () => {
    expect(m.lastMonth).toBe(40);
    expect(m.lastMonthPartial).toBe(true);
    expect(m.trailingAvg).toBeNull();
    expect(m.trailingMonthsUsed).toBe(0);
    expect(m.benchmarkKind).toBe("none");
    expect(m.pctVsPace).toBeNull();
    expect(m.mtd).toBe(30);
  });
  it("a month that ends before the data starts is not shown as 0", () => {
    const early = buildMonthlyMetric("lizTotalCalls", calls, buildWindows("2026-11-20"), null, "2026-11-30");
    expect(early.lastMonth).toBeNull();
  });
});

describe("booked rate (strict) is recalculated from counts", () => {
  const w = buildWindows("2026-12-11");
  const rows = [
    { day: "2026-09-10", leads: 80, booked: 40, sold: 0 },
    { day: "2026-10-10", leads: 100, booked: 30, sold: 0 },
    { day: "2026-11-10", leads: 20, booked: 10, sold: 0 },
    { day: "2026-12-03", leads: 10, booked: 4, sold: 0 },
    { day: "2026-12-20", leads: 99, booked: 99, sold: 0 }, // future day: never counted in MTD
  ];
  const b = buildBookedRate(rows, w);
  it("trailing rate is total booked over total leads, not the mean of monthly rates", () => {
    expect(b.trailingAvg).toEqual({ booked: 80, leads: 200, rate: 40 });
    expect(b.lastMonth.rate).toBe(50);
  });
  it("month to date only counts elapsed days", () => {
    expect(b.mtd).toMatchObject({ booked: 4, leads: 10, rate: 40 });
    expect(b.ptsVsTrailing).toBeCloseTo(0, 5);
  });
  it("no leads means no rate, not 0%", () => {
    expect(buildBookedRate([], w).mtd.rate).toBeNull();
    expect(buildBookedRate([], w).ptsVsTrailing).toBeNull();
  });
});

describe("lead sources by month", () => {
  const rows = [
    { month_start: "2026-12-01", label: "Website", n: 5 },
    { month_start: "2026-12-01", label: "Bob's Referral", n: 1 },
    { month_start: "2026-12-01", label: "Mia’s Referral", n: 2 },
    { month_start: "2026-12-01", label: "Roofle", n: 0 },
    { month_start: "2026-11-01", label: "Unknown", n: 7 },
    { month_start: "2026-11-01", label: "Website", n: 4 },
  ];
  it("shows only the selected month, merges team referrals and drops zero counts", () => {
    expect(buildMonthlySources(rows, "2026-12-01")).toEqual([{ label: "Website", count: 5 }, { label: "Team referral", count: 3 }]);
    expect(buildMonthlySources(rows, "2026-11-01")).toEqual([{ label: "Unknown", count: 7 }, { label: "Website", count: 4 }]);
  });
});

describe("response and SQL contract", () => {
  const calls: DailyCallRow[] = [{ day: "2026-12-08", outbound: 10, outbound_conversations: 4, inbound_answered: 6 }];
  const res = buildMonthlyResponse({ today: "2026-12-11", cohorts: [{ day: "2026-12-01", leads: 5, booked: 2, sold: 1 }], calls, sources: [], generatedAt: "2026-12-11T20:00:00Z" });
  it("covers the 6 series, no goals, and only aggregate keys (no PII fields)", () => {
    expect(Object.keys(res.metrics).sort()).toEqual(["booked", "leads", "lizInboundAnswered", "lizOutbound", "lizOutboundConversations", "lizTotalCalls"]);
    expect(res.goalsSet).toBe(false);
    expect(res.metrics.lizTotalCalls.mtd).toBe(16);
    expect(res.metrics.lizOutboundConversations.mtd).toBe(4);
    expect(JSON.stringify(res)).not.toMatch(/phone|email|address|customer|name":/i);
  });
  it("every statement is a read-only SELECT", () => {
    for (const sql of [COHORT_SQL, LIZ_CALLS_DAILY_SQL, LIZ_CALLS_WEEKLY_SQL, SOURCE_MONTHLY_SQL]) {
      expect(sql).not.toMatch(/\b(INSERT|UPDATE|DELETE|DROP|ALTER|TRUNCATE|CREATE|GRANT)\b/i);
      expect(sql.trim()).toMatch(/^(WITH|SELECT)/i);
    }
  });
  it("weekly and monthly share one Liz definition (same user, lines, conversation rule, exclusions)", () => {
    const strip = (s: string) => s.slice(0, s.lastIndexOf("SELECT to_char"));
    expect(strip(LIZ_CALLS_DAILY_SQL)).toBe(strip(LIZ_CALLS_WEEKLY_SQL));
    for (const needle of ["'USxBB3hvYn'", "'PNLPfOQFC6', 'PN9crfj67P'", "cust_words, 0) >= 15", "cust_turns, 0) >= 2", "openphone_phone_numbers", "is_sub_contractor", "'Supplier'"]) expect(LIZ_CALLS_DAILY_SQL).toContain(needle);
  });
  it("splits transcript words on whitespace, not on the letter s", () => {
    expect(LIZ_CALLS_DAILY_SQL).toContain("'\\s+'");
    expect(LIZ_CALLS_DAILY_SQL).not.toContain("'s+'");
  });
  it("daily SQL groups by Chicago day", () => {
    expect(LIZ_CALLS_DAILY_SQL).toContain("to_char(day_ct, 'YYYY-MM-DD') AS day");
    expect(LIZ_CALLS_DAILY_SQL).toContain("AT TIME ZONE 'America/Chicago')::date AS day_ct");
  });
});
