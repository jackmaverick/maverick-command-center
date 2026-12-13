import { describe, expect, it } from "vitest";
import {
  buildAverages, buildCalls, buildCsrWeekly, completeWeeks, CSR_CALLS_SQL, CSR_CLEAN_DAILY_SQL, CSR_CLEAN_SOURCES_SQL, CSR_COACHING_SQL, CSR_KPIS_SQL,
  CSR_SPEED_POOLED_SQL, METRIC_SERIES, parseCoachingRow, parseKpiRows, scrubText, SERIES,
} from "./inbound-sales-csr";
import { callRows, coachingRow, kpiRows } from "./inbound-sales-csr.fixture";

const csr = buildCsrWeekly({ kpiRows, callRows, coachingRows: [coachingRow], pooledSpeedMedianMin: 13.3 });

describe("v_csr_weekly_kpis parsing", () => {
  it("returns 17 weeks oldest first, flags the in-progress week, and reads numeric strings", () => {
    expect(csr.weeks).toHaveLength(17);
    expect(csr.weeks[0].weekStart).toBe("2026-08-17");
    expect(csr.thisWeek?.weekStart).toBe("2026-12-07");
    expect(csr.thisWeek?.isCurrent).toBe(true);
    expect(csr.lastWeek?.weekStart).toBe("2026-11-30");
    expect(csr.lastWeek?.isCurrent).toBe(false);
    expect(typeof csr.lastWeek?.avgSignedSaleTicket).toBe("number");
  });
  it("last week matches the verified contract numbers for all seven KPIs", () => {
    const w = csr.lastWeek!;
    expect(w.inboundLeads).toBe(18);
    expect([w.bookingsTotal, w.bookingsInspections, w.bookingsSalesAppts]).toEqual([9, 9, 0]);
    expect(w.bookingsAllCreators).toBe(11);
    expect(w.csrBookedRatePct).toBe(55.6);
    expect(w.bookedRatePct).toBe(66.7);
    expect([w.apptsHeld, w.apptsDue, w.apptHeldRatePct]).toEqual([11, 14, 78.6]);
    expect([w.heldCohortSold, w.heldJobsFirstTime, w.closeRatioPct]).toEqual([2, 9, 22.2]);
    expect([w.avgSignedSaleTicket, w.soldJobsWithAmount]).toEqual([9847, 6]);
    expect([w.canceledSoldJobs, w.soldJobs, w.canceledSoldRatePct]).toEqual([0, 6, 0]);
    expect([w.speedMedianMin, w.speedCovered, w.speedResponded, w.speedCoveragePct]).toEqual([59, 12, 11, 66.7]);
  });
  it("this week matches the contract's partial-week numbers", () => {
    const w = csr.thisWeek!;
    expect([w.inboundLeads, w.bookingsTotal, w.csrBookedRatePct, w.apptHeldRatePct, w.closeRatioPct, w.avgSignedSaleTicket]).toEqual([15, 6, 26.7, 75, 33.3, 4870]);
  });
  it("keeps null for an empty denominator instead of inventing 0", () => {
    const [w] = parseKpiRows([{ week_start: "2026-12-14", week_end: "2026-12-20", is_current_week: true, inbound_leads: 0, appt_held_rate_pct: null, avg_signed_sale_ticket: null, speed_to_lead_median_min: null }]);
    expect(w.apptHeldRatePct).toBeNull();
    expect(w.avgSignedSaleTicket).toBeNull();
    expect(w.speedMedianMin).toBeNull();
    expect(w.inboundLeads).toBe(0);
  });
});

describe("weekly averages (13 complete weeks, rates pooled from counts)", () => {
  const a = csr.avg;
  it("uses the 13 complete weeks before the current one", () => {
    expect(completeWeeks(csr.weeks)).toHaveLength(13);
    expect(a.weeksInAverage).toBe(13);
    expect(a.averageStart).toBe("2026-09-07");
    expect(a.averageEnd).toBe("2026-12-06");
  });
  it("leads are a mean; held, close and canceled rates are pooled counts", () => {
    expect(a.leads).toBeCloseTo((12 * 20 + 18) / 13, 6);
    expect(a.apptHeldRatePct).toBeCloseTo(((12 * 8 + 11) / (12 * 10 + 14)) * 100, 6);
    expect(a.closeRatioPct).toBeCloseTo(((12 * 2 + 2) / (12 * 6 + 9)) * 100, 6);
    expect(a.canceledSoldRatePct).toBe(0);
    expect(a.speedCoveragePct).toBeCloseTo(((12 * 10 + 12) / (12 * 20 + 18)) * 100, 6);
  });
  it("weights the signed ticket by sample size and takes the pooled speed median from its own query", () => {
    expect(a.avgSignedSaleTicket).toBeCloseTo((12 * 5 * 10000 + 6 * 9847) / (12 * 5 + 6), 6);
    expect(a.speedMedianMin).toBe(13.3);
  });
  it("Liz's bookings and booked rate average only the weeks since she started (Nov 30)", () => {
    expect(a.lizWeeksInAverage).toBe(1);
    expect(a.lizAverageStart).toBe("2026-11-30");
    expect(a.bookingsTotal).toBe(9);
    expect(a.bookingsInspections).toBe(9);
    expect(a.bookingsSalesAppts).toBe(0);
    expect(a.csrBookedRatePct).toBeCloseTo((10 / 18) * 100, 6);
  });
  it("has no averages, not zeros, with no complete weeks", () => {
    const e = buildAverages([], null);
    expect(e.leads).toBeNull();
    expect(e.apptHeldRatePct).toBeNull();
    expect(e.bookingsTotal).toBeNull();
    expect(e.speedMedianMin).toBeNull();
  });
});

describe("v_csr_calls_weekly", () => {
  const c = csr.calls;
  it("this week vs last week with the contract's five measures", () => {
    expect(c.thisWeek).toMatchObject({ totalCalls: 72, outboundMade: 45, outboundConnected: 24, outboundConversations: 21, inboundAnswered: 27 });
    expect(c.lastWeek).toMatchObject({ totalCalls: 128, outboundMade: 103, outboundConnected: 29, outboundConversations: 27, inboundAnswered: 25, excluded: 46 });
  });
  it("averages complete weeks since Liz started and ignores her stray Nov 16 call", () => {
    expect(c.weeksInAverage).toBe(1); // Nov 23 and the stray Nov 16 call are before her start week
    expect(c.averageStart).toBe("2026-11-30");
    expect(c.avg?.totalCalls).toBe(128);
  });
  it("has no average before Liz's first complete week", () => {
    expect(buildCalls([]).avg).toBeNull();
    expect(buildCalls([{ weekStart: "2026-11-30", isCurrent: true, totalCalls: 5, outboundMade: 5, outboundConnected: 1, outboundConversations: 1, inboundAnswered: 0, uniqueCustomers: 3, excluded: 0 }]).avg).toBeNull();
  });
});

describe("weekly coaching card data", () => {
  it("parses the latest row and keeps both lists", () => {
    expect(csr.coaching).toMatchObject({ weekStart: "2026-12-07", csrName: "Liz Zick", callsReviewed: 20 });
    expect(csr.coaching?.wentWell).toHaveLength(2);
    expect(csr.coaching?.toImprove).toHaveLength(2);
    expect(csr.coaching?.summary).toContain("strong week");
  });
  it("returns null (empty state) when the table has no row", () => {
    expect(parseCoachingRow([])).toBeNull();
    expect(buildCsrWeekly({ kpiRows, callRows, coachingRows: [], pooledSpeedMedianMin: null }).coaching).toBeNull();
  });
  it("accepts JSON strings and drops blank items", () => {
    const row = parseCoachingRow([{ week_start: "2026-12-07", went_well: '["a", " ", "b"]', to_improve: null, summary: "  " }])!;
    expect(row.wentWell).toEqual(["a", "b"]);
    expect(row.toImprove).toEqual([]);
    expect(row.summary).toBeNull();
    expect(row.csrName).toBe("Liz");
  });
  it("never lets a phone number or email through", () => {
    expect(scrubText("Call (913) 555-0100 or +1 913.555.0100 or dana@example.com")).not.toMatch(/555|@/);
    const all = JSON.stringify(csr.coaching);
    expect(all).not.toMatch(/\d{3}[-. )]+\d{3}[-. ]\d{4}/);
    expect(all).not.toContain("@");
    expect(csr.coaching?.toImprove[1]).toContain("[phone removed]");
  });
});

describe("trend series cover every KPI", () => {
  it("each tile maps to series that exist, and series read the right columns", () => {
    for (const keys of Object.values(METRIC_SERIES)) for (const k of keys) expect(SERIES[k]).toBeDefined();
    expect(Object.keys(METRIC_SERIES)).toEqual(["leads", "booked", "held", "close", "ticket", "canceled", "speed"]);
    const w = csr.lastWeek!;
    expect(SERIES.leads.get(w)).toBe(18);
    expect(SERIES.bookings.get(w)).toBe(9);
    expect(SERIES.bookings.parts!(w).map((p) => p.value)).toEqual([9, 0]);
    expect(SERIES.bookedRate.get(w)).toBe(55.6);
    expect(SERIES.heldRate.get(w)).toBe(78.6);
    expect(SERIES.close.get(w)).toBe(22.2);
    expect(SERIES.ticket.get(w)).toBe(9847);
    expect(SERIES.canceled.get(w)).toBe(0);
    expect(SERIES.speed.get(w)).toBe(59);
    expect(SERIES.speed.avg(csr.avg)).toBe(13.3);
  });
});

describe("SQL is read-only and aggregate-only", () => {
  const all = [CSR_KPIS_SQL, CSR_CALLS_SQL, CSR_COACHING_SQL, CSR_SPEED_POOLED_SQL, CSR_CLEAN_DAILY_SQL, CSR_CLEAN_SOURCES_SQL];
  it("every statement is a single SELECT from the metrics schema", () => {
    for (const sql of all) {
      expect(sql.trim()).toMatch(/^SELECT/i);
      expect(sql).toMatch(/FROM metrics\./);
      expect(sql).not.toMatch(/\b(INSERT|UPDATE|DELETE|DROP|ALTER|CREATE|TRUNCATE|GRANT)\b/i);
      expect(sql).not.toContain(";");
    }
  });
  it("reads the canonical views from the contract and never selects phone, email or counterparty columns", () => {
    expect(CSR_KPIS_SQL).toContain("metrics.v_csr_weekly_kpis");
    expect(CSR_CALLS_SQL).toContain("metrics.v_csr_calls_weekly");
    expect(CSR_COACHING_SQL).toContain("metrics.csr_weekly_coaching");
    expect(CSR_CLEAN_DAILY_SQL).toContain("metrics.v_csr_clean_leads");
    for (const sql of all) expect(sql).not.toMatch(/phone|email|counterparty|job_name|job_number/i);
  });
});
