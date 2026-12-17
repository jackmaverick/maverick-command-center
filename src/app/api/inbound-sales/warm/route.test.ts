import { afterEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

const refreshWeekly = vi.hoisted(() => vi.fn());
const refreshMonthly = vi.hoisted(() => vi.fn());
const refreshLizByDay = vi.hoisted(() => vi.fn());

vi.mock("@/lib/inbound-sales-weekly-api", () => ({ refreshWeekly }));
vi.mock("@/lib/inbound-sales-monthly-api", () => ({ refreshMonthly }));
vi.mock("@/lib/liz-daily", () => ({
  refreshLizByDay,
  isMissingRelation: (error: unknown) => (error as { code?: string })?.code === "42P01",
}));

import { GET } from "./route";

const original = { ...process.env };
afterEach(() => {
  process.env = { ...original };
  refreshWeekly.mockReset();
  refreshMonthly.mockReset();
  refreshLizByDay.mockReset();
});

const call = (headers: Record<string, string> = {}) => GET(new NextRequest("https://example.test/api/inbound-sales/warm", { headers }));

describe("GET /api/inbound-sales/warm", () => {
  it("rejects a missing or wrong cron secret and accepts the bearer", async () => {
    process.env.CRON_SECRET = "fake-cron-secret";
    refreshWeekly.mockResolvedValue({ stale: false });
    refreshMonthly.mockResolvedValue({ stale: true });
    refreshLizByDay.mockResolvedValue({ stale: false });

    expect((await call()).status).toBe(401);
    expect((await call({ authorization: "Bearer wrong" })).status).toBe(401);
    const ok = await call({ authorization: "Bearer fake-cron-secret" });
    expect(ok.status).toBe(200);
    expect(await ok.json()).toEqual({
      ok: true,
      weekly: { ok: true, stale: false },
      monthly: { ok: true, stale: true },
      lizByDay: { ok: true, stale: false },
    });
  });

  it("also accepts x-cron-secret and does not fail the warm when the daily view is missing", async () => {
    process.env.CRON_SECRET = "fake-cron-secret";
    refreshWeekly.mockResolvedValue({ stale: false });
    refreshMonthly.mockResolvedValue({ stale: false });
    refreshLizByDay.mockRejectedValue(Object.assign(new Error("missing"), { code: "42P01" }));
    const response = await call({ "x-cron-secret": "fake-cron-secret" });
    expect(response.status).toBe(200);
    expect((await response.json()).lizByDay).toEqual({ ok: false, stale: false, missing: true });
  });

  it("returns 500 when a scorecard has no cached payload", async () => {
    process.env.CRON_SECRET = "fake-cron-secret";
    refreshWeekly.mockRejectedValue(new Error("timeout"));
    refreshMonthly.mockResolvedValue({ stale: true });
    refreshLizByDay.mockResolvedValue({ stale: false });
    const response = await call({ authorization: "Bearer fake-cron-secret" });
    expect(response.status).toBe(500);
    expect((await response.json()).weekly).toEqual({ ok: false, stale: false });
  });
});
