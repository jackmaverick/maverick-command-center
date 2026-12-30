import { beforeEach, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

const querySalesReadOnly = vi.hoisted(() => vi.fn());
const mapWithConcurrency = vi.hoisted(() => vi.fn());

vi.mock("@/lib/sales-query", async () => {
  const actual = await vi.importActual<typeof import("@/lib/sales-query")>(
    "@/lib/sales-query",
  );
  return {
    ...actual,
    querySalesReadOnly,
    mapWithConcurrency,
    sectionErrorMessage: actual.sectionErrorMessage,
  };
});

vi.mock("@/lib/report-cache", async () => {
  const actual = await vi.importActual<typeof import("@/lib/report-cache")>(
    "@/lib/report-cache",
  );
  return {
    ...actual,
    // Bypass Runtime Cache wrapper so tests hit loadReport directly.
    cachedReport: (_paths: string[], _seconds: number, load: (req: NextRequest) => Promise<Response>) =>
      load,
    getReportLastGoodCache: () => ({
      get: async (_key: string, loader: () => Promise<unknown>) => {
        try {
          const value = await loader();
          return {
            value,
            fetchedAt: new Date().toISOString(),
            stale: false,
            cached: false,
            refreshError: null,
          };
        } catch (error) {
          const partial = (error as { partial?: unknown })?.partial;
          if (partial) throw Object.assign(new Error("partial"), { partial });
          throw error;
        }
      },
    }),
  };
});

import { GET } from "./route";

beforeEach(() => {
  querySalesReadOnly.mockReset();
  mapWithConcurrency.mockImplementation(
    async (
      items: unknown[],
      _concurrency: number,
      fn: (item: unknown, index: number) => Promise<unknown>,
    ) => {
      const results: PromiseSettledResult<unknown>[] = [];
      for (let i = 0; i < items.length; i++) {
        try {
          results.push({ status: "fulfilled", value: await fn(items[i], i) });
        } catch (reason) {
          results.push({ status: "rejected", reason });
        }
      }
      return results;
    },
  );
});

it("keeps weekly sales when close-rate query times out and does not blank other tiles", async () => {
  querySalesReadOnly.mockImplementation(async (sql: string) => {
    if (
      sql.includes("mv_csr_clean_leads") ||
      sql.includes("v_csr_appts_held") ||
      sql.includes("sales_dashboard_snapshot_status")
    ) {
      if (sql.includes("sales_dashboard_snapshot_status")) {
        return [
          {
            last_successful_started_at: "2026-12-30T15:00:00.000Z",
            last_successful_refresh_at: "2026-12-30T15:02:00.000Z",
          },
        ];
      }
      throw Object.assign(new Error("Query read timeout"), { code: "57014" });
    }
    if (sql.includes("FROM public.estimates")) {
      return [
        {
          rep_id: "r1",
          rep_name: "Alex",
          signed_count: "2",
          signed_total: "5000",
        },
      ];
    }
    // Combined core+segment scan
    return [
      {
        rep_id: "r1",
        rep_name: "Alex",
        segment: "retail",
        total_jobs: "4",
        sold_jobs: "1",
        lost_jobs: "0",
        fallback_jobs: "0",
        cycle_days_sum: "10",
        cycle_sample_n: "1",
      },
    ];
  });

  const req = new NextRequest("https://example.org/api/sales?period=week");
  const res = await GET(req);
  expect(res.status).toBe(200);
  expect(res.headers.get("X-Partial-Data")).toContain("closeRates");
  const body = await res.json();
  expect(body.period.key).toBe("week");
  expect(body.summary.totalEstimatesSignedCount).toBe(2);
  expect(body.summary.monthlyCloseRate).toBeNull();
  expect(body.summary.protectedCloseRate).toBeNull();
  expect(body.summary.protectedCloseSample).toBeNull();
  expect(body.sectionErrors?.closeRates).toMatch(/timed out/i);
  expect(body.reps).toHaveLength(1);
});

it("serves This Month period when close rates succeed", async () => {
  querySalesReadOnly.mockImplementation(async (sql: string) => {
    if (sql.includes("sales_dashboard_snapshot_status")) {
      return [
        {
          last_successful_started_at: "2026-12-30T15:45:00.000Z",
          last_successful_refresh_at: "2026-12-30T15:47:00.000Z",
        },
      ];
    }
    if (sql.includes("mv_csr_clean_leads") || sql.includes("v_csr_appts_held")) {
      return [
        {
          clean_leads: "10",
          same_period_net_sold: "3",
          held_n: "5",
          held_sold_n: "2",
        },
      ];
    }
    if (sql.includes("FROM public.estimates")) {
      return [];
    }
    return [];
  });

  const res = await GET(
    new NextRequest("https://example.org/api/sales?period=month"),
  );
  expect(res.status).toBe(200);
  const body = await res.json();
  expect(body.period.key).toBe("month");
  expect(body.summary.monthlyCloseRate).toBe(30);
  expect(body.summary.protectedCloseRate).toBe(40);
  expect(body.sectionErrors).toBeUndefined();
  expect(body.snapshotStatus?.lastSuccessfulStartedAt).toBe(
    "2026-12-30T15:45:00.000Z",
  );
});
