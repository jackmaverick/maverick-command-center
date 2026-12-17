import { describe, expect, it, vi } from "vitest";

const getWeeklyCached = vi.hoisted(() => vi.fn());
vi.mock("@/lib/inbound-sales-weekly-api", () => ({ getWeeklyCached }));

import { GET, maxDuration } from "./route";

const payload = { generatedAt: "2026-12-14T16:23:00.000Z", timeZone: "America/Chicago" };
const call = (url = "https://example.test/api/inbound-sales/weekly") => GET(new Request(url));
const hit = { value: payload, fetchedAt: "2026-12-14T16:23:00.000Z", stale: false, cached: false, ageMs: 0, refreshError: false };

describe("GET /api/inbound-sales/weekly", () => {
  it("allows the slow scorecard query to run for 60 seconds", () => {
    expect(maxDuration).toBe(60);
  });

  it("returns the last good payload with a stale marker instead of a 500", async () => {
    getWeeklyCached.mockResolvedValue({ value: payload, fetchedAt: "2026-12-14T16:23:00.000Z", stale: true, cached: true, ageMs: 60_000, refreshError: false });
    const response = await call();
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ stale: true, fetched_at: "2026-12-14T16:23:00.000Z", generatedAt: payload.generatedAt });
    expect(response.headers.get("X-Weekly-Cache")).toBe("stale");
    expect(response.headers.get("Cache-Control")).toContain("no-store");
  });

  it("fresh=1 asks the cache to skip the read and still requires the same route", async () => {
    getWeeklyCached.mockResolvedValue(hit);
    const response = await call("https://example.test/api/inbound-sales/weekly?fresh=1");
    expect(response.status).toBe(200);
    expect(getWeeklyCached).toHaveBeenCalledWith(expect.any(String), undefined, "fresh");
    expect(await response.json()).toMatchObject({ refresh_error: false, stale: false });
  });

  it("returns 500 only when there is no cached payload", async () => {
    getWeeklyCached.mockRejectedValue(new Error("canceling statement due to statement timeout"));
    const response = await call();
    expect(response.status).toBe(500);
    expect(await response.json()).toEqual({ error: "Could not load weekly inbound data" });
  });
});
