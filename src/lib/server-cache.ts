/**
 * Lightweight in-process TTL cache with in-flight promise deduplication.
 *
 * Works within a single warm serverless instance.  Cold starts always
 * bypass the cache, but concurrent requests hitting the same warm instance
 * within a TTL window share one upstream query instead of hammering Postgres.
 *
 * Usage:
 *   const result = await withServerCache("my-key", 5 * 60_000, () => expensiveQuery());
 */

type CacheEntry<T> = {
  value: T;
  expiry: number;
};

const CACHE = new Map<string, CacheEntry<unknown>>();
const IN_FLIGHT = new Map<string, Promise<unknown>>();

/** Default TTL: 5 minutes in milliseconds. */
export const DEFAULT_TTL_MS = 5 * 60_000;

/**
 * Returns a cached value when fresh, or calls `fn` and caches its result.
 * Concurrent callers with the same key share one in-flight promise.
 */
export async function withServerCache<T>(
  key: string,
  ttlMs: number,
  fn: () => Promise<T>,
): Promise<T> {
  const now = Date.now();

  // Fresh cache hit
  const cached = CACHE.get(key) as CacheEntry<T> | undefined;
  if (cached && cached.expiry > now) {
    return cached.value;
  }

  // In-flight deduplication — another concurrent request is already fetching
  const inflight = IN_FLIGHT.get(key) as Promise<T> | undefined;
  if (inflight) return inflight;

  const promise = fn()
    .then((val) => {
      CACHE.set(key, { value: val, expiry: now + ttlMs });
      IN_FLIGHT.delete(key);
      return val;
    })
    .catch((err: unknown) => {
      IN_FLIGHT.delete(key);
      throw err;
    });

  IN_FLIGHT.set(key, promise as Promise<unknown>);
  return promise;
}

/** Explicitly evict a key (e.g. after a mutation). */
export function evictServerCache(key: string): void {
  CACHE.delete(key);
  // Don't cancel in-flight — let it resolve into the new value.
}

/** Evict all keys whose prefix matches a string. */
export function evictServerCacheByPrefix(prefix: string): void {
  for (const key of CACHE.keys()) {
    if (key.startsWith(prefix)) CACHE.delete(key);
  }
}
