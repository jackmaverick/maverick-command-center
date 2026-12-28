-- 1. Office closures & holidays lookup table (shared by Speed to Lead clock + CSR Days Worked)
CREATE TABLE IF NOT EXISTS metrics.office_closures (
  closure_date date PRIMARY KEY,
  label text NOT NULL,
  kind text NOT NULL CHECK (kind IN ('holiday', 'closure')),
  created_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE metrics.office_closures ENABLE ROW LEVEL SECURITY;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'metrics' AND tablename = 'office_closures' AND policyname = 'office_closures_read'
  ) THEN
    CREATE POLICY office_closures_read ON metrics.office_closures
      FOR SELECT TO authenticated, service_role
      USING (true);
  END IF;
END $$;

GRANT SELECT ON metrics.office_closures TO authenticated, service_role;

INSERT INTO metrics.office_closures (closure_date, label, kind) VALUES
  -- 2026 US holidays & Maverick office closures
  ('2026-01-01', 'New Year''s Day', 'holiday'),
  ('2026-05-25', 'Memorial Day', 'holiday'),
  ('2026-07-03', 'Independence Day (Observed)', 'holiday'),
  ('2026-07-04', 'Independence Day', 'holiday'),
  ('2026-09-07', 'Labor Day', 'holiday'),
  ('2026-11-25', 'Thanksgiving Closure', 'closure'),
  ('2026-11-26', 'Thanksgiving Day', 'holiday'),
  ('2026-11-27', 'Day After Thanksgiving Closure', 'closure'),
  ('2026-12-23', 'Christmas Office Closure', 'closure'),
  ('2026-12-24', 'Christmas Eve Closure', 'closure'),
  ('2026-12-25', 'Christmas Day', 'holiday'),
  ('2026-12-26', 'Christmas Closure', 'closure'),
  ('2026-12-27', 'Christmas Closure', 'closure'),
  ('2026-12-31', 'New Year''s Eve Closure', 'closure'),
  -- 2027 US holidays & Maverick office closures
  ('2027-01-01', 'New Year''s Day', 'holiday'),
  ('2027-05-31', 'Memorial Day', 'holiday'),
  ('2027-07-04', 'Independence Day', 'holiday'),
  ('2027-07-05', 'Independence Day (Observed)', 'holiday'),
  ('2027-09-06', 'Labor Day', 'holiday'),
  ('2027-11-25', 'Thanksgiving Day', 'holiday'),
  ('2027-11-26', 'Day After Thanksgiving Closure', 'closure'),
  ('2027-12-24', 'Christmas Eve Closure', 'closure'),
  ('2027-12-25', 'Christmas Day', 'holiday')
ON CONFLICT (closure_date) DO UPDATE
  SET label = EXCLUDED.label,
      kind = EXCLUDED.kind;

-- 2. Business-hours-only minutes between two timestamps (Mon-Fri 8:00 AM - 6:00 PM America/Chicago, excluding metrics.office_closures)
CREATE OR REPLACE FUNCTION metrics.business_minutes_between(
  start_ts timestamptz,
  end_ts timestamptz
)
RETURNS numeric
LANGUAGE sql
STABLE
SET search_path = metrics, pg_temp
AS $$
  SELECT CASE
    WHEN start_ts IS NULL OR end_ts IS NULL THEN NULL
    WHEN end_ts <= start_ts THEN 0.0
    ELSE COALESCE((
      SELECT round(
        SUM(
          GREATEST(
            0.0,
            EXTRACT(EPOCH FROM (
              LEAST(end_ts, ((d::date + time '18:00:00') AT TIME ZONE 'America/Chicago'))
              - GREATEST(start_ts, ((d::date + time '08:00:00') AT TIME ZONE 'America/Chicago'))
            )) / 60.0
          )
        )::numeric,
        1
      )
      FROM generate_series(
        (start_ts AT TIME ZONE 'America/Chicago')::date::timestamp,
        (end_ts AT TIME ZONE 'America/Chicago')::date::timestamp,
        interval '1 day'
      ) AS d
      WHERE EXTRACT(ISODOW FROM d) BETWEEN 1 AND 5
        AND NOT EXISTS (
          SELECT 1 FROM metrics.office_closures oc
          WHERE oc.closure_date = d::date
        )
    ), 0.0)
  END;
$$;

GRANT EXECUTE ON FUNCTION metrics.business_minutes_between(timestamptz, timestamptz) TO authenticated, service_role;

-- 3. Update metrics.v_csr_speed_to_lead:
--    - Business-hours response_min (Mon-Fri 8am-6pm CT, excluding metrics.office_closures)
--    - Exclude Bob Blake's jobs from Speed to Lead only (kept in company funnel/sales totals)
--    - Exclude unbooked Storm Alert / Hail Alert auto-jobs and unflagged obvious spam/test/solicitor jobs
--    - Preserve all 9 existing columns; append calendar_response_min as column 10
CREATE OR REPLACE VIEW metrics.v_csr_speed_to_lead AS
WITH jobs0 AS (
  SELECT l.job_jnid,
         l.created_at,
         l.week_start,
         l.primary_contact_jnid
  FROM metrics.v_csr_clean_leads l
  JOIN metrics.v_jobs_clean vc ON vc.jnid::text = l.job_jnid::text
  WHERE l.created_at >= (date_trunc('week'::text, now()) - '140 days'::interval)
    -- Exclude Bob Blake's jobs from Speed to Lead only
    AND lower(btrim(COALESCE(vc.sales_rep_name, ''::character varying)::text)) <> 'bob blake'::text
    AND lower(btrim(COALESCE(vc.source_name, ''::character varying)::text)) <> 'bob''s referral'::text
    -- Exclude unbooked Storm Alert / Hail Alert auto-jobs (even if they later left Storm Alert status)
    AND NOT (
      NOT COALESCE(vc.is_signed_or_booked, false)
      AND (
        vc.status_name::text ~* '(storm alert|hail alert)'::text
        OR COALESCE(vc.source_name, ''::character varying)::text ~* '(storm alert|hail alert)'::text
        OR COALESCE(vc.name, ''::character varying)::text ~* '(storm alert|hail alert)'::text
        OR EXISTS (
          SELECT 1
          FROM public.job_stage_history h
          WHERE h.job_id = vc.id
            AND (
              COALESCE(h.from_stage_name, ''::character varying)::text ~* '(storm alert|hail alert)'::text
              OR COALESCE(h.to_stage_name, ''::character varying)::text ~* '(storm alert|hail alert)'::text
            )
        )
      )
    )
    -- Exclude unflagged obvious test / spam / solicitor / fake-form records
    AND NOT (
      NOT COALESCE(vc.is_signed_or_booked, false)
      AND COALESCE(vc.name, ''::character varying)::text ~* '(^|\b)(test|testing|spam|solicitor|telemarketer|do not call|fake)(\b|$)'::text
    )
), jp AS (
  SELECT DISTINCT j_1.job_jnid,
         right(regexp_replace(x.p::text, '\D'::text, ''::text, 'g'::text), 10) AS p10
  FROM jobs0 j_1
  JOIN public.contacts ct ON ct.jnid::text = j_1.primary_contact_jnid::text
  CROSS JOIN LATERAL (
    SELECT unnest(ARRAY[ct.mobile_phone, ct.home_phone, ct.work_phone]) AS p
    UNION ALL
    SELECT cp.phone_number
    FROM public.contact_phone_numbers cp
    WHERE cp.contact_id = ct.id
  ) x
  WHERE length(right(regexp_replace(COALESCE(x.p, ''::character varying)::text, '\D'::text, ''::text, 'g'::text), 10)) = 10
), own AS (
  SELECT right(regexp_replace(openphone_phone_numbers.phone_number::text, '\D'::text, ''::text, 'g'::text), 10) AS p10
  FROM public.openphone_phone_numbers
), inb AS (
  SELECT right(regexp_replace(calls.from_number::text, '\D'::text, ''::text, 'g'::text), 10) AS p10,
         calls.started_at AS ts,
         'call'::text AS typ,
         (calls.status::text = 'completed'::text AND COALESCE(calls.duration_seconds, 0) > 0) AS answered
  FROM public.calls
  WHERE calls.deleted_at IS NULL
    AND calls.direction::text = 'inbound'::text
    AND calls.started_at >= (date_trunc('week'::text, now()) - '154 days'::interval)
  UNION ALL
  SELECT right(regexp_replace(sms_messages.from_number::text, '\D'::text, ''::text, 'g'::text), 10) AS p10,
         sms_messages.sent_at AS ts,
         'sms'::text AS typ,
         false AS answered
  FROM public.sms_messages
  WHERE sms_messages.deleted_at IS NULL
    AND sms_messages.direction::text = 'incoming'::text
    AND sms_messages.sent_at >= (date_trunc('week'::text, now()) - '154 days'::interval)
  UNION ALL
  SELECT right(regexp_replace(answerconnect_calls.phone, '\D'::text, ''::text, 'g'::text), 10) AS p10,
         answerconnect_calls.call_timestamp AS ts,
         'answerconnect'::text AS typ,
         false AS answered
  FROM public.answerconnect_calls
  WHERE answerconnect_calls.call_timestamp >= (date_trunc('week'::text, now()) - '154 days'::interval)
), touch AS (
  SELECT DISTINCT ON (j_1.job_jnid)
         j_1.job_jnid,
         jp.p10,
         i.ts,
         i.typ,
         i.answered
  FROM jobs0 j_1
  JOIN jp ON jp.job_jnid::text = j_1.job_jnid::text
  JOIN inb i ON i.p10 = jp.p10
    AND NOT (i.p10 IN (SELECT own.p10 FROM own))
    AND i.ts >= (j_1.created_at - '7 days'::interval)
    AND i.ts <= (j_1.created_at + '02:00:00'::interval)
  ORDER BY j_1.job_jnid, i.ts
), recv AS MATERIALIZED (
  SELECT lr.job_jnid,
         lr.lead_source,
         lr.received_at,
         lr.received_at_source,
         lr.is_estimated
  FROM public.lead_received_at lr
  WHERE lr.received_at IS NOT NULL
), start0 AS MATERIALIZED (
  SELECT j_1.job_jnid,
         CASE
           WHEN rv.received_at IS NOT NULL AND (t_1.ts IS NULL OR rv.received_at <= t_1.ts) THEN 'recv'::text
           WHEN t_1.ts IS NOT NULL THEN 'touch'::text
           ELSE NULL::text
         END AS start_kind,
         rv.lead_source,
         rv.received_at,
         rv.received_at_source AS recv_source,
         rv.is_estimated AS recv_est,
         t_1.p10 AS touch_p10,
         t_1.ts,
         t_1.typ,
         t_1.answered
  FROM jobs0 j_1
  LEFT JOIN recv rv ON rv.job_jnid = j_1.job_jnid::text
  LEFT JOIN touch t_1 ON t_1.job_jnid::text = j_1.job_jnid::text
), anchors AS MATERIALIZED (
  SELECT s0.job_jnid,
         s0.touch_p10 AS p10,
         s0.ts AS start_ts
  FROM start0 s0
  WHERE s0.start_kind = 'touch'::text
  UNION
  SELECT s0.job_jnid,
         jp.p10,
         s0.received_at AS start_ts
  FROM start0 s0
  JOIN jp ON jp.job_jnid::text = s0.job_jnid::text
  WHERE s0.start_kind = 'recv'::text
), resp AS (
  SELECT a.job_jnid,
         min(o.sent_at) AS first_out
  FROM anchors a
  JOIN metrics.v_homeowner_outbound_ct o
    ON o.recipient_key = a.p10
   AND o.sent_at >= a.start_ts
   AND o.sender_type = 'human'::text
   AND o.recipient_class = ANY (ARRAY['homeowner'::text, 'unmatched_external'::text, 'partner'::text])
  GROUP BY a.job_jnid
), ans_recv AS (
  SELECT s0.job_jnid,
         min(i.ts) AS first_answered
  FROM start0 s0
  JOIN jp ON jp.job_jnid::text = s0.job_jnid::text
  JOIN inb i ON i.p10 = jp.p10 AND i.answered AND i.ts >= s0.received_at
  WHERE s0.start_kind = 'recv'::text
  GROUP BY s0.job_jnid
), fin AS (
  SELECT j.job_jnid,
         j.week_start,
         CASE
           WHEN s0.start_kind = 'recv'::text THEN s0.received_at
           ELSE s0.ts
         END AS intake_at,
         CASE
           WHEN s0.start_kind = 'recv'::text THEN s0.lead_source
           ELSE s0.typ
         END AS intake_channel,
         CASE
           WHEN s0.start_kind = 'recv'::text THEN (ar.first_answered IS NOT NULL AND (r.first_out IS NULL OR ar.first_answered <= r.first_out))
           ELSE COALESCE(s0.answered, false)
         END AS answered_live,
         CASE
           WHEN s0.start_kind = 'recv'::text THEN LEAST(ar.first_answered, r.first_out)
           WHEN s0.answered THEN s0.ts
           ELSE r.first_out
         END AS response_at,
         CASE
           WHEN s0.start_kind = 'recv'::text THEN s0.recv_source
           WHEN s0.start_kind = 'touch'::text THEN ('inbound_'::text || s0.typ)
           ELSE NULL::text
         END AS received_at_source,
         CASE
           WHEN s0.start_kind = 'recv'::text THEN s0.recv_est
           WHEN s0.start_kind = 'touch'::text THEN false
           ELSE NULL::boolean
         END AS is_estimated
  FROM jobs0 j
  LEFT JOIN start0 s0 ON s0.job_jnid::text = j.job_jnid::text
  LEFT JOIN resp r ON r.job_jnid::text = j.job_jnid::text
  LEFT JOIN ans_recv ar ON ar.job_jnid::text = j.job_jnid::text
)
SELECT job_jnid,
       week_start,
       intake_at,
       intake_channel,
       answered_live,
       response_at,
       metrics.business_minutes_between(intake_at, response_at) AS response_min,
       received_at_source,
       is_estimated,
       round((EXTRACT(epoch FROM (response_at - intake_at)) / 60::numeric), 1) AS calendar_response_min
FROM fin;

-- 4. Update metrics.v_csr_calls to append customer_segment ('existing_customer' vs 'new_lead')
--    Preserves all 27 existing columns identically so dependent views remain untouched.
CREATE OR REPLACE VIEW metrics.v_csr_calls AS
WITH staff_names AS (
  SELECT lower(TRIM(BOTH FROM csr_staff.staff_name)) AS nm
  FROM metrics.csr_staff
  UNION
  SELECT lower(TRIM(BOTH FROM jobnimbus_users.name)) AS lower
  FROM public.jobnimbus_users
  WHERE COALESCE(TRIM(BOTH FROM jobnimbus_users.name), ''::text) <> ''::text
    AND jobnimbus_users.name::text !~* '(roof ignite|claims dynamic)'::text
  UNION
  SELECT lower(TRIM(BOTH FROM openphone_users.name)) AS lower
  FROM public.openphone_users
  WHERE COALESCE(TRIM(BOTH FROM openphone_users.name), ''::text) <> ''::text
), csr AS (
  SELECT csr_staff.quo_user_id
  FROM metrics.csr_staff
  WHERE csr_staff.is_csr AND csr_staff.active AND csr_staff.quo_user_id IS NOT NULL
), own AS (
  SELECT right(regexp_replace(openphone_phone_numbers.phone_number::text, '\D'::text, ''::text, 'g'::text), 10) AS p10
  FROM public.openphone_phone_numbers
), opc AS (
  SELECT right(regexp_replace(pn.value ->> 'value'::text, '\D'::text, ''::text, 'g'::text), 10) AS p10,
         lower(TRIM(BOTH FROM (COALESCE(oc.first_name, ''::character varying)::text || ' '::text) || COALESCE(oc.last_name, ''::character varying)::text)) AS nm,
         COALESCE(oc.company, ''::character varying) AS company,
         COALESCE(oc.role, ''::character varying) AS role
  FROM public.openphone_contacts oc
  CROSS JOIN LATERAL jsonb_array_elements(
    CASE WHEN jsonb_typeof(oc.phone_numbers) = 'array'::text THEN oc.phone_numbers ELSE '[]'::jsonb END
  ) pn(value)
  WHERE oc.deleted_at IS NULL
    AND length(regexp_replace(COALESCE(pn.value ->> 'value'::text, ''::text), '\D'::text, ''::text, 'g'::text)) >= 10
), jnc AS (
  SELECT right(regexp_replace(x.p::text, '\D'::text, ''::text, 'g'::text), 10) AS p10,
         ct.record_type_name AS rt,
         COALESCE(ct.is_sub_contractor, false) AS sub,
         COALESCE(ct.is_user, false) AS usr,
         ct.deleted_at IS NOT NULL AS deleted
  FROM public.contacts ct
  CROSS JOIN LATERAL (
    SELECT unnest(ARRAY[ct.mobile_phone, ct.home_phone, ct.work_phone]) AS p
    UNION ALL
    SELECT cp.phone_number FROM public.contact_phone_numbers cp WHERE cp.contact_id = ct.id
  ) x
  WHERE length(regexp_replace(COALESCE(x.p, ''::character varying)::text, '\D'::text, ''::text, 'g'::text)) >= 10
), existing_jobs AS (
  SELECT DISTINCT j.jnid, j.primary_contact_jnid
  FROM public.jobs j
  JOIN metrics.status_funnel_stage sfs ON sfs.status_name = j.status_name::text AND sfs.is_sold
  WHERE j.deleted_at IS NULL
), existing_phones AS (
  SELECT DISTINCT right(regexp_replace(x.p::text, '\D'::text, ''::text, 'g'::text), 10) AS p10
  FROM existing_jobs ej
  JOIN public.contacts ct ON ct.jnid::text = ej.primary_contact_jnid::text
  CROSS JOIN LATERAL (
    SELECT unnest(ARRAY[ct.mobile_phone, ct.home_phone, ct.work_phone]) AS p
    UNION ALL
    SELECT cp.phone_number FROM public.contact_phone_numbers cp WHERE cp.contact_id = ct.id
  ) x
  WHERE length(right(regexp_replace(COALESCE(x.p, ''::character varying)::text, '\D'::text, ''::text, 'g'::text), 10)) = 10
), phone_class AS (
  SELECT z.p10,
         min(z.cls) AS cls,
         string_agg(DISTINCT z.why, ','::text) AS why
  FROM (
    SELECT a.p10, '2_team'::text AS cls, 'jn_user_openphone_number'::text AS why
    FROM (
      SELECT right(regexp_replace(jobnimbus_users.openphone_number::text, '\D'::text, ''::text, 'g'::text), 10) AS p10
      FROM public.jobnimbus_users
      WHERE length(regexp_replace(COALESCE(jobnimbus_users.openphone_number, ''::character varying)::text, '\D'::text, ''::text, 'g'::text)) >= 10
    ) a
    UNION ALL
    SELECT opc.p10, '2_team'::text, 'quo_contact_staff_name_or_company_or_role'::text
    FROM opc
    WHERE opc.company::text ~* '^\s*maverick'::text
       OR opc.role::text ~* '(maverick|foreman|project manager|crew|installer|estimator|office manager|sales rep|operations chief|production manager)'::text
       OR (opc.nm IN (SELECT staff_names.nm FROM staff_names))
    UNION ALL
    SELECT jnc.p10, '2_team'::text, 'jn_is_user'::text FROM jnc WHERE jnc.usr
    UNION ALL
    SELECT jnc.p10, '3_vendor'::text, 'jn_subcontractor_or_supplier'::text FROM jnc
    WHERE jnc.sub OR (jnc.rt::text = ANY (ARRAY['Subcontractor'::character varying, 'Supplier'::character varying]::text[]))
    UNION ALL
    SELECT right(regexp_replace(qbo_vendors.phone::text, '\D'::text, ''::text, 'g'::text), 10), '3_vendor'::text, 'qbo_vendor'::text
    FROM public.qbo_vendors
    WHERE length(regexp_replace(COALESCE(qbo_vendors.phone, ''::character varying)::text, '\D'::text, ''::text, 'g'::text)) >= 10
    UNION ALL
    SELECT opc.p10, '6_weak_vendor'::text, 'quo_company_supply_or_trade'::text
    FROM opc
    WHERE opc.company::text ~* '(supply|supplies|supplier|lumber|gutter|siding|windows|iko|abc |beacon|srs |roofing crew|answer ?connect)'::text
       OR opc.role::text ~* '(roofer|roofing crew|painter|delivery|warehouse|territory manager|shingle rep|branch manager|toolmaker|siding|gutter)'::text
    UNION ALL
    SELECT jnc.p10, '4_homeowner'::text, 'jn_homeowner'::text FROM jnc
    WHERE (jnc.rt::text = ANY (ARRAY['Homeowner'::character varying, 'Other'::character varying]::text[])) AND NOT jnc.deleted
    UNION ALL
    SELECT jnc.p10, '5_partner'::text, 'jn_realtor_insurance_pm'::text FROM jnc
    WHERE (jnc.rt::text = ANY (ARRAY['Realtor'::character varying, 'property_mgmt'::character varying, 'Insurance Adjuster'::character varying, 'insurance_agent'::character varying, 'Home Inspector'::character varying]::text[])) AND NOT jnc.deleted
    UNION ALL
    SELECT opc.p10, '7_weak_partner'::text, 'quo_role_realtor_adjuster'::text FROM opc
    WHERE opc.role::text ~* '(realtor|real estate|agent|adjuster|broker)'::text
       OR opc.company::text ~* '(realty|real estate|keller|berkshire|bhhs|re/max|reece|compass|state farm|allstate|farmers|insurance)'::text
  ) z
  GROUP BY z.p10
), base AS (
  SELECT c.openphone_call_id AS call_id,
         c.openphone_user_id,
         c.direction,
         c.status,
         c.duration_seconds,
         COALESCE(c.has_transcript, false) AS has_transcript,
         COALESCE(c.is_voicemail, false) AS is_voicemail_flag,
         c.started_at,
         (c.started_at AT TIME ZONE 'America/Chicago'::text)::date AS day_ct,
         c.phone_number_id AS line_id,
         c.job_jnid,
         c.contact_jnid,
         c.transcript_dialogue AS td,
         c.answered_at,
         c.handled_by,
         right(regexp_replace(
           CASE WHEN c.direction::text = 'outbound'::text THEN c.to_number ELSE c.from_number END::text,
           '\D'::text, ''::text, 'g'::text
         ), 10) AS cp
  FROM public.calls c
  WHERE c.deleted_at IS NULL
    AND (COALESCE(c.handled_by, c.openphone_user_id::text) IN (SELECT csr.quo_user_id FROM csr))
    AND (c.phone_number_id::text = ANY (ARRAY['PN9crfj67P'::character varying, 'PNLPfOQFC6'::character varying]::text[]))
), classed AS (
  SELECT b.*,
         pc.why AS class_reason,
         CASE
           WHEN b.cp IS NULL OR length(b.cp) < 10 THEN 'no_counterparty'::text
           WHEN b.cp IN (SELECT own.p10 FROM own) THEN 'internal_quo_line'::text
           WHEN pc.cls = '2_team'::text THEN 'team'::text
           WHEN pc.cls = ANY (ARRAY['3_vendor'::text, '6_weak_vendor'::text]) THEN 'vendor_sub_supplier'::text
           WHEN pc.cls = ANY (ARRAY['4_homeowner'::text, '5_partner'::text, '7_weak_partner'::text]) THEN 'customer'::text
           WHEN b.job_jnid IS NOT NULL THEN 'customer'::text
           ELSE 'unmatched_external'::text
         END AS recipient_class
  FROM base b
  LEFT JOIN phone_class pc ON pc.p10 = b.cp
), turns AS (
  SELECT c.call_id,
         (e.value ->> 'start'::text)::numeric AS st,
         COALESCE(array_length(regexp_split_to_array(TRIM(BOTH FROM e.value ->> 'content'::text), '\s+'::text), 1), 0) AS words,
         e.value ->> 'content'::text AS content,
         (e.value ->> 'speaker'::text) ~~ '+%'::text OR (e.value ->> 'speaker'::text) = c.cp AS is_cust
  FROM classed c,
  LATERAL jsonb_array_elements(
    CASE WHEN jsonb_typeof(c.td) = 'array'::text THEN c.td ELSE '[]'::jsonb END
  ) e(value)
), agent_first AS (
  SELECT turns.call_id, min(turns.st) AS agent_start
  FROM turns WHERE NOT turns.is_cust GROUP BY turns.call_id
), cust_after AS (
  SELECT t.call_id,
         count(*) FILTER (WHERE t.st >= COALESCE(af.agent_start, 0::numeric)) AS turns_after,
         COALESCE(sum(t.words) FILTER (WHERE t.st >= COALESCE(af.agent_start, 0::numeric)), 0::bigint) AS words_after,
         string_agg(t.content, ' '::text ORDER BY t.st) FILTER (WHERE t.st >= COALESCE(af.agent_start, 0::numeric)) AS post_cust,
         count(*) AS cust_turns_total,
         string_agg(t.content, ' '::text ORDER BY t.st) AS cust_all_text
  FROM turns t
  LEFT JOIN agent_first af USING (call_id)
  WHERE t.is_cust
  GROUP BY t.call_id
), sol AS (
  SELECT turns.call_id,
         bool_or(turns.content ~* '(listing verification|search listing|business listing|google listing|press 1 to|extended warranty|this is not a sales call|duct cleaning|lead generation)'::text) AS likely_solicitor
  FROM turns GROUP BY turns.call_id
), k AS (
  SELECT c.call_id,
         c.openphone_user_id,
         c.direction,
         c.status,
         c.duration_seconds,
         c.has_transcript,
         c.is_voicemail_flag,
         c.started_at,
         c.day_ct,
         c.line_id,
         c.job_jnid,
         c.contact_jnid,
         c.td,
         c.answered_at,
         c.handled_by,
         c.cp,
         c.class_reason,
         c.recipient_class,
         COALESCE(ca.turns_after, 0::bigint) AS cust_turns_after,
         COALESCE(ca.words_after, 0::bigint) AS cust_words_after,
         (
           c.is_voicemail_flag
           OR (COALESCE(ca.cust_all_text, ''::text) ~* '(leave (a |your |me )?(a )?message|voicemail|voice mail|after the (tone|beep)|mailbox is full|not available|can.?t (come to the phone|take your call)|forwarded to voice|the (number|person) you have (dialed|called)|not in service|has been disconnected|is no longer in service|please try again later)'::text AND COALESCE(ca.words_after, 0::bigint) < 40)
           OR (c.has_transcript AND c.direction::text = 'outbound'::text AND COALESCE(ca.turns_after, 0::bigint) = 0)
         ) AS is_voicemail_like,
         COALESCE(s.likely_solicitor, false) AS likely_solicitor
  FROM classed c
  LEFT JOIN cust_after ca ON ca.call_id::text = c.call_id::text
  LEFT JOIN sol s ON s.call_id::text = c.call_id::text
)
SELECT call_id,
       openphone_user_id,
       direction,
       status,
       duration_seconds,
       started_at,
       day_ct,
       date_trunc('week'::text, day_ct::timestamp with time zone)::date AS week_start,
       line_id,
       job_jnid,
       contact_jnid,
       md5(COALESCE(cp, ''::text)) AS counterparty_hash,
       recipient_class,
       class_reason,
       recipient_class = ANY (ARRAY['customer'::text, 'unmatched_external'::text]) AS is_customer_facing,
       has_transcript,
       is_voicemail_like,
       likely_solicitor,
       cust_turns_after,
       cust_words_after,
       direction::text = 'outbound'::text AND
         CASE
           WHEN answered_at IS NOT NULL THEN NOT is_voicemail_like
           WHEN handled_by IS NOT NULL THEN false
           ELSE status::text = 'completed'::text AND COALESCE(duration_seconds, 0) > 0 AND NOT is_voicemail_like
                AND ((has_transcript AND cust_turns_after >= 1) OR (NOT has_transcript AND COALESCE(duration_seconds, 0) >= 30))
         END AS is_connected,
       (cust_words_after >= 15 OR cust_turns_after >= 2) AND NOT is_voicemail_like AS is_conversation,
       direction::text = 'inbound'::text AND
         CASE
           WHEN handled_by IS NOT NULL THEN (handled_by IN (SELECT csr.quo_user_id FROM csr)) AND answered_at IS NOT NULL
           ELSE status::text = 'completed'::text
         END AS is_inbound_answered,
       answered_at,
       handled_by,
       CASE
         WHEN answered_at IS NOT NULL THEN 'quo_answered_at'::text
         WHEN handled_by IS NOT NULL THEN 'quo_not_answered'::text
         ELSE 'transcript_proxy_fallback'::text
       END AS answer_source,
       direction::text = 'outbound'::text AND answered_at IS NOT NULL AS quo_answered,
       CASE
         WHEN (k.job_jnid IS NOT NULL AND k.job_jnid::text IN (SELECT jnid::text FROM existing_jobs))
           OR (k.contact_jnid IS NOT NULL AND k.contact_jnid::text IN (SELECT primary_contact_jnid::text FROM existing_jobs WHERE primary_contact_jnid IS NOT NULL))
           OR (k.cp IS NOT NULL AND k.cp IN (SELECT p10 FROM existing_phones))
         THEN 'existing_customer'::text
         ELSE 'new_lead'::text
       END AS customer_segment
FROM k;
