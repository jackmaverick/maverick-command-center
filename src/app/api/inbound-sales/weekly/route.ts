import { NextResponse } from "next/server";
import { query } from "@/lib/db";
import { COHORT_SQL, LIZ_CALLS_WEEKLY_SQL } from "@/lib/inbound-sales-sql";
import {
  buildDayByDay,
  buildLizCalls,
  LIZ_START_WEEK,
  buildSourceDistribution,
  weekStartOf,
  addDays,
  buildWeeklyCohorts,
  chicagoToday,
  averageStartOf,
  INBOUND_TZ,
  WEBSITE_LABELS,
  type DailyCohortRow,
  type LizCallRow,
  type SourceCountRow,
  type InboundWeeklyResponse,
} from "@/lib/inbound-sales-weekly";

export const dynamic = "force-dynamic";
export const revalidate = 0;
export const fetchCache = "force-no-store";

/*
 * /inbound-sales weekly API. READ-ONLY: every statement is a plain SELECT. No JobNimbus-synced table is written.
 * Returns daily/weekly aggregate counts only: no homeowner names, phone numbers, emails or addresses.
 *
 *  1. cohorts (also feeds the day-by-day CRM chart): metrics.v_sales_funnel_jobs (spam and storm-alert prospects
 *     excluded) grouped by Chicago creation day. This is the basis of Sales Metrics Manager's audit (13-week avg 20.4/wk).
 *     booked = appt_set_strict (strict booked rate, Jack's choice Dec 11). Website-label subset = WEBSITE_LABELS.
 *  2. sources: this week's and last week's lead sources from the same clean view (only sources with leads).
 *  3. lizCalls: public.calls answered/placed by Liz's Quo user on her own line and Maverick Main, customer-facing only:
 *     every Maverick Quo number, team members (JobNimbus/Quo users and their Quo contacts), and every JobNimbus
 *     subcontractor or supplier contact (plus Quo contacts tagged crew/roofer/supplier/etc.) are excluded dynamically.
 *     Conversation rule = CSR_LIZ_SCORECARD (customer 15+ words or 2+ turns after Liz speaks, never a voicemail).
 */
// Lead sources for this week and last week, on the clean cohort basis (blank = Unknown). $1 = last Monday, $2 = this Monday.
const SOURCE_SQL = `
  SELECT COALESCE(NULLIF(btrim(source_name), ''), 'Unknown') AS label,
         (count(*) FILTER (WHERE created_ct < $2::date))::int AS last_week,
         (count(*) FILTER (WHERE created_ct >= $2::date))::int AS this_week
  FROM metrics.v_sales_funnel_jobs
  WHERE created_ct >= $1::date
  GROUP BY 1`;

export async function GET() {
  try {
    const today = chicagoToday();
    const from = averageStartOf(today);
    const thisMonday = weekStartOf(today);
    const lizFrom = [from, LIZ_START_WEEK].sort()[1];
    const [cohort, sources, lizRows] = await Promise.all([
      query<DailyCohortRow>(COHORT_SQL, [from, [...WEBSITE_LABELS]]),
      query<SourceCountRow>(SOURCE_SQL, [addDays(thisMonday, -7), thisMonday]),
      query<LizCallRow>(LIZ_CALLS_WEEKLY_SQL, [lizFrom]),
    ]);
    const body: InboundWeeklyResponse = {
      generatedAt: new Date().toISOString(),
      timeZone: INBOUND_TZ,
      crm: buildDayByDay(cohort.map((r) => ({ day: r.day, all: r.leads, website: r.website ?? 0 })), today),
      cohorts: buildWeeklyCohorts(cohort, today),
      sources: buildSourceDistribution(sources),
      lizCalls: buildLizCalls(lizRows, today),
    };
    return NextResponse.json(body, { headers: { "Cache-Control": "private, no-store" } });
  } catch (error) {
    console.error("[inbound-sales/weekly]", error instanceof Error ? error.message : error);
    return NextResponse.json({ error: "Could not load weekly inbound data" }, { status: 500 });
  }
}
