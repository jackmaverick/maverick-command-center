import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
const { read, lease } = vi.hoisted(() => ({ read: vi.fn(), lease: vi.fn() }));
vi.mock("@/lib/inbound-sales-db", () => ({ withInboundReadOnly: lease }));
vi.mock("@/lib/inbound-sales-weekly", async (original) => ({
  ...await original<typeof import("@/lib/inbound-sales-weekly")>(),
  chicagoToday: () => "2026-12-15",
}));
import { GET, maxDuration } from "./route";
import { COHORT_SQL, LIZ_CALLS_DAILY_SQL, SOURCE_MONTHLY_SQL } from "@/lib/inbound-sales-sql";
import { WEBSITE_LABELS } from "@/lib/inbound-sales-weekly";

beforeEach(() => {
  vi.clearAllMocks();
  lease.mockImplementation(async (load) => load(read));
  read.mockResolvedValue([]);
});
afterEach(() => vi.restoreAllMocks());

describe("monthly inbound route", () => {
  it("uses one read-only lease, sequential reads and unchanged windows/headers", async () => {
    let active = 0;
    let peak = 0;
    read.mockImplementation(async () => {
      active++;
      peak = Math.max(peak, active);
      await Promise.resolve();
      active--;
      return [];
    });
    const response = await GET();
    expect(response.status).toBe(200);
    expect(response.headers.get("Cache-Control")).toBe("private, no-store");
    expect(maxDuration).toBe(60);
    expect(lease).toHaveBeenCalledTimes(1);
    expect(peak).toBe(1);
    expect(read.mock.calls).toEqual([
      [COHORT_SQL, ["2026-09-01", [...WEBSITE_LABELS]]],
      [LIZ_CALLS_DAILY_SQL, ["2026-11-30"]],
      [SOURCE_MONTHLY_SQL, ["2026-09-01"]],
    ]);
    expect(await response.json()).toMatchObject({ windows: { today: "2026-12-15" } });
  });
  it("returns 500 rather than partial data after a failed read", async () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    read.mockRejectedValueOnce(new Error("statement timeout"));
    const response = await GET();
    expect(response.status).toBe(500);
    expect(await response.json()).toEqual({ error: "Could not load monthly inbound data" });
    expect(read).toHaveBeenCalledTimes(1);
  });
});
