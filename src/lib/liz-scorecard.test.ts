import { describe, expect, it } from "vitest";
import { navigationGroups } from "@/components/layout/navigation";
import { buildSpeedToAppt } from "./inbound-sales-speed-to-appt";
import { speedToApptRows } from "./inbound-sales-speed-to-appt.fixture";
import type { InboundMonthlyResponse } from "./inbound-sales-monthly";
import type { InboundWeeklyResponse } from "./inbound-sales-weekly";
import weeklySample from "./fixtures/inbound-weekly-sample.json";
import monthlySample from "./fixtures/inbound-monthly-sample.json";
import { buildLizScorecard, herAverageLabel, medianBarPercent, shortHours } from "./liz-scorecard";

function weekly(): InboundWeeklyResponse {
  return { ...(weeklySample as unknown as InboundWeeklyResponse), speedToAppt: buildSpeedToAppt(speedToApptRows) };
}
const monthly = monthlySample as unknown as InboundMonthlyResponse;

describe("buildLizScorecard (sample weekly and monthly payloads)", () => {
  const card = buildLizScorecard(weekly(), monthly);

  it("compares this week, last week, and her average since Nov 30", () => {
    expect(card.herAverage).toEqual({ weeks: 2, start: "2026-11-30", label: "2 complete weeks since Nov 30" });
    expect(card.thisWeekStart).toBe("2026-12-14");
    expect(card.lastWeekStart).toBe("2026-12-07");
    expect(card.bookings.total).toEqual({ thisWeek: 1, lastWeek: 6, average: 7.5 });
    expect(card.bookings.inspections).toEqual({ thisWeek: 1, lastWeek: 6, average: 7.5 });
    expect(card.bookings.salesAppts).toEqual({ thisWeek: 0, lastWeek: 0, average: 0 });
    expect(card.bookedRate.thisPct).toBe(0);
    expect(card.bookedRate.lastPct).toBe(31.3);
    expect(card.bookedRate.averagePct).toBeCloseTo(44.12, 1);
    expect(card.bookedRate).toMatchObject({ thisBooked: 0, thisLeads: 3, lastBooked: 5, lastLeads: 16, averageBooked: 15, averageLeads: 34 });
  });

  it("maps Liz's five call measures and leaves team, vendor, and internal calls out of the totals", () => {
    const byKey = Object.fromEntries(card.calls.lines.map((line) => [line.key, line]));
    expect(byKey.outboundMade).toMatchObject({ thisWeek: 20, lastWeek: 45, average: 74 });
    expect(byKey.outboundConnected).toMatchObject({ thisWeek: 5, lastWeek: 24, average: 26.5 });
    expect(byKey.outboundConversations).toMatchObject({ thisWeek: 2, lastWeek: 21, average: 24 });
    expect(byKey.inboundAnswered).toMatchObject({ thisWeek: 8, lastWeek: 27, average: 26 });
    expect(byKey.totalCalls).toMatchObject({ thisWeek: 28, lastWeek: 72, average: 100 });
    expect(card.calls.weeksInAverage).toBe(2);
    expect(card.calls.averageStart).toBe("2026-11-30");
    expect(card.calls.excludedThis).toBe(5);
    expect(card.calls.excludedLast).toBe(49);
  });

  it("keeps held, close, ticket, and canceled on the team window, with the 40% close target", () => {
    expect(card.held).toMatchObject({ lastPct: 75, lastNum: 6, lastDen: 8, thisPct: 100, thisNum: 1, thisDen: 1, averageWeeks: 13 });
    expect(card.held.averagePct).toBeCloseTo(80.42, 1);
    expect(card.close.targetPct).toBe(40);
    expect(card.close).toMatchObject({ lastPct: 33.3, lastNum: 2, lastDen: 6, thisNum: 0, thisDen: 1 });
    expect(card.ticket).toMatchObject({ lastWeek: 4870, thisWeek: 5756, lastN: 5, thisN: 1, averageWeeks: 13 });
    expect(card.ticket.average).toBeCloseTo(16214.24, 0);
    expect(card.canceled).toMatchObject({ lastNum: 0, lastDen: 6, lastPct: 0, thisNum: 0, thisDen: 1 });
    expect(card.canceled.averagePct).toBeCloseTo(3.66, 1);
    expect(card.canceled.averageDen).toBeGreaterThan(0);
  });

  it("carries speed-to-lead coverage and the pooled median, not an average of weekly medians", () => {
    expect(card.speedToLead).toMatchObject({
      lastMedianMin: 20.3,
      thisMedianMin: 3804.5,
      pooledMedianMin: 53,
      lastCovered: 12,
      lastLeads: 16,
      lastCoveragePct: 75,
      thisCovered: 2,
      thisLeads: 3,
      pooledWeeks: 13,
    });
  });

  it("maps Liz's speed to appointment, with gaps where she booked nothing", () => {
    expect(card.speedToAppt.lastLizMedianHours).toBe(0.4);
    expect(card.speedToAppt.lastLizPctWithin24h).toBe(25);
    expect(card.speedToAppt).toMatchObject({ lastLizLeads: 16, lastLizBooked: 5, lastTeamLeads: 16, lastTeamBooked: 8 });
    expect(card.speedToAppt.weekToDateText).toBe("n/a, no leads 24h old yet");
    expect(card.speedToAppt.weekToDateN).toBe(0);
    expect(card.speedToAppt.weekToDateSmallSample).toBe(true);
    expect(card.speedToAppt.trend).toHaveLength(8);
    const gap = card.speedToAppt.trend.find((w) => w.weekStart === "2026-11-23")!;
    expect(gap.gap).toBe(true);
    expect(gap.lizMedianHours).toBeNull();
    expect(gap.barPercent).toBeNull();
    const early = card.speedToAppt.trend.find((w) => w.weekStart === "2026-11-09")!;
    expect(early.beforeLiz).toBe(true);
    expect(early.gap).toBe(false);
    expect(early.lizMedianHours).toBe(379.1);
    const current = card.speedToAppt.trend.find((w) => w.isCurrent)!;
    expect(current.gap).toBe(true);
    const started = card.speedToAppt.trend.find((w) => w.weekStart === "2026-11-30")!;
    expect(started.gap).toBe(false);
    expect(started.beforeLiz).toBe(false);
  });

  it("maps monthly call pace and labels the strict booked rate as a separate team figure", () => {
    expect(card.monthly).toMatchObject({ monthStart: "2026-12-01", daysElapsed: 14, daysInMonth: 31, goalsSet: false, lizStartDay: "2026-11-30" });
    const calls = Object.fromEntries(card.monthly!.calls.map((row) => [row.id, row]));
    expect(calls.lizTotalCalls).toMatchObject({ mtd: 211, projected: 467.2, lastMonth: 18, lastMonthPartial: true, trailingAvg: null });
    expect(calls.lizOutbound.mtd).toBe(150);
    expect(calls.lizOutboundConversations.mtd).toBe(44);
    expect(calls.lizInboundAnswered.mtd).toBe(61);
    expect(card.monthly!.teamStrictBooked).toEqual({ rate: 50, booked: 16, leads: 32 });
  });

  it("keeps the coaching note, and strips a phone or email if one is pasted in", () => {
    expect(card.coaching?.wentWell[0]).toContain("Fast same-day follow-through");
    expect(card.coaching?.toImprove.length).toBeGreaterThan(0);
    const dirty = weekly();
    dirty.csr.coaching = {
      ...dirty.csr.coaching!,
      summary: "Call 913-555-0199 or liz@example.com",
      wentWell: ["Ok"],
      toImprove: ["Text +1 (913) 555-0148"],
    };
    const cleaned = buildLizScorecard(dirty, null);
    expect(cleaned.coaching?.summary).toBe("Call [phone removed] or [email removed]");
    expect(cleaned.coaching?.toImprove[0]).toContain("[phone removed]");
    expect(JSON.stringify(cleaned)).not.toContain("913-555-0199");
    expect(JSON.stringify(cleaned)).not.toContain("liz@example.com");
    expect(cleaned.monthly).toBeNull();
  });

  it("shows the empty coaching state as a null note", () => {
    const source = weekly();
    source.csr.coaching = null;
    expect(buildLizScorecard(source, monthly).coaching).toBeNull();
  });
});

describe("scorecard helpers", () => {
  it("labels the week count, and treats a missing median as a gap", () => {
    expect(herAverageLabel(2, "2026-11-30")).toBe("2 complete weeks since Nov 30");
    expect(herAverageLabel(1, "2026-11-30")).toBe("1 complete week since Nov 30");
    expect(herAverageLabel(0, null)).toBe("No complete week since Nov 30");
    expect(shortHours(0.4)).toBe("24m");
    expect(shortHours(null)).toBe("gap");
    expect(medianBarPercent(null)).toBeNull();
    expect(medianBarPercent(0.4)).toBeGreaterThan(0);
    expect(medianBarPercent(379.1)).toBeGreaterThan(medianBarPercent(0.4)!);
  });

  it("adds Liz's scorecard to the sales-funnel nav", () => {
    const sales = navigationGroups.find((group) => group.label === "Sales Funnel");
    expect(sales?.tabs).toContainEqual({ href: "/liz", label: "Liz's Scorecard" });
  });
});
