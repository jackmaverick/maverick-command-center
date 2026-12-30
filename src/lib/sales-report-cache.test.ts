import { afterEach, describe, expect, it, vi } from "vitest";
import {
  REPORT_CACHE_FRESH_MS,
  SALES_REPORT_SCHEMA_VERSION,
  clearReportLastGoodCachesForTests,
  salesReportCacheKey,
  setReportsLastGoodStoreForTests,
} from "./report-cache";
import {
  createLastGoodCache,
  createMemoryLastGoodStore,
} from "./last-good-cache";

const flush = () => new Promise((resolve) => setTimeout(resolve, 0));

afterEach(() => {
  clearReportLastGoodCachesForTests();
  setReportsLastGoodStoreForTests(null);
  vi.useRealTimers();
});

describe("salesReportCacheKey", () => {
  it("separates period, filters, exclude_warranty, CT date, and schema version", () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-30T21:00:00.000Z"));

    const a = salesReportCacheKey({
      route: "sales",
      period: "month",
      filters: { segment: null, trade: "all" },
      excludeWarranty: true,
    });
    const b = salesReportCacheKey({
      route: "sales",
      period: "week",
      filters: { segment: null, trade: "all" },
      excludeWarranty: true,
    });
    const c = salesReportCacheKey({
      route: "sales",
      period: "month",
      filters: { segment: "retail", trade: "all" },
      excludeWarranty: true,
    });
    const d = salesReportCacheKey({
      route: "sales",
      period: "month",
      filters: { segment: null, trade: "all" },
      excludeWarranty: false,
    });

    expect(a).toContain(SALES_REPORT_SCHEMA_VERSION);
    expect(a).toContain("2026-12-30");
    expect(a).not.toEqual(b);
    expect(a).not.toEqual(c);
    expect(a).not.toEqual(d);
  });
});

describe("sales report last-good SWR", () => {
  it("serves a fresh hit without reloading", async () => {
    let t = 0;
    let loads = 0;
    const cache = createLastGoodCache<number>({
      store: createMemoryLastGoodStore(),
      freshMs: REPORT_CACHE_FRESH_MS,
      now: () => t,
    });
    await cache.get("sales|month", async () => ++loads);
    t = REPORT_CACHE_FRESH_MS - 1;
    const hit = await cache.get("sales|month", async () => ++loads);
    expect(hit).toMatchObject({ value: 1, stale: false, cached: true });
    expect(loads).toBe(1);
  });

  it("serves last good immediately while refreshing in the background", async () => {
    let t = 0;
    const kept: Promise<unknown>[] = [];
    const cache = createLastGoodCache<number>({
      store: createMemoryLastGoodStore(),
      freshMs: REPORT_CACHE_FRESH_MS,
      now: () => t,
      keepAlive: (p) => kept.push(p),
    });
    await cache.get("sales|month", async () => 1);
    t = REPORT_CACHE_FRESH_MS + 1;
    let release!: (n: number) => void;
    const gate = new Promise<number>((resolve) => {
      release = resolve;
    });
    const stale = await cache.get("sales|month", () => gate);
    expect(stale).toMatchObject({ value: 1, stale: true, cached: true });
    expect(kept).toHaveLength(1);
    release(2);
    await kept[0];
    await flush();
    t = REPORT_CACHE_FRESH_MS + 1;
    // After refresh completes, age is still measured from new fetchedAt (= t at write time).
    // Advance within fresh window from the write.
    const fresh = await cache.get("sales|month", async () => {
      throw new Error("should stay fresh");
    });
    expect(fresh.value).toBe(2);
    expect(fresh.stale).toBe(false);
  });

  it("does not overwrite good data when a refresh fails", async () => {
    let t = 0;
    const kept: Promise<unknown>[] = [];
    const cache = createLastGoodCache<number>({
      store: createMemoryLastGoodStore(),
      freshMs: REPORT_CACHE_FRESH_MS,
      now: () => t,
      keepAlive: (p) => kept.push(p),
      onRefreshError: () => undefined,
    });
    await cache.get("sales|month", async () => 7);
    t = REPORT_CACHE_FRESH_MS + 1;
    const stale = await cache.get("sales|month", async () => {
      throw new Error("refresh failed");
    });
    expect(stale.value).toBe(7);
    await kept[0];
    await flush();
    const still = await cache.get("sales|month", async () => {
      throw new Error("still failing");
    });
    expect(still.value).toBe(7);
  });

  it("collapses concurrent cold loads for the same key", async () => {
    let loads = 0;
    const cache = createLastGoodCache<number>({
      store: createMemoryLastGoodStore(),
      freshMs: REPORT_CACHE_FRESH_MS,
      now: () => 0,
    });
    const slow = async () => {
      loads += 1;
      await new Promise((r) => setTimeout(r, 15));
      return 42;
    };
    const [a, b] = await Promise.all([
      cache.get("sales|month", slow),
      cache.get("sales|month", slow),
    ]);
    expect([a.value, b.value]).toEqual([42, 42]);
    expect(loads).toBe(1);
  });

  it("does not store an error on a cold miss", async () => {
    const store = createMemoryLastGoodStore();
    const cache = createLastGoodCache<number>({
      store,
      freshMs: REPORT_CACHE_FRESH_MS,
      now: () => 0,
    });
    await expect(
      cache.get("missing", async () => {
        throw new Error("timeout");
      }),
    ).rejects.toThrow("timeout");
    expect(await store.get("missing")).toBeUndefined();
  });

  it("keeps week and month keys separate", async () => {
    const cache = createLastGoodCache<string>({
      store: createMemoryLastGoodStore(),
      freshMs: REPORT_CACHE_FRESH_MS,
      now: () => 0,
    });
    const weekKey = salesReportCacheKey({
      route: "sales",
      period: "week",
      excludeWarranty: true,
      now: new Date("2026-12-30T21:00:00.000Z"),
    });
    const monthKey = salesReportCacheKey({
      route: "sales",
      period: "month",
      excludeWarranty: true,
      now: new Date("2026-12-30T21:00:00.000Z"),
    });
    await cache.get(weekKey, async () => "week");
    await cache.get(monthKey, async () => "month");
    expect((await cache.get(weekKey, async () => "nope")).value).toBe("week");
    expect((await cache.get(monthKey, async () => "nope")).value).toBe("month");
  });
});
