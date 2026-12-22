import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const queryReadOnly = vi.hoisted(() => vi.fn());
vi.mock("@/lib/db", () => ({ queryReadOnly }));

import { LIZ_BY_DAY_FIXTURE, clearLizByDayCache } from "@/lib/liz-daily";
import { GET } from "./route";

const call = () => GET(new Request("https://example.test/api/inbound-sales/liz-daily"));

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ["Date"] }).setSystemTime(new Date("2026-12-16T18:00:00Z"));
  queryReadOnly.mockReset();
  await clearLizByDayCache();
});

afterEach(() => { vi.useRealTimers(); });

describe("GET /api/inbound-sales/liz-daily", () => {
  it("returns the fixture rows for Liz's current week", async () => {
    queryReadOnly.mockResolvedValue(LIZ_BY_DAY_FIXTURE);
    const response = await call();
    expect(response.status).toBe(200);
    const body = await response.json();
    expect(body.available).toBe(true);
    expect(body.rows).toEqual(LIZ_BY_DAY_FIXTURE);
    expect(body.series).toEqual([
      { day: "2026-12-14", outbound: 20, outbound_conversations: 2 },
      { day: "2026-12-15", outbound: 32, outbound_conversations: 13 },
    ]);
    expect(body.stale).toBe(false);
    expect(body.fetched_at).toEqual(expect.any(String));
  });

  it("hides the table when the view does not exist", async () => {
    queryReadOnly.mockRejectedValue(Object.assign(new Error('relation "metrics.v_csr_calls_daily" does not exist'), { code: "42P01" }));
    const response = await call();
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ available: false, rows: null, series: null, today: null });
  });
});
