import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { buildDayByDay, buildLizCalls, buildSourceDistribution, buildWeeklyCohorts, type InboundWeeklyResponse } from "@/lib/inbound-sales-weekly";
import { SourceMix, TrendChart, WeeklyCrmChart, type WeeklyState } from "./weekly-views";
import InboundSalesPage from "./page";

const today = "2026-12-11";
const crmRows = [
  ["2026-11-30", 7], ["2026-12-01", 3], ["2026-12-02", 3], ["2026-12-03", 3], ["2026-12-04", 7], ["2026-12-05", 1],
  ["2026-12-07", 9], ["2026-12-08", 2], ["2026-12-09", 1], ["2026-12-10", 3], ["2026-12-11", 3],
].map(([day, all]) => ({ day: day as string, all: all as number, website: 0 }));
// Audit numbers (strict booked): last week 11/24, this week 6/18, 13 weeks 105/265.
const cohortRows = [{ day: "2026-09-08", leads: 241, booked: 94, sold: 0 }, { day: "2026-12-01", leads: 24, booked: 11, sold: 6 }, { day: "2026-12-08", leads: 18, booked: 6, sold: 2 }];
const data: InboundWeeklyResponse = {
  generatedAt: "2026-12-11T20:00:00Z",
  timeZone: "America/Chicago",
  crm: buildDayByDay(crmRows, today),
  cohorts: buildWeeklyCohorts(cohortRows, today),
  sources: buildSourceDistribution([{ label: "Website", last_week: 4, this_week: 5 }]),
  lizCalls: buildLizCalls([
    { week_start: "2026-11-30", outbound: 103, outbound_conversations: 26, inbound_answered: 25 },
    { week_start: "2026-12-07", outbound: 42, outbound_conversations: 20, inbound_answered: 28 },
  ], today),
};
const ready: WeeklyState = { status: "ready", data };
const html = (el: ReturnType<typeof createElement>) => renderToStaticMarkup(el);

describe("weekly views render", () => {
  it("day-by-day chart shows Mon–Sun, both weeks, the average and today", () => {
    const out = html(createElement(WeeklyCrmChart, { state: ready }));
    for (const d of ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"]) expect(out).toContain(d);
    expect(out).toContain("Fri · today");
    expect(out).toContain("This week (Dec 7–Dec 13)");
    expect(out).toContain("Last week (Nov 30–Dec 6)");
    expect(out).toContain("Weekday average (13 complete weeks)");
    expect(out).toContain("This week so far (5 of 7 days)");
  });
  it("trend chart plots leads and booked rate; unverified KPIs get a compact note, not a scaffold", () => {
    expect(html(createElement(TrendChart, { state: ready, metricId: "leads", metricTitle: "Total inbound leads", needs: "x" }))).toContain("Weekly average (13 complete weeks)");
    expect(html(createElement(TrendChart, { state: ready, metricId: "booked", metricTitle: "Booked rate", needs: "x" }))).toContain("%");
    const none = html(createElement(TrendChart, { state: ready, metricId: "held", metricTitle: "Appointment held rate", needs: "Scheduled time" }));
    expect(none).toContain("no verified weekly series yet");
    expect(none).not.toContain("scaffold");
  });
  it("strict booked rate shows the audit's 45.8% last week, 33.3% this week, 39.6% 13-week average", () => {
    const out = html(createElement(TrendChart, { state: ready, metricId: "booked", metricTitle: "Booked rate", needs: "x" }));
    expect(out).toContain("45.8%");
    expect(out).toContain("33.3%");
    expect(out).toContain("Weekly average (13 complete weeks): 39.6%");
    expect(out).toContain("strict");
  });
  it("avg signed sale ticket stays off", () => {
    expect(html(createElement(TrendChart, { state: ready, metricId: "ticket", metricTitle: "Avg signed sale ticket", needs: "x" }))).toContain("no verified weekly series yet");
  });
  it("source mix defaults to This week, offers Last week, and lists only sources with leads", () => {
    const out = html(createElement(SourceMix, { state: ready }));
    expect(out).toContain("This week");
    expect(out).toContain("Last week");
    expect(out).toMatch(/aria-pressed="true"[^>]*>This week/);
    expect(out).toContain("Dec 7–Dec 13 (so far) · 5 leads");
    expect(out).not.toContain("avg");
  });
  it("shows loading and error states instead of empty charts", () => {
    expect(html(createElement(WeeklyCrmChart, { state: { status: "loading" } }))).toContain("Loading");
    expect(html(createElement(WeeklyCrmChart, { state: { status: "error" } }))).toContain("Could not load");
  });
  it("page: KPIs come first, YTD and Channel coverage are gone, the calls tile is live", () => {
    const out = html(createElement(InboundSalesPage));
    expect(out.indexOf("Weekly performance")).toBeGreaterThan(-1);
    expect(out.indexOf("Weekly performance")).toBeLessThan(out.indexOf("Weekly trend"));
    expect(out.indexOf("Weekly trend")).toBeLessThan(out.indexOf("Customer-facing calls this week vs last week"));
    expect(out).not.toMatch(/Year to date|YTD|Channel coverage|scaffold|Awaiting verified data/);
    expect(out).not.toContain("28</strong>");
    expect(out).toContain("Customer-facing calls this week vs last week");
    expect(out).toContain("Loading Liz");
    expect(out).not.toMatch(/Reporting schedule and readiness|Monday 7am Central refresh|Live read-only data|Meeting preparation|Before this becomes a scorecard|Agree on the rules/);
  });
});
