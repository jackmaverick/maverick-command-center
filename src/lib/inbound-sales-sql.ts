// SQL shared by /api/inbound-sales/weekly and /api/inbound-sales/monthly so both pages use ONE definition.
// READ-ONLY: plain SELECTs only. Aggregates only: no names, numbers, emails or addresses leave the database.

const FROM_DAY_PARAM = "$1::date";
export const COHORT_SQL = `
  SELECT to_char(created_ct, 'YYYY-MM-DD') AS day, count(*)::int AS leads,
         (count(*) FILTER (WHERE appt_set_strict))::int AS booked, (count(*) FILTER (WHERE sold))::int AS sold,
         (count(*) FILTER (WHERE source_name = ANY($2::text[])))::int AS website
  FROM metrics.v_sales_funnel_jobs
  WHERE created_ct >= ${FROM_DAY_PARAM}
  GROUP BY 1 ORDER BY 1`;

/*
 * Liz's customer-facing calls (Quo user USxBB3hvYn on her own line and Maverick Main). $1 = first day to read.
 * Conversation rule = CSR_LIZ_SCORECARD: customer 15+ words or 2+ turns after Liz speaks, never a voicemail.
 * Note: words are split on whitespace ('\\s+' in this template). The first weekly version had '\s+' here, which a JS template
 * turns into 's+' (splitting on the letter s); fixed when the monthly tab shared this SQL.
 */
const LIZ_CLASSIFIED_CTE = `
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
         (c.started_at AT TIME ZONE 'America/Chicago')::date AS day_ct,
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
         COALESCE(array_length(regexp_split_to_array(btrim(e->>'content'), '\\s+'), 1), 0) AS words,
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
  SELECT k.week_ct, k.day_ct, k.direction, k.status, k.is_voicemail,
         ((COALESCE(ca.cust_words, 0) >= 15 OR COALESCE(ca.cust_turns, 0) >= 2)
           AND NOT k.is_voicemail
           AND NOT (COALESCE(ca.post_cust, '') ~* '(leave (a |your |me )?(a )?message|voicemail|voice mail|after the (tone|beep)|mailbox is full|not available|can.?t (come to the phone|take your call)|forwarded to voice|the (number|person) you have (dialed|called)|not in service|has been disconnected|is no longer in service|please try again later)'
                    AND COALESCE(ca.cust_words, 0) < 40)) AS is_conversation
  FROM cust k LEFT JOIN cust_after ca ON ca.id = k.id
)
`;

export const LIZ_CALLS_WEEKLY_SQL = LIZ_CLASSIFIED_CTE + `
SELECT to_char(week_ct, 'YYYY-MM-DD') AS week_start,
       (count(*) FILTER (WHERE direction = 'outbound'))::int AS outbound,
       (count(*) FILTER (WHERE direction = 'outbound' AND is_conversation))::int AS outbound_conversations,
       (count(*) FILTER (WHERE direction = 'inbound' AND status = 'completed' AND NOT is_voicemail))::int AS inbound_answered
FROM classified
GROUP BY 1 ORDER BY 1`;

export const LIZ_CALLS_DAILY_SQL = LIZ_CLASSIFIED_CTE + `
SELECT to_char(day_ct, 'YYYY-MM-DD') AS day,
       (count(*) FILTER (WHERE direction = 'outbound'))::int AS outbound,
       (count(*) FILTER (WHERE direction = 'outbound' AND is_conversation))::int AS outbound_conversations,
       (count(*) FILTER (WHERE direction = 'inbound' AND status = 'completed' AND NOT is_voicemail))::int AS inbound_answered
FROM classified
GROUP BY 1 ORDER BY 1`;

// Lead sources by Chicago creation month from the same spam/storm-alert-filtered view as the leads KPI.
// $1 = first month start to read. Counts only.
export const SOURCE_MONTHLY_SQL = `
  SELECT to_char(date_trunc('month', created_ct), 'YYYY-MM-DD') AS month_start,
         COALESCE(NULLIF(btrim(source_name), ''), 'Unknown') AS label,
         count(*)::int AS n
  FROM metrics.v_sales_funnel_jobs
  WHERE created_ct >= $1::date
  GROUP BY 1, 2`;

/*
 * Speed to appointment (Sales Metrics Manager's SPEED_TO_APPT_UI_SPEC): team and Liz rows for the current week + 7 prior.
 * $1 = first Monday to read (current Monday - 49 days, CT). Aggregate counts only. Numerics are cast to float8 so pg sends numbers,
 * and dates are formatted in SQL so pg does not send Date objects. About 1 s.
 */
export const SPEED_TO_APPT_WEEKLY_SQL = `
  SELECT to_char(week_start, 'YYYY-MM-DD') AS week_start, to_char(week_end, 'YYYY-MM-DD') AS week_end, is_current_week, scope,
         leads::int, booked::int, booked_pct::float8, median_hours_to_book::float8, avg_hours_to_book::float8,
         booked_within_1h::int, booked_within_24h::int, booked_within_48h::int,
         pct_within_1h::float8, pct_within_24h::float8, pct_within_48h::float8,
         leads_aged_1h::int, leads_aged_24h::int, leads_aged_48h::int,
         pct_within_1h_aged::float8, pct_within_24h_aged::float8, pct_within_48h_aged::float8,
         appts_with_start::int, median_days_to_appt::float8, avg_days_to_appt::float8,
         booked_before_lead::int, appt_start_missing::int, appt_start_before_lead::int
  FROM metrics.v_csr_speed_to_appt_weekly
  WHERE week_start >= $1::date AND scope IN ('team', 'liz')
  ORDER BY week_start, scope`;
