import { describe, expect, it } from "vitest";
import {
  buildCloseRateSummary,
  buildRepsFromCoreAndSigned,
  buildSalesPayload,
  type CloseRateRow,
  type RepCoreSegmentRow,
  type RepSignedRow,
} from "./sales-payload";
import type { CloseRateWindow } from "./sales-period";

const window: CloseRateWindow = {
  startDate: "2026-12-01",
  endDateExclusive: "2026-12-31",
  label: "This Month",
  rangeLabel: "Dec 1 – Dec 30, 2026",
  periodKey: "month",
};

const coreRows: RepCoreSegmentRow[] = [
  {
    rep_id: "r1",
    rep_name: "Alex",
    segment: "retail",
    total_jobs: "10",
    sold_jobs: "4",
    lost_jobs: "2",
    fallback_jobs: "1",
    cycle_days_sum: "40",
    cycle_sample_n: "4",
  },
  {
    rep_id: "r1",
    rep_name: "Alex",
    segment: "insurance",
    total_jobs: "5",
    sold_jobs: "1",
    lost_jobs: "1",
    fallback_jobs: "0",
    cycle_days_sum: "20",
    cycle_sample_n: "2",
  },
];

const signedRows: RepSignedRow[] = [
  {
    rep_id: "r1",
    rep_name: "Alex",
    signed_count: "3",
    signed_total: "15000",
  },
];

describe("buildRepsFromCoreAndSigned", () => {
  it("aggregates segment rows into one rep and keeps segment close rates", () => {
    const { reps, summaryExtras } = buildRepsFromCoreAndSigned(
      coreRows,
      signedRows,
    );
    expect(reps).toHaveLength(1);
    expect(reps[0].totalJobs).toBe(15);
    expect(reps[0].wonJobs).toBe(5);
    expect(reps[0].avgCycleDays).toBe(10); // (40+20)/(4+2)
    expect(reps[0].segmentCloseRates.retail).toBe(40);
    expect(reps[0].segmentCloseRates.insurance).toBe(20);
    expect(reps[0].estimatesSignedTotal).toBe(15000);
    expect(summaryExtras.activeReps).toBe(1);
  });

  it("does not invent Jose Franco rows when core is empty but signed exists", () => {
    const { reps } = buildRepsFromCoreAndSigned(null, signedRows);
    expect(reps).toHaveLength(1);
    expect(reps[0].repName).toBe("Alex");
    expect(reps[0].totalJobs).toBe(0);
  });
});

describe("buildCloseRateSummary", () => {
  it("returns null rates when denominators are zero", () => {
    const row: CloseRateRow = {
      clean_leads: "0",
      same_period_net_sold: "0",
      held_n: "0",
      held_sold_n: "0",
    };
    const summary = buildCloseRateSummary(row, window);
    expect(summary.trueGrossCloseRate).toBeNull();
    expect(summary.protectedCloseRate).toBeNull();
  });

  it("computes period-window rates from counts", () => {
    const summary = buildCloseRateSummary(
      {
        clean_leads: "54",
        same_period_net_sold: "11",
        held_n: "20",
        held_sold_n: "8",
      },
      window,
    );
    expect(summary.trueGrossCloseRate).toBe(20.4);
    expect(summary.protectedCloseRate).toBe(40);
    expect(summary.monthlyCloseSample.sameMonthNetSold).toBe(11);
  });
});

describe("buildSalesPayload section isolation", () => {
  it("keeps close-rate tiles null when that section failed — never coerces to 0", () => {
    const payload = buildSalesPayload({
      period: "month",
      range: {
        label: "This Month",
        start: new Date("2026-12-01T06:00:00.000Z"),
        end: new Date("2026-12-30T21:00:00.000Z"),
      },
      filters: { segment: null, rep: null, trade: "all" },
      window,
      coreSegmentRows: coreRows,
      signedRows,
      closeRateRow: null,
      sectionErrors: { closeRates: "Query timed out" },
      generatedAt: "2026-12-30T21:00:00.000Z",
    });

    expect(payload.summary.monthlyCloseRate).toBeNull();
    expect(payload.summary.protectedCloseRate).toBeNull();
    expect(payload.summary.avgCloseRate).toBeNull();
    expect(payload.sectionErrors?.closeRates).toBe("Query timed out");
    expect(payload.reps).toHaveLength(1);
    expect(payload.summary.totalEstimatesSignedCount).toBe(3);
    // No hardcoded follow-up / time-between placeholders
    expect(
      (payload.reps[0] as { followUpMetrics?: unknown }).followUpMetrics,
    ).toBeUndefined();
  });

  it("keeps signed totals null when signed section failed", () => {
    const payload = buildSalesPayload({
      period: "week",
      range: {
        label: "This Week",
        start: new Date("2026-12-28T06:00:00.000Z"),
        end: new Date("2026-12-30T21:00:00.000Z"),
      },
      filters: { segment: null, rep: null, trade: "all" },
      window: { ...window, label: "This Week", periodKey: "week" },
      coreSegmentRows: coreRows,
      signedRows: null,
      closeRateRow: {
        clean_leads: "10",
        same_period_net_sold: "2",
        held_n: "5",
        held_sold_n: "1",
      },
      sectionErrors: { signed: "timeout" },
      generatedAt: "2026-12-30T21:00:00.000Z",
    });

    expect(payload.summary.totalEstimatesSignedTotal).toBeNull();
    expect(payload.summary.trueGrossCloseRate).toBe(20);
    expect(payload.summary.closeRateWindow?.label).toBe("This Week");
  });

  it("excludes Warranty from VALID segment chart keys by never emitting warranty rows", () => {
    const withWarrantyAttempt: RepCoreSegmentRow[] = [
      ...coreRows,
      {
        rep_id: "r1",
        rep_name: "Alex",
        segment: "retail",
        total_jobs: "1",
        sold_jobs: "0",
        lost_jobs: "0",
        fallback_jobs: "0",
        cycle_days_sum: "0",
        cycle_sample_n: "0",
      },
    ];
    const { reps } = buildRepsFromCoreAndSigned(withWarrantyAttempt, signedRows);
    expect(Object.keys(reps[0].segmentCloseRates)).not.toContain("warranty");
  });
});
