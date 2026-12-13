// Tiny in-memory TTL cache with single-flight loading, for read-only dashboard API routes.
// One Vercel instance serves many requests, so a slow cold query (about 12 s for the CSR views) is paid once per TTL, not per page view.

export type TtlCache<T> = {
  /** Fresh cached value, or runs `loader` once even if many callers ask at the same time. If the load fails, a stale value (up to maxStaleMs old) is served instead. */
  get(key: string, loader: () => Promise<T>): Promise<{ value: T; cached: boolean; stale: boolean; ageMs: number }>;
  clear(): void;
};

export function createTtlCache<T>(opts: { ttlMs: number; maxStaleMs?: number; now?: () => number }): TtlCache<T> {
  const now = opts.now ?? Date.now;
  const maxStaleMs = opts.maxStaleMs ?? opts.ttlMs * 6;
  let entry: { key: string; value: T; at: number } | null = null;
  let inflight: { key: string; promise: Promise<T> } | null = null;
  return {
    async get(key, loader) {
      if (entry && entry.key === key && now() - entry.at < opts.ttlMs) return { value: entry.value, cached: true, stale: false, ageMs: now() - entry.at };
      if (!inflight || inflight.key !== key) {
        const promise = loader().then((value) => {
          entry = { key, value, at: now() };
          return value;
        });
        const slot = { key, promise };
        inflight = slot;
        const done = () => { if (inflight === slot) inflight = null; };
        promise.then(done, done);
      }
      try {
        const value = await inflight.promise;
        return { value, cached: false, stale: false, ageMs: 0 };
      } catch (error) {
        if (entry && entry.key === key && now() - entry.at < maxStaleMs) return { value: entry.value, cached: true, stale: true, ageMs: now() - entry.at };
        throw error;
      }
    },
    clear() {
      entry = null;
      inflight = null;
    },
  };
}
