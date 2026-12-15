import { withInboundReadOnly } from "@/lib/inbound-sales-db";
import {
  buildCsrWeekly,
  CSR_AVERAGE_WEEKS,
  CSR_CALLS_SQL,
  CSR_CLEAN_DAILY_SQL,
  CSR_CLEAN_SOURCES_SQL,
  CSR_COACHING_SQL,
  CSR_KPIS_SQL,
  CSR_SPEED_POOLED_SQL,
} from "@/lib/inbound-sales-csr";
import {
  addDays,
  averageStartOf,
  buildDayByDay,
  buildSourceDistribution,
  chicagoToday,
  INBOUND_TZ,
  weekStartOf,
  WEBSITE_LABELS,
  type InboundWeeklyResponse,
  type SourceCountRow,
} from "@/lib/inbound-sales-weekly";
import { SPEED_TO_APPT_WEEKLY_SQL } from "@/lib/inbound-sales-sql";
import { buildSpeedToAppt, SPEED_TO_APPT_TREND_WEEKS } from "@/lib/inbound-sales-speed-to-appt";
import { createTtlCache } from "@/lib/ttl-cache";

/** The CSR views are slow when cold, so the finished response is cached in memory for 5 minutes (keyed by the current Monday, CT). */
export const WEEKLY_CACHE_TTL_MS = 5 * 60 * 1000;
export const weeklyCache = createTtlCache<InboundWeeklyResponse>({ ttlMs: WEEKLY_CACHE_TTL_MS, maxStaleMs: 30 * 60 * 1000 });

/*
 * /inbound-sales weekly API. READ-ONLY: every statement is a plain SELECT inside a READ ONLY transaction.
 * No JobNimbus-synced or platform table is written. Aggregate counts and coaching text only: no homeowner names, phone numbers,
 * emails or addresses (coaching text is also scrubbed of phone numbers and emails).
 *
 *  - metrics.v_csr_weekly_kpis (17 weeks, Mon-Sun Central, resets 00:00 CT Monday): the seven KPI tiles and trend charts.
 *  - metrics.v_csr_calls_weekly: Liz's calls section. metrics.csr_weekly_coaching: latest coaching row.
 *  - metrics.v_csr_speed_to_lead: pooled 13-week median (a median of weekly medians is not the median).
 *  - metrics.v_csr_clean_leads: day-by-day creations and lead sources, same spam/test-cleaned basis as the leads KPI.
 *  - metrics.v_csr_speed_to_appt_weekly: speed to appointment, team + Liz, current week + 7 prior (~1 s).
 */
export async function loadWeekly(today: string = chicagoToday()): Promise<InboundWeeklyResponse> {
  const thisMonday = weekStartOf(today);
  const from = averageStartOf(today);
  const { kpiRows, callRows, coachingRows, speedRows, daily, sources, apptRows } = await withInboundReadOnly(async (read) => ({
    kpiRows: await read(CSR_KPIS_SQL),
    callRows: await read(CSR_CALLS_SQL),
    coachingRows: await read(CSR_COACHING_SQL),
    speedRows: await read<{ median_min: number | null }>(CSR_SPEED_POOLED_SQL, [addDays(thisMonday, -7 * CSR_AVERAGE_WEEKS), thisMonday]),
    daily: await read<{ day: string; leads: number; website: number }>(CSR_CLEAN_DAILY_SQL, [from, [...WEBSITE_LABELS]]),
    sources: await read<SourceCountRow>(CSR_CLEAN_SOURCES_SQL, [addDays(thisMonday, -7), thisMonday]),
    apptRows: await read(SPEED_TO_APPT_WEEKLY_SQL, [addDays(thisMonday, -7 * (SPEED_TO_APPT_TREND_WEEKS - 1))]),
  }));
  return {
    generatedAt: new Date().toISOString(),
    timeZone: INBOUND_TZ,
    crm: buildDayByDay(daily.map((r) => ({ day: r.day, all: r.leads, website: r.website })), today),
    sources: buildSourceDistribution(sources),
    csr: buildCsrWeekly({ kpiRows, callRows, coachingRows, pooledSpeedMedianMin: speedRows[0]?.median_min ?? null }),
    speedToAppt: buildSpeedToAppt(apptRows),
  };
}


/** Cached weekly payload. The key includes the Chicago day, so the cache also rolls over at midnight and on Monday. */
export function getWeeklyCached(today: string = chicagoToday(), loader: (today: string) => Promise<InboundWeeklyResponse> = loadWeekly) {
  return weeklyCache.get(weekStartOf(today) + ":" + today, () => loader(today));
}
