import { Providers } from "@/components/providers";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { buildMonthlyResponse, type InboundMonthlyResponse } from "@/lib/inbound-sales-monthly";
import { CountKpi, LizMonthlyCalls, MonthlySourceMix, PaceChart, RateKpi, TargetStatus, type MonthlyState } from "./monthly-views";
import MonthlyPacePage from "./page";

const today = "2026-12-11";
const cohorts: { day: string; leads: number; booked: number; sold: number }[] = [];
for (let d = 1; d <= 11; d++) cohorts.push({ day: `2026-12-${String(d).padStart(2, "0")}`, leads: 3, booked: 1, sold: 0 });
cohorts.push({ day: "2026-11-05", leads: 80, booked: 24, sold: 0 }, { day: "2026-10-05", leads: 95, booked: 39, sold: 0 }, { day: "2026-09-05", leads: 86, booked: 40, sold: 0 });
const data: InboundMonthlyResponse = buildMonthlyResponse({
  today,
  cohorts,
  calls: [{ day: "2026-11-30", outbound: 30, outbound_conversations: 8, inbound_answered: 5 }, { day: "2026-12-08", outbound: 40, outbound_conversations: 18, inbound_answered: 20 }],
  sources: [{ month_start: "2026-12-01", label: "Website", n: 9 }, { month_start: "2026-12-01", label: "Google Search", n: 0 }, { month_start: "2026-11-01", label: "Direct Mail", n: 6 }],
  generatedAt: "2026-12-11T20:00:00Z",
});
const ready: MonthlyState = { status: "ready", data };
const html = (el: ReturnType<typeof createElement>) => renderToStaticMarkup(el);

describe("monthly pace views render", () => {
  it("states that no goals are set and which months it paces against", () => {
    const out = html(createElement(TargetStatus, { state: ready }));
    expect(out).toContain("No monthly goals set yet");
    expect(out).toContain("trailing 3 complete months (Sep–Nov)");
    expect(out).toContain("40% close ratio target is reference only");
  });
  it("leads card shows MTD, projected, last month, trailing average and pace", () => {
    const out = html(createElement(CountKpi, { metricId: "leads", state: ready }));
    expect(out).toContain("month to date · day 11 of 31");
    expect(out).toContain("Projected");
    expect(out).toContain("Last month");
    expect(out).toContain("3-mo avg");
    expect(out).toContain("trailing 3-month avg");
  });
  it("strict booked rate card is built from counts", () => {
    const out = html(createElement(RateKpi, { state: ready }));
    expect(out).toContain("33.3%");
    expect(out).toContain("11 of 33");
    expect(out).toContain("Strict");
  });
  it("Liz table lists the four customer-facing metrics, last month partial, no fake average", () => {
    const out = html(createElement(LizMonthlyCalls, { state: ready }));
    for (const label of ["Total calls", "Outbound calls", "Outbound calls with a conversation", "Inbound calls answered"]) expect(out).toContain(label);
    expect(out).toContain("partial · from Nov 30");
    expect(out).toContain("no full prior month yet");
    expect(out).toContain("homeowners, realtors and insurance agents");
  });
  it("pace chart renders both modes with day-of-month readout", () => {
    const cum = html(createElement(PaceChart, { state: ready, metricId: "leads", mode: "cumulative" }));
    expect(cum).toContain("Projected month-end pace");
    expect(cum).toContain("Day 11 · today");
    expect(cum).toContain("This month (December 2026)");
    expect(cum).toContain("Last month (November 2026)");
    const daily = html(createElement(PaceChart, { state: ready, metricId: "lizTotalCalls", mode: "daily" }));
    expect(daily).toContain("Liz · total calls");
    expect(daily).not.toContain("Projected month-end pace");
  });
  it("source mix shows only the selected month's non-zero sources", () => {
    const thisMonth = html(createElement(MonthlySourceMix, { state: ready, which: "thisMonth" }));
    expect(thisMonth).toContain("Website");
    expect(thisMonth).not.toContain("Google Search");
    expect(thisMonth).not.toContain("Direct Mail");
    expect(html(createElement(MonthlySourceMix, { state: ready, which: "lastMonth" }))).toContain("Direct Mail");
  });
  it("loading and error states render without data", () => {
    expect(html(createElement(PaceChart, { state: { status: "loading" }, metricId: "leads", mode: "cumulative" }))).toContain("Loading");
    expect(html(createElement(LizMonthlyCalls, { state: { status: "error" } }))).toContain("Could not load");
  });
  it("page has the seven KPIs, the toggles, and none of the removed sections", () => {
    const out = html(createElement(Providers, { children: createElement(MonthlyPacePage) }));
    expect(out).toContain("Monthly Pace");
    for (const k of ["Total inbound leads", "Booked rate (strict)", "Appointment held rate", "Protected Close Rate (Sold ÷ Held)", "Avg signed sale ticket", "Canceled sold job rate", "Speed to lead"]) expect(out).toContain(k);
    expect(out).toContain("This month");
    expect(out).toContain("Last month");
    for (const gone of ["Reporting schedule", "Before this becomes a scorecard", "Channel coverage", "Year-to-date"]) expect(out).not.toContain(gone);
  });
});
