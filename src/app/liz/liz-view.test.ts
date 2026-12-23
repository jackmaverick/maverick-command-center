import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { buildSpeedToAppt } from "@/lib/inbound-sales-speed-to-appt";
import { speedToApptRows } from "@/lib/inbound-sales-speed-to-appt.fixture";
import type { InboundMonthlyResponse } from "@/lib/inbound-sales-monthly";
import type { InboundWeeklyResponse } from "@/lib/inbound-sales-weekly";
import weeklySample from "@/lib/fixtures/inbound-weekly-sample.json";
import monthlySample from "@/lib/fixtures/inbound-monthly-sample.json";
import type { MonthlyState } from "@/app/monthly-pace/monthly-views";
import type { WeeklyState } from "@/app/inbound-sales/weekly-views";
import { LIZ_BY_DAY_FIXTURE } from "@/lib/liz-daily";
import { LizScorecardView } from "./liz-view";

function weekly(): InboundWeeklyResponse {
  return { ...(weeklySample as unknown as InboundWeeklyResponse), speedToAppt: buildSpeedToAppt(speedToApptRows) };
}
const monthly = monthlySample as unknown as InboundMonthlyResponse;
const readyWeekly: WeeklyState = { status: "ready", data: weekly() };
const readyMonthly: MonthlyState = { status: "ready", data: monthly };
const html = (weeklyState: WeeklyState, monthlyState: MonthlyState = readyMonthly, lizByDay?: { rows: typeof LIZ_BY_DAY_FIXTURE | null; stale?: boolean }) =>
  renderToStaticMarkup(createElement(LizScorecardView, { weekly: weeklyState, monthly: monthlyState, lizByDay }));

describe("Liz's scorecard page", () => {
  const out = html(readyWeekly);

  it("renders the hero, her week count, bookings split, and booked rate", () => {
    expect(out).toContain("Liz&#x27;s Sales Scorecard");
    expect(out).toContain("This week so far");
    expect(out).toContain("Last week");
    expect(out).toContain("Her average");
    expect(out).toContain("2 complete weeks since Nov 30");
    expect(out).toContain("1 inspection");
    expect(out).toContain("6 inspections");
    expect(out).toContain("0 sales appointments");
    expect(out).toContain("31.3%");
    expect(out).toContain("44.1%");
    expect(out).toContain("5 of 16");
    expect(out).toContain("15 of 34");
  });

  it("hides Liz by day until rows are passed, then shows Monday and Tuesday", () => {
    expect(out).not.toContain("Liz by day");
    const table = html(readyWeekly, readyMonthly, { rows: LIZ_BY_DAY_FIXTURE });
    expect(table).toContain("Liz by day, Mon–today");
    expect(table).toContain("Mon Dec 14");
    expect(table).toContain(">28</td><td class=\"py-2 pr-3 text-right\">20</td><td class=\"py-2 pr-3 text-right\">2</td><td class=\"py-2 pr-3 text-right\">8</td><td class=\"py-2 text-right\">23");
    expect(table).toContain("Tue Dec 15");
    expect(table).toContain(">39</td><td class=\"py-2 pr-3 text-right\">32</td><td class=\"py-2 pr-3 text-right\">13</td><td class=\"py-2 pr-3 text-right\">7</td><td class=\"py-2 text-right\">35");
    const hidden = html(readyWeekly, readyMonthly, { rows: null });
    expect(hidden).not.toContain("Liz by day");
    const cached = html(readyWeekly, readyMonthly, { rows: [], stale: true });
    expect(cached).toContain("Liz by day, Mon–today (cached)");
    expect(cached).toContain("No calls recorded Monday through today.");
  });

  it("shows the weekly and monthly fetch times", () => {
    expect(out).toContain("Updated 9:56 PM CT");
    expect(out).toContain("Updated 9:57 PM CT");
    expect(out).not.toContain("(cached)");
    const staleWeekly = weekly();
    staleWeekly.fetched_at = "2026-12-14T16:23:00.000Z";
    staleWeekly.stale = true;
    expect(html({ status: "ready", data: staleWeekly })).toContain("Updated 10:23 AM CT (cached)");
  });

  it("renders her calls, the connected proxy, and the calls left out", () => {
    for (const label of ["Outbound made", "Connected", "With a conversation", "Inbound answered", "Total"]) expect(out).toContain(label);
    expect(out).toContain("not voicemail-like");
    expect(out).toContain("transcript proxy");
    expect(out).toContain("5 this week, 49 last week");
  });

  it("renders team outcomes against the 40% close target, with counts", () => {
    expect(out).toContain("Held rate");
    expect(out).toContain("6 of 8");
    expect(out).toContain("Protected Close Rate (Sold ÷ Held)");
    expect(out).toContain("Target 40%");
    expect(out).toContain("33.3%");
    expect(out).toContain("6.7 pts under the 40% target");
    expect(out).toContain("2 of 6");
    expect(out).toContain("$4,870");
    expect(out).toContain("$5,756");
    expect(out).toContain("Canceled-sold rate");
    expect(out).toContain("0 of 6");
    expect(out).toContain("Team");
  });

  it("renders speed to lead coverage and speed to appointment with gaps", () => {
    expect(out).toContain("Speed to lead");
    expect(out).toContain("Partial coverage");
    expect(out).toContain("12 of 16");
    expect(out).toContain("20.3 min");
    expect(out).toContain("pooled median");
    expect(out).toContain("Speed to appointment");
    expect(out).toContain("24 min");
    expect(out).toContain("25.0%");
    expect(out).toContain("N=16");
    expect(out).toContain("no leads 24h old yet");
    expect(out).toContain(">gap<");
    expect(out).toContain("before Nov 30");
  });

  it("renders monthly pace and the coaching note", () => {
    expect(out).toContain("Monthly pace");
    expect(out).toContain(">211<");
    expect(out).toContain("467.2");
    expect(out).toContain("No monthly goal is set.");
    expect(out).toContain("partial month");
    expect(out).toContain("Proxy");
    expect(out).toContain("16 of 32");
    expect(out).toContain("Did well");
    expect(out).toContain("Could improve");
    expect(out).toContain("Fast same-day follow-through");
  });

  it("does not render a phone number or email address", () => {
    expect(out).not.toMatch(/[\w.+-]+@[\w-]+\.[\w-]+/);
    expect(out).not.toMatch(/\b\d{3}[-.\s]\d{3}[-.\s]\d{4}\b/);
    expect(out).not.toContain("tel:");
  });

  it("shows an empty coaching state, and loading and error states", () => {
    const empty = weekly();
    empty.csr.coaching = null;
    const blank = html({ status: "ready", data: empty });
    expect(blank).toContain("No coaching note yet");
    expect(blank).not.toContain("Did well");
    expect(html({ status: "loading" })).toContain("Loading Liz&#x27;s scorecard");
    expect(html({ status: "error" })).toContain("Could not load Liz&#x27;s scorecard");
    expect(html(readyWeekly, { status: "loading" })).toContain("Loading monthly pace");
    expect(html(readyWeekly, { status: "error" })).toContain("Could not load monthly pace");
  });
});
