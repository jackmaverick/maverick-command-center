import { getCache, type RuntimeCache } from "@vercel/functions";
import { createMemoryLastGoodStore, type LastGoodStore } from "./last-good-cache";

/**
 * Vercel Runtime Cache (`getCache` from `@vercel/functions`).
 * On Vercel this is the regional cache shared across function instances, outside process memory.
 * The SDK falls back to its own in-memory cache when the runtime cache endpoint is not configured
 * (local dev and tests). A thrown remote read falls back to this process so one cache outage
 * does not turn a successful query into a 500, and a thrown write still keeps the payload locally.
 */
export function createRuntimeLastGoodStore(cache: RuntimeCache = getCache({ namespace: "mcc-inbound" })): LastGoodStore {
  const memory = createMemoryLastGoodStore();
  return {
    async get<T>(key: string): Promise<T | undefined> {
      try {
        const value = await cache.get(key);
        if (value !== null && value !== undefined) return value as T;
        return undefined;
      } catch (error) {
        console.error("[runtime-cache] read failed", error instanceof Error ? error.message : error);
        return memory.get<T>(key);
      }
    },
    async set<T>(key: string, value: T, ttlSeconds: number): Promise<void> {
      try {
        await cache.set(key, value, { ttl: ttlSeconds, name: key });
      } catch (error) {
        console.error("[runtime-cache] write failed", error instanceof Error ? error.message : error);
        await memory.set(key, value, ttlSeconds);
      }
    },
    async delete(key: string): Promise<void> {
      await memory.delete(key);
      try {
        await cache.delete(key);
      } catch (error) {
        console.error("[runtime-cache] delete failed", error instanceof Error ? error.message : error);
      }
    },
  };
}

let shared: LastGoodStore | null = null;

export function inboundLastGoodStore(): LastGoodStore {
  if (!shared) shared = createRuntimeLastGoodStore();
  return shared;
}
