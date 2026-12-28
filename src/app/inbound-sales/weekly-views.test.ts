import { Providers } from "@/components/providers";
import { readFileSync } from "node:fs";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { buildCsrWeekly } from "@/lib/inbound-sales-csr";
import { callRows, coachingRow, kpiRows } from "@/lib/inbound-sales-csr.fixture";
import { buildSpeedToAppt } from "@/lib/inbound-sales-speed-to-appt";
import { speedToApptRows } from "@/lib/inbound-sales-speed-to-appt.fixture";
import { buildDayByDay, buildSourceDistribution, type InboundWeeklyResponse } from "@/lib/inbound-sales-weekly";
import { CoachingCard, KpiTileBody, LizCallsSection, niceStep, TrendWorkspace } from "./csr-views";
import { InboundSalesView } from "./inbound-sales-view";
import { LIZ_OUTBOUND_DAILY_COPY, NestedDayBarCard } from "./nested-day-bars";
import { RefreshButton, SourceMix, WeeklyCrmChart, type WeeklyState } from "./weekly-views";
import InboundSalesPage from "./page";
import { INBOUND_SALES_POLL_PATHS } from "./inbound-sales-view";
import { lineSegments, SpeedToApptTileBody, SpeedToApptTrend } from "./speed-to-appt-views";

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
  speedToAppt: buildSpeedToAppt(speedToApptRows),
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

describe("Liz's inbound page", () => {
  const out = view(ready);
  it("keeps her bookings and speed to lead and drops the company-wide tiles", () => {
    expect(out).toContain("Liz’s Weekly Review");
    expect(out).toContain("Booked");
    expect(out).toContain("Speed to lead");
    expect(out).toContain("59 min");
    expect(out).toContain("13.3 min");
    for (const gone of ["Total inbound leads", "Appointment held rate", "Protected Close Rate (Sold ÷ Held)", "Close ratio", "Avg signed sale ticket", "Canceled sold job rate", "Speed to appointment", "Weekly CRM creations, day by day", "Lead sources", "Target 40%"]) expect(out).not.toContain(gone);
  });
  it("Booked shows BOTH the count and the rate, with the inspections vs sales appointments split", () => {
    expect(out).toContain("55.6%"); // Liz booked rate last week
    expect(out).toContain("26.7%"); // this week so far
    expect(out).toContain("Liz booked 9 inspections · 0 sales appointments");
    expect(out).toContain("Liz booked 6 inspections · 0 sales appointments");
    expect(out).toContain("Liz Zick only");
    expect(out).not.toContain("All staff");
  });
  it("the shared booked tile still shows the all-staff comparison unless the Liz page overrides it", () => {
    const shared = html(createElement(KpiTileBody, { id: "booked", state: ready }));
    expect(shared).toContain("All staff: 11 bookings");
    expect(shared).not.toContain("Liz Zick only");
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
  it("order: her KPIs, trend, calls, then coaching; company-wide intake stays off the page", () => {
    const out = view(ready);
    const at = (s: string) => out.indexOf(s);
    expect(at("Liz this week")).toBeGreaterThan(-1);
    expect(at("Liz this week")).toBeLessThan(at("Weekly trend"));
    expect(at("Weekly trend")).toBeLessThan(at("Customer-facing calls this week vs last week"));
    expect(at("Customer-facing calls this week vs last week")).toBeLessThan(at("weekly coaching card"));
    expect(out).not.toContain("Weekly CRM creations, day by day");
    expect(out).not.toContain("Lead sources");
    expect(out).not.toMatch(/Year to date|YTD|Channel coverage|scaffold|Awaiting verified data/i);
    expect(out).not.toMatch(/Reporting schedule and readiness|Monday 7am Central refresh|Live read-only data|Meeting preparation|Before this becomes a scorecard|Agree on the rules/);
    expect(out).not.toMatch(/Observed CRM records|Historical evidence|Not official inbound KPIs|Proxy:|no verified weekly series|Why it can.t be official/);
  });
  it("the default export renders the loading state while data loads", () => {
    const out = html(createElement(Providers, { children: createElement(InboundSalesPage) }));
    expect(out).toContain("Liz this week");
    expect(out).toContain("Loading weekly data");
    expect(out).toContain("Loading Liz");
  });
  it("refreshes weekly, Liz daily and team lead review without monthly", () => {
    expect(Object.values(INBOUND_SALES_POLL_PATHS)).toEqual(["/api/inbound-sales/weekly", "/api/inbound-sales/liz-daily", "/api/inbound-sales/lead-review"]);
    const source = readFileSync(new URL("./page.tsx", import.meta.url), "utf8");
    expect(source).not.toMatch(/inbound-sales\/monthly/);
  });
});

describe("speed to appointment", () => {
  it("tile headline: last week team median 24 min, 43.8% within 24h of 16 leads, Liz 5 of 16, week-to-date from aged leads", () => {
    const out = html(createElement(SpeedToApptTileBody, { state: ready }));
    expect(out).toContain("24 min");
    expect(out).toContain("43.8%");
    expect(out).toContain("N=16 leads, 8 booked");
    expect(out).toContain("1h 37.5% / 48h 43.8% · avg 8.5 h");
    expect(out).toContain("Liz: median 24 min, 5 of 16 leads booked by Liz");
    expect(out).toContain("Lead to appointment date: median 2.6 days (N=8)");
    expect(out).toContain("n/a, no leads 24h old yet");
    expect(out).toContain("N=0 leads 24h old");
    expect(out).toContain("small sample");
  });
  it("trend: 8 weeks with N under each, current week labeled so far, and a 1h/24h/48h toggle", () => {
    const out = html(createElement(SpeedToApptTrend, { data: buildSpeedToAppt(speedToApptRows) }));
    expect(out).toContain("Oct 26");
    expect(out).toContain("Dec 14 · so far");
    expect(out).toContain("N=16 · 8 booked");
    for (const k of ["1h", "24h", "48h"]) expect(out).toContain(">" + k + "</button>");
    expect(out).toContain("No bookings = gap, not 0");
  });
  it("breaks the line at weeks with no bookings instead of drawing them at 0", () => {
    expect(lineSegments([{ x: 1, y: 1 }, null, { x: 3, y: 3 }, { x: 4, y: 4 }])).toEqual([[{ x: 1, y: 1 }], [{ x: 3, y: 3 }, { x: 4, y: 4 }]]);
  });
  it("page keeps the speed tile and leaves speed to appointment off, with no phone numbers or emails", () => {
    const out = view(ready);
    expect(out).not.toContain("Speed to appointment");
    expect(out).toContain("Liz’s Weekly Review");
    expect(out).not.toContain("eight KPIs");
    expect(out).not.toMatch(/\d{3}[-. )]+\d{3}[-. ]\d{4}/);
  });
  it("shows when the payload was fetched, in Central time, and marks a stale copy", () => {
    expect(view(ready)).toContain("Updated 2:00 PM CT");
    expect(view(ready)).not.toContain("(cached)");
    const stale = make([coachingRow]);
    stale.fetched_at = "2026-12-14T16:23:00.000Z";
    stale.stale = true;
    expect(view({ status: "ready", data: stale })).toContain("Updated 10:23 AM CT (cached)");
  });
  it("draws Liz outbound calls for Mon 12/14 and Tue 12/15 and spins the refresh button", () => {
    const chart = html(createElement(NestedDayBarCard, {
      copy: LIZ_OUTBOUND_DAILY_COPY,
      today: "2026-12-16",
      rows: [
        { day: "2026-12-14", outer: 20, inner: 2 },
        { day: "2026-12-15", outer: 32, inner: 13 },
      ],
    }));
    expect(chart).toContain("Liz outbound calls, daily");
    expect(chart).toContain("20 / 2");
    expect(chart).toContain("32 / 13");
    expect(chart).toContain("28.8%");
    expect(chart).toContain("stroke-dasharray=\"4 3\"");
    const page = html(createElement(InboundSalesView, {
      state: ready,
      refreshing: true,
      refreshError: "Couldn't refresh. Showing the last saved copy.",
      onRefresh: () => undefined,
      outboundDaily: {
        today: "2026-12-16",
        stale: true,
        series: [
          { day: "2026-12-14", outbound: 20, outbound_conversations: 2 },
          { day: "2026-12-15", outbound: 32, outbound_conversations: 13 },
        ],
      },
    }));
    expect(page).toContain("Liz outbound calls, daily (cached)");
    expect(page).toContain("20 / 2");
    expect(page).toContain("Showing the last saved copy.");
    const button = html(createElement(RefreshButton, { refreshing: true, onClick: () => undefined }));
    expect(button).toContain("disabled");
    expect(button).toContain("animate-spin");
  });
});
