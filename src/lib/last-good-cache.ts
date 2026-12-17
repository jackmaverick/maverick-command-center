// Last-good cache with stale-while-revalidate. The store is the durable copy (Vercel Runtime Cache in production).
// A fresh hit returns immediately. A stale hit returns the last good payload and refreshes in the background.
// A miss waits on the loader. The loader's error is rethrown only when nothing has been stored yet.

import { waitUntil } from "@vercel/functions";

export type LastGoodEntry<T> = { value: T; fetchedAt: string };

export type LastGoodMode = "swr" | "refresh" | "fresh";

export type LastGoodResult<T> = {
  value: T;
  fetchedAt: string;
  stale: boolean;
  cached: boolean;
  ageMs: number;
  /** True when a fresh query failed and this is the previous payload. */
  refreshError: boolean;
};

export type LastGoodStore = {
  get<T>(key: string): Promise<T | undefined>;
  set<T>(key: string, value: T, ttlSeconds: number): Promise<void>;
  delete(key: string): Promise<void>;
};

export const LAST_GOOD_TTL_SEC = 7 * 24 * 60 * 60;

export function createMemoryLastGoodStore(): LastGoodStore {
  const map = new Map<string, unknown>();
  return {
    async get<T>(key: string) {
      return map.has(key) ? (map.get(key) as T) : undefined;
    },
    async set(key, value) {
      map.set(key, value);
    },
    async delete(key) {
      map.delete(key);
    },
  };
}

export function keepAlive(promise: Promise<unknown>) {
  try {
    waitUntil(promise);
  } catch {
    // Outside a Vercel request the promise still runs; nothing has to hold the isolate open.
  }
}

export type LastGoodCache<T> = {
  get(key: string, loader: () => Promise<T>, mode?: LastGoodMode): Promise<LastGoodResult<T>>;
  clear(): Promise<void>;
};

export function createLastGoodCache<T>(opts: {
  store: LastGoodStore;
  freshMs: number;
  ttlSec?: number;
  now?: () => number;
  keepAlive?: (promise: Promise<unknown>) => void;
  onRefreshError?: (error: unknown) => void;
}): LastGoodCache<T> {
  const now = opts.now ?? Date.now;
  const ttlSec = opts.ttlSec ?? LAST_GOOD_TTL_SEC;
  const hold = opts.keepAlive ?? keepAlive;
  const keys = new Set<string>();
  let inflight: { key: string; promise: Promise<LastGoodEntry<T>> } | null = null;

  function ageOf(entry: LastGoodEntry<T>): number {
    const at = Date.parse(entry.fetchedAt);
    return Number.isFinite(at) ? Math.max(0, now() - at) : Number.POSITIVE_INFINITY;
  }

  function load(key: string, loader: () => Promise<T>): Promise<LastGoodEntry<T>> {
    if (inflight?.key === key) return inflight.promise;
    const promise = loader().then(async (value) => {
      const entry: LastGoodEntry<T> = { value, fetchedAt: new Date(now()).toISOString() };
      keys.add(key);
      await opts.store.set(key, entry, ttlSec);
      return entry;
    });
    const slot = { key, promise };
    inflight = slot;
    const done = () => {
      if (inflight === slot) inflight = null;
    };
    promise.then(done, done);
    return promise;
  }

  return {
    async get(key, loader, mode = "swr") {
      // fresh skips the cache read, runs the query, and rewrites the cache on success.
      // The previous payload is read only after that query fails.
      if (mode === "fresh") {
        try {
          const entry = await load(key, loader);
          return { value: entry.value, fetchedAt: entry.fetchedAt, stale: false, cached: false, ageMs: 0, refreshError: false };
        } catch (error) {
          const cached = await opts.store.get<LastGoodEntry<T>>(key);
          if (cached) {
            const age = ageOf(cached);
            return { value: cached.value, fetchedAt: cached.fetchedAt, stale: true, cached: true, ageMs: age, refreshError: true };
          }
          throw error;
        }
      }
      const cached = await opts.store.get<LastGoodEntry<T>>(key);
      const age = cached ? ageOf(cached) : Number.POSITIVE_INFINITY;
      if (mode === "swr" && cached && age < opts.freshMs) {
        return { value: cached.value, fetchedAt: cached.fetchedAt, stale: false, cached: true, ageMs: age, refreshError: false };
      }
      if (mode === "swr" && cached) {
        const pending = load(key, loader).catch((error) => opts.onRefreshError?.(error));
        hold(pending);
        return { value: cached.value, fetchedAt: cached.fetchedAt, stale: true, cached: true, ageMs: age, refreshError: false };
      }
      try {
        const entry = await load(key, loader);
        return { value: entry.value, fetchedAt: entry.fetchedAt, stale: false, cached: false, ageMs: 0, refreshError: false };
      } catch (error) {
        if (cached) return { value: cached.value, fetchedAt: cached.fetchedAt, stale: true, cached: true, ageMs: age, refreshError: false };
        throw error;
      }
    },
    async clear() {
      inflight = null;
      const pending = [...keys].map((key) => opts.store.delete(key));
      keys.clear();
      await Promise.all(pending);
    },
  };
}
