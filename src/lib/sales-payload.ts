import type { Segment } from "@/lib/constants";
import {
  computeProtectedCloseRate,
  computeTrueGrossCloseRate,
  type CloseRateWindow,
} from "@/lib/sales-period";
import type { PeriodKey } from "@/lib/dates";

export type RepCoreSegmentRow = {
  rep_id: string;
  rep_name: string;
  segment: Segment | string;
  total_jobs: string;
  sold_jobs: string;
  lost_jobs: string;
  fallback_jobs: string;
  cycle_days_sum: string | null;
  cycle_sample_n: string;
};

export type RepSignedRow = {
  rep_id: string;
  rep_name: string;
  signed_count: string;
  signed_total: string;
};

export type CloseRateRow = {
  clean_leads: string;
  same_period_net_sold: string;
  held_n: string;
  held_sold_n: string;
};

export type SalesSectionErrors = {
  reps?: string;
  signed?: string;
  closeRates?: string;
};

function round1(value: number): number {
  return Math.round(value * 10) / 10;
}

function round2(value: number): number {
  return Math.round(value * 100) / 100;
}

function parseIntSafe(value: string | null | undefined): number {
  return parseInt(value ?? "0", 10) || 0;
}

function parseFloatSafe(value: string | null | undefined): number {
  return parseFloat(value ?? "0") || 0;
}

/** Aggregate segment-level core rows into per-rep metrics + segment close rates. */
export function buildRepsFromCoreAndSigned(
  coreSegmentRows: RepCoreSegmentRow[] | null,
  signedRows: RepSignedRow[] | null,
): {
  reps: Array<{
    repId: string;
    repName: string;
    totalJobs: number;
    wonJobs: number;
    lostJobs: number;
    closeRate: number;
    segmentCloseRates: Record<string, number>;
    revenue: number;
    estimatesSignedCount: number;
    estimatesSignedTotal: number;
    avgCycleDays: number | null;
    cycleSampleN: number;
    fallbackAssignments: number;
  }>;
  summaryExtras: {
    totalJobs: number;
    totalWon: number;
    totalLost: number;
    totalEstimatesSignedCount: number;
    totalEstimatesSignedTotal: number;
    avgCycleTimeDays: number | null;
    cycleSampleN: number;
    activeReps: number;
    fallbackAssignments: number;
  };
} {
  const signedByRep = new Map(
    (signedRows ?? []).map((row) => [
      row.rep_id,
      {
        count: parseIntSafe(row.signed_count),
        total: parseFloatSafe(row.signed_total),
        name: row.rep_name,
      },
    ]),
  );

  type Agg = {
    repName: string;
    totalJobs: number;
    soldJobs: number;
    lostJobs: number;
    fallbackJobs: number;
    cycleDaysSum: number;
    cycleSampleN: number;
    segmentCloseRates: Record<string, number>;
  };

  const byRep = new Map<string, Agg>();

  for (const row of coreSegmentRows ?? []) {
    const existing = byRep.get(row.rep_id) ?? {
      repName: row.rep_name,
      totalJobs: 0,
      soldJobs: 0,
      lostJobs: 0,
      fallbackJobs: 0,
      cycleDaysSum: 0,
      cycleSampleN: 0,
      segmentCloseRates: {},
    };
    const total = parseIntSafe(row.total_jobs);
    const sold = parseIntSafe(row.sold_jobs);
    existing.totalJobs += total;
    existing.soldJobs += sold;
    existing.lostJobs += parseIntSafe(row.lost_jobs);
    existing.fallbackJobs += parseIntSafe(row.fallback_jobs);
    existing.cycleDaysSum += parseFloatSafe(row.cycle_days_sum);
    existing.cycleSampleN += parseIntSafe(row.cycle_sample_n);
    existing.segmentCloseRates[row.segment] =
      total > 0 ? round1((sold / total) * 100) : 0;
    if (row.rep_name) existing.repName = row.rep_name;
    byRep.set(row.rep_id, existing);
  }

  const repIds = new Set([
    ...byRep.keys(),
    ...(signedRows ?? []).map((r) => r.rep_id),
  ]);

  const reps = Array.from(repIds).map((repId) => {
    const row = byRep.get(repId);
    const signed = signedByRep.get(repId);
    const totalJobs = row?.totalJobs ?? 0;
    const wonJobs = row?.soldJobs ?? 0;
    const cycleSampleN = row?.cycleSampleN ?? 0;
    const avgCycleDays =
      cycleSampleN > 0 && row
        ? round1(row.cycleDaysSum / cycleSampleN)
        : null;

    return {
      repId,
      repName: row?.repName ?? signed?.name ?? "Unassigned",
      totalJobs,
      wonJobs,
      lostJobs: row?.lostJobs ?? 0,
      closeRate: totalJobs > 0 ? round1((wonJobs / totalJobs) * 100) : 0,
      segmentCloseRates: row?.segmentCloseRates ?? {},
      revenue: round2(signed?.total ?? 0),
      estimatesSignedCount: signed?.count ?? 0,
      estimatesSignedTotal: round2(signed?.total ?? 0),
      avgCycleDays,
      cycleSampleN,
      fallbackAssignments: row?.fallbackJobs ?? 0,
    };
  });

  reps.sort((a, b) => b.estimatesSignedTotal - a.estimatesSignedTotal);

  let cycleWeightedSum = 0;
  let cycleSampleN = 0;
  for (const rep of reps) {
    if (rep.avgCycleDays != null && rep.cycleSampleN > 0) {
      cycleWeightedSum += rep.avgCycleDays * rep.cycleSampleN;
      cycleSampleN += rep.cycleSampleN;
    }
  }

  return {
    reps,
    summaryExtras: {
      totalJobs: reps.reduce((s, r) => s + r.totalJobs, 0),
      totalWon: reps.reduce((s, r) => s + r.wonJobs, 0),
      totalLost: reps.reduce((s, r) => s + r.lostJobs, 0),
      totalEstimatesSignedCount: reps.reduce(
        (s, r) => s + r.estimatesSignedCount,
        0,
      ),
      totalEstimatesSignedTotal: round2(
        reps.reduce((s, r) => s + r.estimatesSignedTotal, 0),
      ),
      avgCycleTimeDays:
        cycleSampleN > 0 ? round1(cycleWeightedSum / cycleSampleN) : null,
      cycleSampleN,
      activeReps: reps.length,
      fallbackAssignments: reps.reduce((s, r) => s + r.fallbackAssignments, 0),
    },
  };
}

export function buildCloseRateSummary(
  row: CloseRateRow | null | undefined,
  window: CloseRateWindow,
): {
  trueGrossCloseRate: number | null;
  protectedCloseRate: number | null;
  monthlyCloseSample: { cleanLeads: number; sameMonthNetSold: number };
  protectedCloseSample: { heldN: number; heldSoldN: number };
  closeRateWindow: {
    label: string;
    rangeLabel: string;
    startDate: string;
    endDateExclusive: string;
  };
} {
  const cleanLeads = parseIntSafe(row?.clean_leads);
  const samePeriodNetSold = parseIntSafe(row?.same_period_net_sold);
  const heldN = parseIntSafe(row?.held_n);
  const heldSoldN = parseIntSafe(row?.held_sold_n);

  return {
    trueGrossCloseRate: computeTrueGrossCloseRate(cleanLeads, samePeriodNetSold),
    protectedCloseRate: computeProtectedCloseRate(heldN, heldSoldN),
    monthlyCloseSample: {
      cleanLeads,
      sameMonthNetSold: samePeriodNetSold,
    },
    protectedCloseSample: { heldN, heldSoldN },
    closeRateWindow: {
      label: window.label,
      rangeLabel: window.rangeLabel,
      startDate: window.startDate,
      endDateExclusive: window.endDateExclusive,
    },
  };
}

export type SalesPayloadInput = {
  period: PeriodKey;
  range: { label: string; start: Date; end: Date };
  filters: { segment: string | null; rep: string | null; trade: string };
  window: CloseRateWindow;
  coreSegmentRows: RepCoreSegmentRow[] | null;
  signedRows: RepSignedRow[] | null;
  closeRateRow: CloseRateRow | null;
  sectionErrors: SalesSectionErrors;
  generatedAt: string;
  stale?: boolean;
};

/**
 * Assemble the /api/sales JSON body. Missing sections stay null — never coerced to 0
 * for close rates. Hardcoded follow-up / time-between fields are omitted.
 */
export function buildSalesPayload(input: SalesPayloadInput) {
  const { reps, summaryExtras } = buildRepsFromCoreAndSigned(
    input.coreSegmentRows,
    input.signedRows,
  );
  const close = buildCloseRateSummary(input.closeRateRow, input.window);

  const repsAvailable = input.coreSegmentRows != null || input.signedRows != null;
  const signedAvailable = input.signedRows != null;
  const closeAvailable = input.closeRateRow != null;

  return {
    generatedAt: input.generatedAt,
    stale: input.stale ?? false,
    period: {
      key: input.period,
      label: input.range.label,
      start: input.range.start.toISOString(),
      end: input.range.end.toISOString(),
      timeZone: "America/Chicago",
      basis: "estimate_signed",
      basisNote:
        "Rep/period metrics use estimate-signed accrual: COALESCE(date_signed, jn_date_status_change) on Approved/Invoiced estimates (America/Chicago).",
    },
    filters: input.filters,
    sectionErrors: Object.keys(input.sectionErrors).length
      ? input.sectionErrors
      : undefined,
    summary: {
      totalEstimatesSignedCount: signedAvailable
        ? summaryExtras.totalEstimatesSignedCount
        : null,
      totalEstimatesSignedTotal: signedAvailable
        ? summaryExtras.totalEstimatesSignedTotal
        : null,
      totalRevenue: signedAvailable
        ? summaryExtras.totalEstimatesSignedTotal
        : null,
      // Back-compat field names; values follow the selected period window.
      monthlyCloseRate: closeAvailable ? close.trueGrossCloseRate : null,
      monthlyCloseRateMonth: close.closeRateWindow.label,
      monthlyCloseRateMonthStart: close.closeRateWindow.startDate,
      monthlyCloseSample: closeAvailable ? close.monthlyCloseSample : null,
      protectedCloseRate: closeAvailable ? close.protectedCloseRate : null,
      protectedCloseSample: closeAvailable ? close.protectedCloseSample : null,
      trueGrossCloseRate: closeAvailable ? close.trueGrossCloseRate : null,
      closeRateWindow: close.closeRateWindow,
      // Cohort-to-date secondary figures are not loaded for arbitrary windows.
      lifetimeTrueGrossCloseRate: null,
      lifetimeTrueGrossSample: { cleanLeads: 0, netSold: 0 },
      trueGrossTargetLowPct: 14,
      trueGrossTargetHighPct: 17,
      protectedTargetPct: 40,
      avgCloseRate: closeAvailable ? close.trueGrossCloseRate : null,
      avgCycleTimeDays:
        input.coreSegmentRows != null ? summaryExtras.avgCycleTimeDays : null,
      cycleSampleN:
        input.coreSegmentRows != null ? summaryExtras.cycleSampleN : null,
      cycleBasis:
        "Average days from job created_at to sold_at (else first signed estimate). Negatives and ≥365-day outliers excluded.",
      activeReps: repsAvailable ? summaryExtras.activeReps : null,
      totalJobs: input.coreSegmentRows != null ? summaryExtras.totalJobs : null,
      totalWon: input.coreSegmentRows != null ? summaryExtras.totalWon : null,
      totalLost: input.coreSegmentRows != null ? summaryExtras.totalLost : null,
      fallbackAssignments:
        input.coreSegmentRows != null
          ? summaryExtras.fallbackAssignments
          : null,
      excludedReps: ["Jose Franco"],
    },
    reps: repsAvailable ? reps : [],
  };
}
