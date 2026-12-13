import { describe, expect, it } from "vitest";
import { createTtlCache } from "./ttl-cache";

describe("createTtlCache (the 5-minute API cache)", () => {
  const FIVE_MIN = 5 * 60 * 1000;
  it("loads once, serves the cached value for 5 minutes, then reloads", async () => {
    let t = 0;
    let loads = 0;
    const cache = createTtlCache<number>({ ttlMs: FIVE_MIN, now: () => t });
    const load = async () => ++loads;
    expect(await cache.get("k", load)).toMatchObject({ value: 1, cached: false });
    t = FIVE_MIN - 1;
    expect(await cache.get("k", load)).toMatchObject({ value: 1, cached: true, stale: false, ageMs: FIVE_MIN - 1 });
    expect(loads).toBe(1);
    t = FIVE_MIN;
    expect(await cache.get("k", load)).toMatchObject({ value: 2, cached: false });
    expect(loads).toBe(2);
  });
  it("a new key (Monday or a new day) never serves the old week's value", async () => {
    const cache = createTtlCache<string>({ ttlMs: FIVE_MIN, now: () => 0 });
    await cache.get("2026-12-07:2026-12-13", async () => "old week");
    expect((await cache.get("2026-12-14:2026-12-14", async () => "new week")).value).toBe("new week");
  });
  it("runs one load for simultaneous cold requests", async () => {
    let loads = 0;
    const cache = createTtlCache<number>({ ttlMs: FIVE_MIN, now: () => 0 });
    const slow = async () => { loads++; await new Promise((r) => setTimeout(r, 20)); return 7; };
    const [a, b, c] = await Promise.all([cache.get("k", slow), cache.get("k", slow), cache.get("k", slow)]);
    expect([a.value, b.value, c.value]).toEqual([7, 7, 7]);
    expect(loads).toBe(1);
  });
  it("serves a stale value if the refresh fails, but not forever", async () => {
    let t = 0;
    const cache = createTtlCache<number>({ ttlMs: 1000, maxStaleMs: 5000, now: () => t });
    await cache.get("k", async () => 1);
    t = 2000;
    expect(await cache.get("k", async () => { throw new Error("db down"); })).toMatchObject({ value: 1, stale: true });
    t = 6000;
    await expect(cache.get("k", async () => { throw new Error("db down"); })).rejects.toThrow("db down");
  });
  it("does not cache a failure", async () => {
    const cache = createTtlCache<number>({ ttlMs: 1000, now: () => 0 });
    await expect(cache.get("k", async () => { throw new Error("boom"); })).rejects.toThrow("boom");
    expect((await cache.get("k", async () => 3)).value).toBe(3);
  });
});
