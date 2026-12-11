import { NextResponse } from "next/server";
import { query } from "@/lib/db";
import {
  buildDayByDay,
  buildSourceWeeks,
  weekStartOf,
  addDays,
  buildWeeklyCohorts,
  chicagoToday,
  averageStartOf,
  INBOUND_TZ,
  WEBSITE_LABELS,
  type DailyCohortRow,
  type DailyCrmRow,
  type SourceCountRow,
  type InboundWeeklyResponse,
} from "@/lib/inbound-sales-weekly";

export const dynamic = "force-dynamic";
export const revalidate = 0;
export const fetchCache = "force-no-store";

/*
 * /inbound-sales weekly API. READ-ONLY: both statements are plain SELECTs. No JobNimbus-synced table is written.
 * Returns daily/weekly aggregate counts only: no homeowner names, phone numbers, emails or addresses.
 *
 *  1. crm: public.jobs created per Chicago day, raw (no spam filter) so it matches the Dec 7 historical review
 *     (same weekly totals as the previous 49-bucket chart and the audit). Website-label subset = WEBSITE_LABELS on source_name.
 *  2. cohorts: metrics.v_sales_funnel_jobs (spam/storm-alert excluded) grouped by creation day. booked = appt_set_strict
 *     (strict booked rate, Jack's choice Dec 11). Leads/sold are
 *     PROXIES until Sales Metrics Manager's audit confirms the exact lead and sold definitions: swap the SQL here.
 */
const FROM_DAY_PARAM = "$1::date";
const CRM_SQL = `
  SELECT to_char(d, 'YYYY-MM-DD') AS day, count(*)::int AS "all", (count(*) FILTER (WHERE source_name = ANY($2::text[])))::int AS website
  FROM (SELECT (to_timestamp(jn_date_created) AT TIME ZONE '${INBOUND_TZ}')::date AS d, source_name FROM public.jobs WHERE jn_date_created IS NOT NULL) j
  WHERE d >= ${FROM_DAY_PARAM}
  GROUP BY 1 ORDER BY 1`;
const COHORT_SQL = `
  SELECT to_char(created_ct, 'YYYY-MM-DD') AS day, count(*)::int AS leads,
         (count(*) FILTER (WHERE appt_set_strict))::int AS booked, (count(*) FILTER (WHERE sold))::int AS sold
  FROM metrics.v_sales_funnel_jobs
  WHERE created_ct >= ${FROM_DAY_PARAM}
  GROUP BY 1 ORDER BY 1`;

// Source mix: same labels as the Dec 7 review (blank = Unknown). $1 = average start, $2 = last Monday, $3 = this Monday.
const SOURCE_SQL = `
  SELECT COALESCE(NULLIF(btrim(source_name), ''), 'Unknown') AS label,
         (count(*) FILTER (WHERE d >= $2::date AND d < $3::date))::int AS last_week,
         (count(*) FILTER (WHERE d >= $3::date))::int AS this_week,
         (count(*) FILTER (WHERE d < $3::date))::int AS window_total
  FROM (SELECT (to_timestamp(jn_date_created) AT TIME ZONE '${INBOUND_TZ}')::date AS d, source_name FROM public.jobs WHERE jn_date_created IS NOT NULL) j
  WHERE d >= $1::date
  GROUP BY 1`;

export async function GET() {
  try {
    const today = chicagoToday();
    const from = averageStartOf(today);
    const thisMonday = weekStartOf(today);
    const [crm, cohort, sources] = await Promise.all([
      query<DailyCrmRow>(CRM_SQL, [from, [...WEBSITE_LABELS]]),
      query<DailyCohortRow>(COHORT_SQL, [from]),
      query<SourceCountRow>(SOURCE_SQL, [from, addDays(thisMonday, -7), thisMonday]),
    ]);
    const body: InboundWeeklyResponse = {
      generatedAt: new Date().toISOString(),
      timeZone: INBOUND_TZ,
      crm: buildDayByDay(crm, today),
      cohorts: buildWeeklyCohorts(cohort, today),
      sources: buildSourceWeeks(sources),
    };
    return NextResponse.json(body, { headers: { "Cache-Control": "private, no-store" } });
  } catch (error) {
    console.error("[inbound-sales/weekly]", error instanceof Error ? error.message : error);
    return NextResponse.json({ error: "Could not load weekly inbound data" }, { status: 500 });
  }
}
