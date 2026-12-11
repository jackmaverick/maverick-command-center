import { NextResponse } from "next/server";
import { query } from "@/lib/db";
import {
  buildDayByDay,
  buildLizCalls,
  LIZ_START_WEEK,
  buildSourceWeeks,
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
 *  2. sources: raw public.jobs source labels (unfiltered, like the Dec 7 review).
 *  3. lizCalls: public.calls answered/placed by Liz's Quo user on her own line and Maverick Main, customer-facing only:
 *     every Maverick Quo number, team members (JobNimbus/Quo users and their Quo contacts), and every JobNimbus
 *     subcontractor or supplier contact (plus Quo contacts tagged crew/roofer/supplier/etc.) are excluded dynamically.
 *     Conversation rule = CSR_LIZ_SCORECARD (customer 15+ words or 2+ turns after Liz speaks, never a voicemail).
 */
const FROM_DAY_PARAM = "$1::date";
const COHORT_SQL = `
  SELECT to_char(created_ct, 'YYYY-MM-DD') AS day, count(*)::int AS leads,
         (count(*) FILTER (WHERE appt_set_strict))::int AS booked, (count(*) FILTER (WHERE sold))::int AS sold,
         (count(*) FILTER (WHERE source_name = ANY($2::text[])))::int AS website
  FROM metrics.v_sales_funnel_jobs
  WHERE created_ct >= ${FROM_DAY_PARAM}
  GROUP BY 1 ORDER BY 1`;

// $1 = first Monday to read. Liz's Quo user USxBB3hvYn; lines PNLPfOQFC6 (Liz) and PN9crfj67P (Maverick Main).
const LIZ_CALLS_SQL = `
WITH team_names AS (
  SELECT lower(btrim(name)) AS n FROM public.jobnimbus_users WHERE NULLIF(btrim(name), '') IS NOT NULL
  UNION SELECT lower(btrim(name)) FROM public.openphone_users WHERE NULLIF(btrim(name), '') IS NOT NULL
  UNION SELECT unnest(ARRAY['brenty blake', 'maverick admin', 'mia', 'chester', 'liz zick'])
),
excluded AS (
  SELECT right(regexp_replace(phone_number, '\\D', '', 'g'), 10) AS p FROM public.openphone_phone_numbers WHERE phone_number IS NOT NULL
  UNION SELECT right(regexp_replace(openphone_number, '\\D', '', 'g'), 10) FROM public.jobnimbus_users WHERE openphone_number IS NOT NULL
  UNION SELECT right(regexp_replace(x, '\\D', '', 'g'), 10)
    FROM public.contacts c CROSS JOIN LATERAL unnest(ARRAY[c.mobile_phone, c.home_phone, c.work_phone]) AS x
    WHERE c.deleted_at IS NULL AND x IS NOT NULL
      AND (c.is_sub_contractor OR c.is_user OR c.record_type_name IN ('Subcontractor', 'Supplier'))
  UNION SELECT right(regexp_replace(e->>'value', '\\D', '', 'g'), 10)
    FROM public.openphone_contacts o
    CROSS JOIN LATERAL jsonb_array_elements(CASE WHEN jsonb_typeof(o.phone_numbers) = 'array' THEN o.phone_numbers ELSE '[]'::jsonb END) AS e
    WHERE o.deleted_at IS NULL AND (
      lower(btrim(concat_ws(' ', NULLIF(btrim(o.first_name), ''), NULLIF(btrim(o.last_name), '')))) IN (SELECT n FROM team_names)
      OR concat_ws(' ', o.first_name, o.last_name) ~* 'maverick'
      OR o.role ~* '(maverick|foreman|crew|roofer|subcontract|supplier|vendor|production manager|warehouse|shingle rep|gutter)'
      OR o.company ~* '(supply|supplier|lumber)'
    )
),
calls AS (
  SELECT c.openphone_call_id AS id, c.direction, c.status, COALESCE(c.is_voicemail, false) AS is_voicemail, c.transcript_dialogue AS td,
         date_trunc('week', c.started_at AT TIME ZONE 'America/Chicago')::date AS week_ct,
         right(regexp_replace(CASE WHEN c.direction = 'outbound' THEN c.to_number ELSE c.from_number END, '\\D', '', 'g'), 10) AS cp
  FROM public.calls c
  WHERE c.deleted_at IS NULL
    AND c.openphone_user_id = 'USxBB3hvYn'
    AND c.phone_number_id IN ('PNLPfOQFC6', 'PN9crfj67P')
    AND c.started_at >= ($1::date::timestamp AT TIME ZONE 'America/Chicago')
),
cust AS (
  SELECT * FROM calls WHERE length(cp) = 10 AND cp NOT IN (SELECT p FROM excluded WHERE p IS NOT NULL)
),
turns AS (
  SELECT k.id, (e->>'start')::numeric AS st, e->>'content' AS content,
         COALESCE(array_length(regexp_split_to_array(btrim(e->>'content'), '\s+'), 1), 0) AS words,
         (e->>'speaker' LIKE '+%' OR e->>'speaker' = k.cp) AS is_cust
  FROM cust k CROSS JOIN LATERAL jsonb_array_elements(CASE WHEN jsonb_typeof(k.td) = 'array' THEN k.td ELSE '[]'::jsonb END) AS e
  WHERE k.direction = 'outbound'
),
agent_first AS (SELECT id, min(st) AS agent_start FROM turns WHERE NOT is_cust GROUP BY 1),
cust_after AS (
  SELECT t.id, count(*) AS cust_turns, COALESCE(sum(t.words), 0) AS cust_words, string_agg(t.content, ' ' ORDER BY t.st) AS post_cust
  FROM turns t JOIN agent_first af USING (id)
  WHERE t.is_cust AND t.st >= af.agent_start
  GROUP BY 1
),
classified AS (
  SELECT k.week_ct, k.direction, k.status, k.is_voicemail,
         ((COALESCE(ca.cust_words, 0) >= 15 OR COALESCE(ca.cust_turns, 0) >= 2)
           AND NOT k.is_voicemail
           AND NOT (COALESCE(ca.post_cust, '') ~* '(leave (a |your |me )?(a )?message|voicemail|voice mail|after the (tone|beep)|mailbox is full|not available|can.?t (come to the phone|take your call)|forwarded to voice|the (number|person) you have (dialed|called)|not in service|has been disconnected|is no longer in service|please try again later)'
                    AND COALESCE(ca.cust_words, 0) < 40)) AS is_conversation
  FROM cust k LEFT JOIN cust_after ca ON ca.id = k.id
)
SELECT to_char(week_ct, 'YYYY-MM-DD') AS week_start,
       (count(*) FILTER (WHERE direction = 'outbound'))::int AS outbound,
       (count(*) FILTER (WHERE direction = 'outbound' AND is_conversation))::int AS outbound_conversations,
       (count(*) FILTER (WHERE direction = 'inbound' AND status = 'completed' AND NOT is_voicemail))::int AS inbound_answered
FROM classified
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
    const lizFrom = [from, LIZ_START_WEEK].sort()[1];
    const [cohort, sources, lizRows] = await Promise.all([
      query<DailyCohortRow>(COHORT_SQL, [from, [...WEBSITE_LABELS]]),
      query<SourceCountRow>(SOURCE_SQL, [from, addDays(thisMonday, -7), thisMonday]),
      query<LizCallRow>(LIZ_CALLS_SQL, [lizFrom]),
    ]);
    const body: InboundWeeklyResponse = {
      generatedAt: new Date().toISOString(),
      timeZone: INBOUND_TZ,
      crm: buildDayByDay(cohort.map((r) => ({ day: r.day, all: r.leads, website: r.website ?? 0 })), today),
      cohorts: buildWeeklyCohorts(cohort, today),
      sources: buildSourceWeeks(sources),
      lizCalls: buildLizCalls(lizRows, today),
    };
    return NextResponse.json(body, { headers: { "Cache-Control": "private, no-store" } });
  } catch (error) {
    console.error("[inbound-sales/weekly]", error instanceof Error ? error.message : error);
    return NextResponse.json({ error: "Could not load weekly inbound data" }, { status: 500 });
  }
}
