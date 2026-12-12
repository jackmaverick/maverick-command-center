import { afterEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

const { connect, query, release, unstableCache } = vi.hoisted(() => {
  const query = vi.fn();
  const release = vi.fn();
  const connect = vi.fn(async () => ({ query, release }));
  const unstableCache = vi.fn(
    <T extends (...args: never[]) => unknown>(
      fn: T,
      _keyParts?: string[],
      _opts?: { revalidate?: number }
    ) => fn
  );
  return { connect, query, release, unstableCache };
});

vi.mock("@/lib/db", () => ({
  getPool: () => ({ connect }),
}));

vi.mock("next/cache", () => ({
  unstable_cache: unstableCache,
}));

import {
  FRONT_FUNNEL_CACHE_REVALIDATE_SECONDS,
  GET,
  getFrontFunnelCacheKey,
} from "./route";

const databaseResult = {
  funnel: {
    leads: 647,
    appointmentSetBroad: { count: 557, sampleSize: 647, percent: 86.1 },
    appointmentSetStrict: { count: 302, sampleSize: 647, percent: 46.7 },
    appointmentToSold: { count: 193, sampleSize: 557, percent: 34.6 },
    insuranceSold: { count: 78, sampleSize: 250 },
  },
  persistence: {},
  contact: {},
  sources: [],
  missed_calls: [],
  appointment_to_estimate: {},
  coverage: {},
  sales_summary: {
    estimateRate: { count: 0, sampleSize: 0, percent: null },
    staleEstimates14: 0,
    staleEstimates90: 0,
    soldValue: 0,
    billedRevenue: 0,
    dataQuality: { missingRep: 0, missingStatus: 0, sampleSize: 0 },
  },
};

afterEach(() => {
  connect.mockClear();
  query.mockReset();
  release.mockClear();
  unstableCache.mockClear();
});

describe("front-funnel metrics endpoint", () => {
  it("queries the live migration-10 view for the reference CT cohort", async () => {
    query
      .mockResolvedValueOnce(undefined) // BEGIN
      .mockResolvedValueOnce(undefined) // SET LOCAL
      .mockResolvedValueOnce({ rows: [databaseResult] }) // SQL
      .mockResolvedValueOnce(undefined); // COMMIT

    const response = await GET(
      new NextRequest("https://example.com/api/metrics/front-funnel")
    );

    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("private, no-store");

    const sqlCall = query.mock.calls.find(
      (call) =>
        typeof call[0] === "string" &&
        String(call[0]).includes("WITH funnel_jobs")
    );
    expect(sqlCall).toBeTruthy();
    const sql = sqlCall![0] as string;
    const params = sqlCall![1] as unknown[];

    expect(sql).toContain("metrics.v_sales_funnel_jobs");
    expect(sql).toContain("metrics.status_funnel_stage");
    expect(sql).toContain("metrics.v_stale_estimates");
    expect(sql).toContain("metrics.v_billed_invoices");
    expect(sql).toContain("appt_set_broad");
    expect(sql).toContain("appt_set_strict");
    expect(sql).toContain("insurance_sold");
    expect(sql).toContain("call_candidates AS");
    expect(sql).toContain("sms_candidates AS");
    expect(sql).toContain("match_priority DESC");
    expect(sql).not.toMatch(/FROM calls c\s+JOIN LATERAL/);
    expect(sql).not.toMatch(/FROM sms_messages s\s+JOIN LATERAL/);
    expect(sql).not.toContain("Appointment Scheduled");
    expect(params[3]).toBe("2026-04-06");
    expect(params[4]).toBe("2026-10-07");

    expect(query.mock.calls.some((call) => call[0] === "BEGIN")).toBe(true);
    expect(
      query.mock.calls.some(
        (call) => call[0] === "SET LOCAL statement_timeout = '25s'"
      )
    ).toBe(true);
    expect(release).toHaveBeenCalled();

    const body = await response.json();
    expect(body.funnel).toEqual(databaseResult.funnel);
    expect(body.period.key).toBe("reference");
  });

  it("caches responses with a key that varies by period", async () => {
    expect(getFrontFunnelCacheKey("month")).toEqual([
      "metrics-front-funnel",
      "month",
    ]);
    expect(getFrontFunnelCacheKey("reference")).toEqual([
      "metrics-front-funnel",
      "reference",
    ]);
    expect(getFrontFunnelCacheKey("month")).not.toEqual(
      getFrontFunnelCacheKey("reference")
    );
    expect(FRONT_FUNNEL_CACHE_REVALIDATE_SECONDS).toBe(300);

    query
      .mockResolvedValueOnce(undefined)
      .mockResolvedValueOnce(undefined)
      .mockResolvedValueOnce({ rows: [databaseResult] })
      .mockResolvedValueOnce(undefined)
      .mockResolvedValueOnce(undefined)
      .mockResolvedValueOnce(undefined)
      .mockResolvedValueOnce({ rows: [databaseResult] })
      .mockResolvedValueOnce(undefined);

    await GET(
      new NextRequest(
        "https://example.com/api/metrics/front-funnel?period=month"
      )
    );
    await GET(
      new NextRequest(
        "https://example.com/api/metrics/front-funnel?period=reference"
      )
    );

    expect(unstableCache).toHaveBeenCalledTimes(2);
    expect(unstableCache.mock.calls[0][1]).toEqual(
      getFrontFunnelCacheKey("month")
    );
    expect(unstableCache.mock.calls[1][1]).toEqual(
      getFrontFunnelCacheKey("reference")
    );
    expect(unstableCache.mock.calls[0][2]).toEqual({
      revalidate: FRONT_FUNNEL_CACHE_REVALIDATE_SECONDS,
    });
  });

  it("logs timing on success", async () => {
    const log = vi.spyOn(console, "log").mockImplementation(() => {});
    query
      .mockResolvedValueOnce(undefined)
      .mockResolvedValueOnce(undefined)
      .mockResolvedValueOnce({ rows: [databaseResult] })
      .mockResolvedValueOnce(undefined);

    await GET(
      new NextRequest(
        "https://example.com/api/metrics/front-funnel?period=month"
      )
    );

    expect(log).toHaveBeenCalledWith(
      expect.stringMatching(
        /^\[Front Funnel Metrics API\] ok period=month ms=\d+$/
      )
    );
    log.mockRestore();
  });
});
