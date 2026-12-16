import { describe, expect, it, vi } from "vitest";

const getMonthlyCached = vi.hoisted(() => vi.fn());
vi.mock("@/lib/inbound-sales-monthly-api", () => ({ getMonthlyCached }));

import { GET, maxDuration } from "./route";

const call = (url = "https://example.test/api/inbound-sales/monthly") => GET(new Request(url));

describe("GET /api/inbound-sales/monthly", () => {
  it("allows the monthly queries 60 seconds", () => {
    expect(maxDuration).toBe(60);
  });

  it("serves a stale payload with 200 and reserves 500 for a total miss", async () => {
    getMonthlyCached.mockResolvedValueOnce({ value: { generatedAt: "2026-12-14T16:23:00.000Z" }, fetchedAt: "2026-12-14T16:23:00.000Z", stale: true, cached: true, ageMs: 1000, refreshError: true });
    const stale = await call("https://example.test/api/inbound-sales/monthly?fresh=1");
    expect(getMonthlyCached).toHaveBeenCalledWith(expect.any(String), undefined, "fresh");
    expect(stale.status).toBe(200);
    expect(await stale.json()).toMatchObject({ stale: true, fetched_at: "2026-12-14T16:23:00.000Z", refresh_error: true });

    getMonthlyCached.mockRejectedValueOnce(new Error("timeout"));
    const miss = await call();
    expect(miss.status).toBe(500);
  });
});
