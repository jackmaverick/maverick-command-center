import { readFileSync } from "node:fs";
import { join } from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";

const querySalesReadOnly = vi.hoisted(() => vi.fn());
vi.mock("@/lib/sales-query", () => ({
  querySalesReadOnly,
}));

import {
  REPORT_CACHE_FRESH_MS,
  SALES_REPORT_SCHEMA_VERSION,
  salesReportCacheKey,
} from "@/lib/report-cache";
import { fetchSalesSnapshotStatus } from "@/lib/sales-snapshots";
import {
  SALES_FORBIDDEN_LIVE_VIEWS,
  SALES_LIVE_SLOW_VIEWS,
  SALES_SNAPSHOT_RELATIONS,
  SNAPSHOT_OUT_OF_DATE_WARNING,
  SNAPSHOT_STALE_MS,
  numbersUpdatedLabel,
} from "@/lib/sales-snapshots-shared";

const ROOT = join(process.cwd(), "src");

const SALES_SQL_SOURCES = [
  "app/api/sales/route.ts",
  "lib/nsli-analytics.ts",
] as const;

describe("sales snapshot relations", () => {
  it("points the six cutover relations at mv_* snapshots", () => {
    expect(SALES_SNAPSHOT_RELATIONS).toEqual({
      cleanLeads: "metrics.mv_csr_clean_leads",
      soldJobs: "metrics.mv_csr_sold_jobs",
      nsliCohortMonthly: "metrics.mv_nsli_cohort_monthly",
      nsliPeriodMonthly: "metrics.mv_nsli_period_monthly",
      trueCloseRateMonthly: "metrics.mv_true_close_rate_monthly",
      salesMetricsJobs: "metrics.mv_sales_metrics_jobs",
    });
  });

  it("keeps /sales SQL off the six live views", () => {
    for (const rel of SALES_SQL_SOURCES) {
      const source = readFileSync(join(ROOT, rel), "utf8");
      for (const live of SALES_FORBIDDEN_LIVE_VIEWS) {
        expect(source, `${rel} still references ${live}`).not.toContain(live);
      }
    }
  });

  it("still excludes Warranty in each /sales snapshot query path", () => {
    const salesRoute = readFileSync(join(ROOT, "app/api/sales/route.ts"), "utf8");
    expect(salesRoute).toMatch(/EXCLUDE_WARRANTY_SQL/);
    expect(salesRoute).toMatch(/record_type_name <> 'Warranty'/);
    expect(salesRoute).toMatch(
      /COALESCE\(l\.record_type_name, ''\) <> 'Warranty'/,
    );
    expect(salesRoute).toMatch(
      /COALESCE\(h\.record_type_name, ''\) <> 'Warranty'/,
    );

    const nsli = readFileSync(join(ROOT, "lib/nsli-analytics.ts"), "utf8");
    expect(nsli).toMatch(/<> 'Warranty'/);
  });

  it("documents live slow views still used on /sales", () => {
    expect(SALES_LIVE_SLOW_VIEWS).toContain("metrics.v_csr_appts_held");
    const salesRoute = readFileSync(join(ROOT, "app/api/sales/route.ts"), "utf8");
    expect(salesRoute).toContain("metrics.v_csr_appts_held");
  });
});

describe("sales snapshot status", () => {
  beforeEach(() => {
    querySalesReadOnly.mockReset();
  });

  it("formats Numbers updated from last_successful_started_at", () => {
    // 2026-12-30 15:15:00 UTC = 9:15 AM CT (CST)
    expect(numbersUpdatedLabel("2026-12-30T15:15:00.000Z")).toBe(
      "Numbers updated 9:15 AM CT",
    );
    expect(SNAPSHOT_OUT_OF_DATE_WARNING).toMatch(/out of date/i);
  });

  it("returns status and mayBeOutOfDate from last_successful_started_at", async () => {
    const now = new Date("2026-12-30T16:00:00.000Z");
    querySalesReadOnly.mockResolvedValueOnce([
      {
        last_successful_started_at: "2026-12-30T15:00:00.000Z", // 60 min ago
        last_successful_refresh_at: "2026-12-30T15:02:00.000Z",
      },
    ]);
    const status = await fetchSalesSnapshotStatus(now);
    expect(status).toEqual({
      lastSuccessfulStartedAt: "2026-12-30T15:00:00.000Z",
      lastSuccessfulRefreshAt: "2026-12-30T15:02:00.000Z",
      mayBeOutOfDate: true,
    });
    expect(SNAPSHOT_STALE_MS).toBe(30 * 60 * 1000);
  });

  it("treats a recent started_at as fresh", async () => {
    const now = new Date("2026-12-30T16:00:00.000Z");
    querySalesReadOnly.mockResolvedValueOnce([
      {
        last_successful_started_at: "2026-12-30T15:45:00.000Z", // 15 min ago
        last_successful_refresh_at: "2026-12-30T15:47:00.000Z",
      },
    ]);
    const status = await fetchSalesSnapshotStatus(now);
    expect(status?.mayBeOutOfDate).toBe(false);
  });

  it("returns null when the status read fails so tiles can still render", async () => {
    querySalesReadOnly.mockRejectedValueOnce(new Error("relation missing"));
    await expect(fetchSalesSnapshotStatus()).resolves.toBeNull();
  });

  it("returns null when the status row is missing", async () => {
    querySalesReadOnly.mockResolvedValueOnce([]);
    await expect(fetchSalesSnapshotStatus()).resolves.toBeNull();
  });
});

describe("sales cache version after snapshots", () => {
  it("uses ~60s freshness and sales-v3 schema so pre-snapshot payloads are skipped", () => {
    expect(REPORT_CACHE_FRESH_MS).toBe(60_000);
    expect(SALES_REPORT_SCHEMA_VERSION).toBe("sales-v3");
    const key = salesReportCacheKey({
      route: "sales",
      period: "month",
      excludeWarranty: true,
    });
    expect(key.startsWith("sales-v3|")).toBe(true);
    expect(key).not.toContain("sales-v2");
  });
});
