import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { buildCsrWeekly } from "@/lib/inbound-sales-csr";
import { callRows, coachingRow, kpiRows } from "@/lib/inbound-sales-csr.fixture";
import { buildDayByDay, buildSourceDistribution, type InboundWeeklyResponse } from "@/lib/inbound-sales-weekly";
import { CoachingCard, LizCallsSection, niceStep, TrendWorkspace } from "./csr-views";
import { InboundSalesView } from "./inbound-sales-view";
import { SourceMix, WeeklyCrmChart, type WeeklyState } from "./weekly-views";
import InboundSalesPage from "./page";

const today = "2026-12-11";
const crmRows = [
  ["2026-11-30", 7], ["2026-12-01", 3], ["2026-12-02", 3], ["2026-12-03", 3], ["2026-12-04", 7], ["2026-12-05", 1],
  ["2026-12-07", 9], ["2026-12-08", 2], ["2026-12-09", 1], ["2026-12-10", 3], ["2026-12-11", 3],
].map(([day, all]) => ({ day: day as string, all: all as number, website: 0 }));
const make = (coachingRows: unknown[]): InboundWeeklyResponse => ({
  generatedAt: "2026-12-11T20:00:00Z",
  timeZone: "America/Chicago",
  crm: buildDayByDay(crmRows, today),
  sources: buildSourceDistribution([{ label: "Website", last_week: 4, this_week: 5 }]),
  csr: buildCsrWeekly({ kpiRows, callRows, coachingRows: coachingRows as Record<string, unknown>[], pooledSpeedMedianMin: 13.3 }),
});
const ready: WeeklyState = { status: "ready", data: make([coachingRow]) };
const readyEmpty: WeeklyState = { status: "ready", data: make([]) };
const html = (el: ReturnType<typeof createElement>) => renderToStaticMarkup(el);
const view = (state: WeeklyState) => html(createElement(InboundSalesView, { state }));

describe("day-by-day and sources (kept)", () => {
  it("day-by-day chart shows Mon–Sun, both weeks, the average and today", () => {
    const out = html(createElement(WeeklyCrmChart, { state: ready }));
    for (const d of ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"]) expect(out).toContain(d);
    expect(out).toContain("Fri · today");
    expect(out).toContain("This week (Dec 7–Dec 13)");
    expect(out).toContain("Last week (Nov 30–Dec 6)");
    expect(out).toContain("Weekday average (13 complete weeks)");
    expect(out).toContain("This week so far (5 of 7 days)");
  });
  it("source mix defaults to This week, offers Last week, and lists only sources with leads", () => {
    const out = html(createElement(SourceMix, { state: ready }));
    expect(out).toMatch(/aria-pressed="true"[^>]*>This week/);
    expect(out).toContain("Dec 7–Dec 13 (so far) · 5 leads");
    expect(out).not.toContain("avg");
  });
  it("shows loading and error states instead of empty charts", () => {
    expect(html(createElement(WeeklyCrmChart, { state: { status: "loading" } }))).toContain("Loading");
    expect(html(createElement(WeeklyCrmChart, { state: { status: "error" } }))).toContain("Could not load");
  });
});

describe("seven KPI tiles (canonical views)", () => {
  const out = view(ready);
  it("shows all seven KPIs with last week, weekly average and this week so far", () => {
    for (const t of ["Total inbound leads", "Booked", "Appointment held rate", "Close ratio", "Avg signed sale ticket", "Canceled sold job rate", "Speed to lead"]) expect(out).toContain(t);
    expect(out).toContain("Target 40%");
    expect(out).toContain("78.6%"); // held rate last week
    expect(out).toContain("22.2%"); // close ratio last week
    expect(out).toContain("$9,847"); // ticket last week
    expect(out).toContain("$4,870"); // ticket this week so far
    expect(out).toContain("59 min"); // speed to lead last week
    expect(out).toContain("13.3 min"); // pooled 13-week median
    expect(out).toContain("0 of 6 sold jobs canceled");
    expect(out).toContain("11 held of 14 appointments due");
    expect(out).toContain("2 sold of 9 first-held jobs");
  });
  it("Booked shows BOTH the count and the rate, with the inspections vs sales appointments split", () => {
    expect(out).toContain("55.6%"); // Liz booked rate last week
    expect(out).toContain("26.7%"); // this week so far
    expect(out).toContain("Liz booked 9 inspections · 0 sales appointments");
    expect(out).toContain("Liz booked 6 inspections · 0 sales appointments");
    expect(out).toContain("All staff: 11 bookings");
  });
  it("includes the speed-to-lead coverage note", () => {
    expect(out).toContain("Coverage 66.7% of leads (12 of 18)");
    expect(out).toContain("Web-form, Hatch and ReferPro leads have no intake time yet");
  });
  it("trend workspace plots all 17 weeks for the selected metric (booked has two charts)", () => {
    const leads = html(createElement(TrendWorkspace, { state: ready, metricId: "leads" }));
    expect((leads.match(/<g tabindex="0"/g) ?? []).length).toBe(17);
    expect(leads).toContain("Weekly average:");
    const booked = html(createElement(TrendWorkspace, { state: ready, metricId: "booked" }));
    expect(booked).toContain("Bookings by Liz");
    expect(booked).toContain("Booked rate (Liz)");
    expect(booked).toContain("Inspections");
    expect(booked).toContain("Sales appointments");
    for (const id of ["held", "close", "ticket", "canceled", "speed"]) expect((html(createElement(TrendWorkspace, { state: ready, metricId: id })).match(/<g tabindex="0"/g) ?? []).length).toBe(17);
  });
});

describe("chart axis", () => {
  it("picks round tick steps that cover the data", () => {
    expect(niceStep(9.7)).toBe(2.5);
    expect(niceStep(24)).toBe(10);
    for (const max of [3, 9.7, 24, 100, 46000, 0.4]) expect(niceStep(max) * 4).toBeGreaterThanOrEqual(max);
  });
});

describe("Liz's calls section", () => {
  const out = html(createElement(LizCallsSection, { state: ready }));
  it("shows the five measures for this week, last week and the weekly average", () => {
    for (const t of ["Outbound calls made", "Outbound calls connected", "Outbound calls with a conversation", "Inbound calls answered by Liz", "Total calls"]) expect(out).toContain(t);
    for (const n of ["45", "103", "24", "29", "21", "27", "72", "128", "25"]) expect(out).toContain(">" + n + "<");
    expect(out).toContain("Weekly average = 1 complete week since Liz started");
    expect(out).toContain("46 last week");
  });
  it("states loading and error plainly", () => {
    expect(html(createElement(LizCallsSection, { state: { status: "loading" } }))).toContain("Loading Liz");
    expect(html(createElement(LizCallsSection, { state: { status: "error" } }))).toContain("Could not load Liz");
  });
});

describe("weekly coaching card", () => {
  it("renders the latest row: what went well, what to improve, summary", () => {
    const out = html(createElement(CoachingCard, { state: ready }));
    expect(out).toContain("What went well");
    expect(out).toContain("What to improve");
    expect(out).toContain("Clear intro and reason for call on estimate follow-ups");
    expect(out).toContain("Ask for the appointment before ending connected calls");
    expect(out).toContain("20 calls reviewed");
    expect(out).toContain("Dec 7–Dec 13");
    expect(out).not.toMatch(/@|555/);
  });
  it("shows a clean empty state when no coaching row exists yet", () => {
    const out = html(createElement(CoachingCard, { state: readyEmpty }));
    expect(out).toContain("No coaching notes yet");
    expect(out).not.toContain("What went well");
  });
});

describe("page", () => {
  it("order: KPIs, trend, Liz's calls, coaching, lead intake; removed sections stay gone", () => {
    const out = view(ready);
    const at = (s: string) => out.indexOf(s);
    expect(at("Weekly performance")).toBeGreaterThan(-1);
    expect(at("Weekly performance")).toBeLessThan(at("Weekly trend"));
    expect(at("Weekly trend")).toBeLessThan(at("Customer-facing calls this week vs last week"));
    expect(at("Customer-facing calls this week vs last week")).toBeLessThan(at("weekly coaching card"));
    expect(at("weekly coaching card")).toBeLessThan(at("Weekly CRM creations, day by day"));
    expect(at("Weekly CRM creations, day by day")).toBeLessThan(at("Lead sources"));
    expect(out).not.toMatch(/Year to date|YTD|Channel coverage|scaffold|Awaiting verified data/i);
    expect(out).not.toMatch(/Reporting schedule and readiness|Monday 7am Central refresh|Live read-only data|Meeting preparation|Before this becomes a scorecard|Agree on the rules/);
    expect(out).not.toMatch(/Observed CRM records|Historical evidence|Not official inbound KPIs|Proxy:|no verified weekly series|Why it can.t be official/);
  });
  it("the default export renders the loading state while data loads", () => {
    const out = html(createElement(InboundSalesPage));
    expect(out).toContain("Weekly performance");
    expect(out).toContain("Loading weekly data");
    expect(out).toContain("Loading Liz");
  });
});
