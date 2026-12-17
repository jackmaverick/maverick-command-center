import { describe, expect, it } from "vitest";
import { createLastGoodCache, createMemoryLastGoodStore } from "./last-good-cache";

const flush = () => new Promise((resolve) => setTimeout(resolve, 0));

describe("createLastGoodCache", () => {
  it("loads once and serves a fresh value without calling the loader again", async () => {
    let t = 0;
    let loads = 0;
    const cache = createLastGoodCache<number>({ store: createMemoryLastGoodStore(), freshMs: 1000, now: () => t });
    const first = await cache.get("k", async () => ++loads);
    t = 999;
    const second = await cache.get("k", async () => ++loads);
    expect(first).toMatchObject({ value: 1, cached: false, stale: false });
    expect(second).toMatchObject({ value: 1, cached: true, stale: false, ageMs: 999 });
    expect(loads).toBe(1);
  });

  it("does not serve one key's payload for another key", async () => {
    const cache = createLastGoodCache<string>({ store: createMemoryLastGoodStore(), freshMs: 1000, now: () => 0 });
    await cache.get("monday", async () => "old");
    expect((await cache.get("tuesday", async () => "new")).value).toBe("new");
  });

  it("runs one load for simultaneous cold requests", async () => {
    let loads = 0;
    const cache = createLastGoodCache<number>({ store: createMemoryLastGoodStore(), freshMs: 1000, now: () => 0 });
    const slow = async () => {
      loads++;
      await new Promise((resolve) => setTimeout(resolve, 20));
      return 7;
    };
    const [a, b, c] = await Promise.all([cache.get("k", slow), cache.get("k", slow), cache.get("k", slow)]);
    expect([a.value, b.value, c.value]).toEqual([7, 7, 7]);
    expect(loads).toBe(1);
  });

  it("serves the last good payload immediately and refreshes it in the background", async () => {
    let t = 0;
    const kept: Promise<unknown>[] = [];
    const cache = createLastGoodCache<number>({
      store: createMemoryLastGoodStore(),
      freshMs: 1000,
      now: () => t,
      keepAlive: (promise) => kept.push(promise),
    });
    await cache.get("k", async () => 1);
    t = 5000;
    let started = false;
    let release: (value: number) => void = () => undefined;
    const gate = new Promise<number>((resolve) => {
      release = resolve;
    });
    const stale = await cache.get("k", () => {
      started = true;
      return gate;
    });
    expect(stale).toMatchObject({ value: 1, stale: true, cached: true });
    expect(started).toBe(true);
    expect(kept).toHaveLength(1);
    t = 9000;
    release(2);
    await kept[0];
    await flush();
    const fresh = await cache.get("k", async () => {
      throw new Error("should stay fresh");
    });
    expect(fresh).toMatchObject({ value: 2, stale: false, cached: true });
  });

  it("returns the last good payload when a forced refresh fails, and throws when nothing is stored", async () => {
    let t = 0;
    const cache = createLastGoodCache<number>({ store: createMemoryLastGoodStore(), freshMs: 1000, now: () => t });
    await expect(cache.get("k", async () => {
      throw new Error("timeout");
    }, "refresh")).rejects.toThrow("timeout");
    await cache.get("k", async () => 1);
    t = 5000;
    const stale = await cache.get("k", async () => {
      throw new Error("timeout");
    }, "refresh");
    expect(stale).toMatchObject({ value: 1, stale: true });
  });

  it("fresh skips the cache, rewrites it on success, and falls back when the query fails", async () => {
    let reads = 0;
    const memory = createMemoryLastGoodStore();
    const store = {
      get: async <T,>(key: string) => {
        reads += 1;
        return memory.get<T>(key);
      },
      set: memory.set.bind(memory),
      delete: memory.delete.bind(memory),
    };
    const cache = createLastGoodCache<number>({ store, freshMs: 1000, now: () => 0 });
    await cache.get("k", async () => 1);
    reads = 0;
    const rewritten = await cache.get("k", async () => 2, "fresh");
    expect(rewritten).toMatchObject({ value: 2, stale: false, refreshError: false });
    expect(reads).toBe(0);
    expect((await cache.get("k", async () => {
      throw new Error("should stay cached");
    })).value).toBe(2);
    reads = 0;
    const fallback = await cache.get("k", async () => {
      throw new Error("timeout");
    }, "fresh");
    expect(fallback).toMatchObject({ value: 2, stale: true, refreshError: true });
    expect(reads).toBe(1);
    await expect(cache.get("missing", async () => {
      throw new Error("timeout");
    }, "fresh")).rejects.toThrow("timeout");
  });

  it("does not store a failed load", async () => {
    const cache = createLastGoodCache<number>({ store: createMemoryLastGoodStore(), freshMs: 1000, now: () => 0 });
    await expect(cache.get("k", async () => {
      throw new Error("boom");
    })).rejects.toThrow("boom");
    expect((await cache.get("k", async () => 3)).value).toBe(3);
  });
});
