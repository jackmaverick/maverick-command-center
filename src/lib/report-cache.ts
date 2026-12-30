import { getCache } from "@vercel/functions";
import type { NextRequest } from "next/server";
import {
  LAST_GOOD_TTL_SEC,
  createLastGoodCache,
  createMemoryLastGoodStore,
  type LastGoodCache,
  type LastGoodMode,
  type LastGoodResult,
  type LastGoodStore,
} from "@/lib/last-good-cache";
import { createRuntimeLastGoodStore } from "@/lib/runtime-cache-store";
import { APP_TIME_ZONE } from "@/lib/dates";
import { formatInTimeZone } from "date-fns-tz";

// Only identical, organization-wide default reports behind the session proxy.
// Never key on cookies or persist authenticated responses in a public CDN.
const reports = getCache({ namespace: "mcc-default-reports" });
const pending = new Map<string, Promise<string>>();
const day = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Chicago" });

/**
 * Fresh window for sales/NSLI/conversions last-good cache (~60s).
 * Snapshots refresh every 10 minutes; keep app cache short so it does not
 * stack much extra delay on top of that cadence.
 */
export const REPORT_CACHE_FRESH_MS = 60 * 1000;

/**
 * Bump when a cached sales payload shape or query semantics change so stale
 * entries from a prior deploy are not served under the new contract.
 * sales-v3 = pre-calculated mv_* snapshots + data-age fields.
 */
export const SALES_REPORT_SCHEMA_VERSION = "sales-v3";

function reportKey(path: string) {
  return [process.env.VERCEL_DEPLOYMENT_ID ?? "local", day.format(Date.now()), path].join(":");
}

export async function invalidateReport(path: string) {
  const key = reportKey(path);
  await pending.get(key)?.catch(() => undefined);
  await reports.delete(key).catch(() => undefined);
}

export function cachedReport(
  paths: string[], seconds: number, load: (request: NextRequest) => Promise<Response>,
) {
  return async function GET(request: NextRequest) {
    const { pathname, search } = new URL(request.url);
    const path = pathname + search;
    if (!paths.includes(path)) {
      return load(request);
    }
    const key = reportKey(path);
    let source = "shared";
    let task = pending.get(key);
    if (!task) {
      task = (async () => {
        const hit = await reports.get(key).catch(() => null);
        if (typeof hit === "string") {
          source = "hit";
          return hit;
        }
        source = "miss";
        const response = await load(request);
        if (!response.ok) throw response;
        const body = await response.text();
        if (Buffer.byteLength(body) < 1_500_000 && !response.headers.has("X-Partial-Data")) {
          await reports.set(key, body, { ttl: seconds }).catch(() => undefined);
        }
        return body;
      })().finally(() => pending.delete(key));
      pending.set(key, task);
    }
    try {
      const body = await task;
      return new Response(body, { headers: {
        "Content-Type": "application/json", "Cache-Control": "private, no-store",
        "X-Report-Cache": source,
      } });
    } catch (error) {
      if (error instanceof Response) return error.clone();
      throw error;
    }
  };
}

/** Chicago calendar date used in sales report keys (midnight CT rollover). */
export function chicagoReportDate(now = new Date()): string {
  return formatInTimeZone(now, APP_TIME_ZONE, "yyyy-MM-dd");
}

/**
 * Stable last-good key for /api/sales family routes.
 * Includes period, filters, exclude_warranty, CT date, and schema version.
 */
export function salesReportCacheKey(parts: {
  route: string;
  period?: string;
  filters?: Record<string, string | boolean | null | undefined>;
  excludeWarranty?: boolean;
  schemaVersion?: string;
  now?: Date;
}): string {
  const filters = parts.filters ?? {};
  const filterPart = Object.keys(filters)
    .sort()
    .map((k) => `${k}=${filters[k] ?? ""}`)
    .join("&");
  return [
    parts.schemaVersion ?? SALES_REPORT_SCHEMA_VERSION,
    parts.route,
    parts.period ?? "",
    filterPart,
    `ew=${parts.excludeWarranty === true}`,
    chicagoReportDate(parts.now),
  ].join("|");
}

let reportsLastGoodStore: LastGoodStore | null = null;

/** Shared Runtime Cache store for sales/NSLI/conversions (same namespace as cachedReport). */
export function getReportsLastGoodStore(): LastGoodStore {
  if (!reportsLastGoodStore) {
    // Prefer the same regional Runtime Cache namespace as cachedReport.
    // Fall back to an in-memory store when getCache is unavailable (unit tests).
    try {
      reportsLastGoodStore = createRuntimeLastGoodStore(
        getCache({ namespace: "mcc-default-reports" }),
      );
    } catch {
      reportsLastGoodStore = createMemoryLastGoodStore();
    }
  }
  return reportsLastGoodStore;
}

/** Test-only: replace the shared store. */
export function setReportsLastGoodStoreForTests(store: LastGoodStore | null) {
  reportsLastGoodStore = store;
}

const reportCaches = new Map<string, LastGoodCache<unknown>>();

/**
 * Last-good SWR cache for a report family. Fresh for ~60s; afterwards
 * serves the last good payload immediately and refreshes in the background.
 * Never stores a thrown error or overwrites good data with a failed refresh.
 */
export function getReportLastGoodCache<T>(
  family: string,
  opts?: { freshMs?: number; onRefreshError?: (error: unknown) => void },
): LastGoodCache<T> {
  const existing = reportCaches.get(family);
  if (existing) return existing as LastGoodCache<T>;
  const cache = createLastGoodCache<T>({
    store: getReportsLastGoodStore(),
    freshMs: opts?.freshMs ?? REPORT_CACHE_FRESH_MS,
    ttlSec: LAST_GOOD_TTL_SEC,
    onRefreshError: opts?.onRefreshError,
  });
  reportCaches.set(family, cache as LastGoodCache<unknown>);
  return cache;
}

/** Clear in-process cache registry (tests). */
export function clearReportLastGoodCachesForTests() {
  reportCaches.clear();
}

export type { LastGoodMode, LastGoodResult };
