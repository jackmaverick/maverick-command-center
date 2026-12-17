import { queryReadOnly } from "@/lib/db";
import { COHORT_SQL, LIZ_CALLS_DAILY_SQL, SOURCE_MONTHLY_SQL } from "@/lib/inbound-sales-sql";
import { LAST_GOOD_TTL_SEC, createLastGoodCache, type LastGoodMode, type LastGoodResult } from "@/lib/last-good-cache";
import { buildMonthlyResponse, buildWindows, LIZ_START_DAY, type DailyCallRow, type InboundMonthlyResponse, type MonthSourceRow } from "@/lib/inbound-sales-monthly";
import { chicagoToday, WEBSITE_LABELS, type DailyCohortRow } from "@/lib/inbound-sales-weekly";
import { WEEKLY_CACHE_TTL_MS } from "@/lib/inbound-sales-weekly-api";
import { inboundLastGoodStore } from "@/lib/runtime-cache-store";

/**
 * /monthly-pace loader. READ-ONLY: each statement is a plain SELECT inside a READ ONLY transaction.
 * Same definitions as the weekly scorecard. Aggregate counts only.
 */
export async function loadMonthly(today: string = chicagoToday()): Promise<InboundMonthlyResponse> {
  const w = buildWindows(today);
  const lizFrom = [w.queryFrom, LIZ_START_DAY].sort()[1];
  const [cohorts, calls, sources] = await Promise.all([
    queryReadOnly<DailyCohortRow>(COHORT_SQL, [w.queryFrom, [...WEBSITE_LABELS]], 25000),
    queryReadOnly<DailyCallRow>(LIZ_CALLS_DAILY_SQL, [lizFrom], 25000),
    queryReadOnly<MonthSourceRow>(SOURCE_MONTHLY_SQL, [w.queryFrom], 25000),
  ]);
  return buildMonthlyResponse({ today, cohorts, calls, sources, generatedAt: new Date().toISOString() });
}

const monthlyCache = createLastGoodCache<InboundMonthlyResponse>({
  store: inboundLastGoodStore(),
  freshMs: WEEKLY_CACHE_TTL_MS,
  ttlSec: LAST_GOOD_TTL_SEC,
  onRefreshError: (error) => console.error("[inbound-sales/monthly] refresh", error instanceof Error ? error.message : error),
});

export function getMonthlyCached(today: string = chicagoToday(), loader: (today: string) => Promise<InboundMonthlyResponse> = loadMonthly, mode: LastGoodMode = "swr"): Promise<LastGoodResult<InboundMonthlyResponse>> {
  return monthlyCache.get(`monthly:${today}`, () => loader(today), mode);
}

export function refreshMonthly(today: string = chicagoToday(), loader: (today: string) => Promise<InboundMonthlyResponse> = loadMonthly): Promise<LastGoodResult<InboundMonthlyResponse>> {
  return monthlyCache.get(`monthly:${today}`, () => loader(today), "refresh");
}

export function clearMonthlyCache(): void {
  monthlyCache.clear();
}
