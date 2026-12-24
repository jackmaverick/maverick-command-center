BEGIN;

-- Owners Meeting Revenue & ROI reporting (marketing schema).
-- Platform-owned; never mutates JobNimbus-synced public.* CRM tables.

CREATE SCHEMA IF NOT EXISTS marketing;

CREATE OR REPLACE FUNCTION public.set_updated_at()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  NEW.updated_at = now();
  RETURN NEW;
END;
$$;

-- ---------------------------------------------------------------------------
-- Core tables
-- ---------------------------------------------------------------------------

CREATE TABLE marketing.idea_registry (
  idea_id text PRIMARY KEY CHECK (idea_id ~ '^MV[0-9]{3,}$'),
  idea_name text NOT NULL,
  owner text,
  channels text[] NOT NULL DEFAULT '{}',
  status text NOT NULL DEFAULT 'draft'
    CHECK (status IN ('draft', 'approved', 'live', 'paused', 'retired')),
  approved_by text,
  approved_at timestamptz,
  start_date date,
  end_date date,
  target_urls text[] NOT NULL DEFAULT '{}',
  legacy_campaign_refs text[] NOT NULL DEFAULT '{}',
  notes text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

DROP TRIGGER IF EXISTS set_idea_registry_updated_at ON marketing.idea_registry;
CREATE TRIGGER set_idea_registry_updated_at
  BEFORE UPDATE ON marketing.idea_registry
  FOR EACH ROW
  EXECUTE FUNCTION public.set_updated_at();

CREATE TABLE marketing.idea_spend (
  id bigserial PRIMARY KEY,
  idea_id text NOT NULL REFERENCES marketing.idea_registry (idea_id),
  spend_month date NOT NULL,
  amount numeric(12, 2) NOT NULL CHECK (amount >= 0),
  spend_type text NOT NULL DEFAULT 'general',
  source_ref text NOT NULL DEFAULT '',
  notes text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT idea_spend_unique_month_type_ref
    UNIQUE (idea_id, spend_month, spend_type, source_ref)
);

DROP TRIGGER IF EXISTS set_idea_spend_updated_at ON marketing.idea_spend;
CREATE TRIGGER set_idea_spend_updated_at
  BEFORE UPDATE ON marketing.idea_spend
  FOR EACH ROW
  EXECUTE FUNCTION public.set_updated_at();

CREATE TABLE marketing.job_idea_attribution (
  job_jnid text PRIMARY KEY,
  first_idea_id text NOT NULL DEFAULT 'unknown'
    CHECK (
      first_idea_id ~ '^MV[0-9]{3,}$'
      OR first_idea_id IN ('unknown', 'none')
    ),
  capture_method text NOT NULL DEFAULT 'unknown'
    CHECK (
      capture_method IN (
        'form_hidden_field',
        'utm_campaign',
        'landing_c_param',
        'precrm_sheet',
        'staff_recorded',
        'direct_mail_map',
        'campaign_map',
        'unknown'
      )
    ),
  captured_at timestamptz,
  evidence jsonb NOT NULL DEFAULT '{}'::jsonb,
  updated_at timestamptz NOT NULL DEFAULT now()
);

DROP TRIGGER IF EXISTS set_job_idea_attribution_updated_at ON marketing.job_idea_attribution;
CREATE TRIGGER set_job_idea_attribution_updated_at
  BEFORE UPDATE ON marketing.job_idea_attribution
  FOR EACH ROW
  EXECUTE FUNCTION public.set_updated_at();

CREATE TABLE marketing.idea_payback_monthly (
  report_month date NOT NULL,
  idea_id text NOT NULL,
  spend numeric(12, 2) NOT NULL DEFAULT 0,
  leads integer NOT NULL DEFAULT 0,
  sold_jobs integer NOT NULL DEFAULT 0,
  revenue numeric(12, 2) NOT NULL DEFAULT 0,
  gross_profit_final numeric(12, 2) NOT NULL DEFAULT 0,
  gross_profit_60d numeric(12, 2) NOT NULL DEFAULT 0,
  payback_ratio numeric(10, 2),
  computed_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (report_month, idea_id)
);

CREATE TABLE marketing.bot_activity_log (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  idempotency_key text NOT NULL UNIQUE,
  idea_id text NOT NULL DEFAULT 'unknown'
    CHECK (idea_id ~ '^MV[0-9]{3,}$' OR idea_id = 'unknown'),
  bot_name text NOT NULL,
  activity_type text NOT NULL
    CHECK (
      activity_type IN (
        'mailer',
        'sms',
        'email',
        'social_post',
        'gbp_post',
        'seo_update',
        'outbound_call',
        'referral',
        'ad_campaign',
        'other'
      )
    ),
  channel text NOT NULL
    CHECK (
      channel IN (
        'direct_mail',
        'sms',
        'email',
        'referpro',
        'hatch',
        'meta_ads',
        'google_ads',
        'gbp',
        'seo',
        'blog',
        'instagram',
        'x',
        'linkedin',
        'outbound_phone',
        'other'
      )
    ),
  launched_at timestamptz NOT NULL,
  volume integer CHECK (volume IS NULL OR volume >= 0),
  spend numeric(12, 2) NOT NULL DEFAULT 0 CHECK (spend >= 0),
  spend_status text NOT NULL DEFAULT 'none'
    CHECK (spend_status IN ('none', 'estimated', 'confirmed')),
  vendor text,
  vendor_ref text,
  summary text,
  evidence jsonb NOT NULL DEFAULT '{}'::jsonb,
  status text NOT NULL DEFAULT 'launched'
    CHECK (status IN ('planned', 'launched', 'completed', 'cancelled')),
  version integer NOT NULL DEFAULT 1,
  created_by text NOT NULL,
  updated_by text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX bot_activity_log_idea_launched_idx
  ON marketing.bot_activity_log (idea_id, launched_at DESC);

CREATE INDEX bot_activity_log_bot_launched_idx
  ON marketing.bot_activity_log (bot_name, launched_at DESC);

CREATE INDEX bot_activity_log_launched_idx
  ON marketing.bot_activity_log (launched_at DESC);

DROP TRIGGER IF EXISTS set_bot_activity_log_updated_at ON marketing.bot_activity_log;
CREATE TRIGGER set_bot_activity_log_updated_at
  BEFORE UPDATE ON marketing.bot_activity_log
  FOR EACH ROW
  EXECUTE FUNCTION public.set_updated_at();

CREATE TABLE marketing.bot_activity_events (
  id bigserial PRIMARY KEY,
  activity_id uuid NOT NULL REFERENCES marketing.bot_activity_log (id) ON DELETE CASCADE,
  idempotency_key text NOT NULL,
  event_type text NOT NULL
    CHECK (event_type IN ('created', 'updated', 'cancelled')),
  actor text NOT NULL,
  version integer NOT NULL,
  payload jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX bot_activity_events_activity_id_created_at_idx
  ON marketing.bot_activity_events (activity_id, created_at DESC);

-- ---------------------------------------------------------------------------
-- RLS & grants (mirror public.team_task_items: service_role only, no DELETE)
-- ---------------------------------------------------------------------------

ALTER TABLE marketing.idea_registry ENABLE ROW LEVEL SECURITY;
ALTER TABLE marketing.idea_spend ENABLE ROW LEVEL SECURITY;
ALTER TABLE marketing.job_idea_attribution ENABLE ROW LEVEL SECURITY;
ALTER TABLE marketing.idea_payback_monthly ENABLE ROW LEVEL SECURITY;
ALTER TABLE marketing.bot_activity_log ENABLE ROW LEVEL SECURITY;
ALTER TABLE marketing.bot_activity_events ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON SCHEMA marketing FROM PUBLIC, anon, authenticated;
REVOKE ALL ON ALL TABLES IN SCHEMA marketing FROM PUBLIC, anon, authenticated;
REVOKE ALL ON ALL SEQUENCES IN SCHEMA marketing FROM PUBLIC, anon, authenticated;

GRANT USAGE ON SCHEMA marketing TO service_role;

GRANT SELECT, INSERT, UPDATE ON
  marketing.idea_registry,
  marketing.idea_spend,
  marketing.job_idea_attribution,
  marketing.idea_payback_monthly,
  marketing.bot_activity_log,
  marketing.bot_activity_events
TO service_role;

GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA marketing TO service_role;

CREATE POLICY idea_registry_service_role_select
  ON marketing.idea_registry FOR SELECT TO service_role USING (true);
CREATE POLICY idea_registry_service_role_insert
  ON marketing.idea_registry FOR INSERT TO service_role WITH CHECK (true);
CREATE POLICY idea_registry_service_role_update
  ON marketing.idea_registry FOR UPDATE TO service_role USING (true) WITH CHECK (true);

CREATE POLICY idea_spend_service_role_select
  ON marketing.idea_spend FOR SELECT TO service_role USING (true);
CREATE POLICY idea_spend_service_role_insert
  ON marketing.idea_spend FOR INSERT TO service_role WITH CHECK (true);
CREATE POLICY idea_spend_service_role_update
  ON marketing.idea_spend FOR UPDATE TO service_role USING (true) WITH CHECK (true);

CREATE POLICY job_idea_attribution_service_role_select
  ON marketing.job_idea_attribution FOR SELECT TO service_role USING (true);
CREATE POLICY job_idea_attribution_service_role_insert
  ON marketing.job_idea_attribution FOR INSERT TO service_role WITH CHECK (true);
CREATE POLICY job_idea_attribution_service_role_update
  ON marketing.job_idea_attribution FOR UPDATE TO service_role USING (true) WITH CHECK (true);

CREATE POLICY idea_payback_monthly_service_role_select
  ON marketing.idea_payback_monthly FOR SELECT TO service_role USING (true);
CREATE POLICY idea_payback_monthly_service_role_insert
  ON marketing.idea_payback_monthly FOR INSERT TO service_role WITH CHECK (true);
CREATE POLICY idea_payback_monthly_service_role_update
  ON marketing.idea_payback_monthly FOR UPDATE TO service_role USING (true) WITH CHECK (true);

CREATE POLICY bot_activity_log_service_role_select
  ON marketing.bot_activity_log FOR SELECT TO service_role USING (true);
CREATE POLICY bot_activity_log_service_role_insert
  ON marketing.bot_activity_log FOR INSERT TO service_role WITH CHECK (true);
CREATE POLICY bot_activity_log_service_role_update
  ON marketing.bot_activity_log FOR UPDATE TO service_role USING (true) WITH CHECK (true);

CREATE POLICY bot_activity_events_service_role_select
  ON marketing.bot_activity_events FOR SELECT TO service_role USING (true);
CREATE POLICY bot_activity_events_service_role_insert
  ON marketing.bot_activity_events FOR INSERT TO service_role WITH CHECK (true);
CREATE POLICY bot_activity_events_service_role_update
  ON marketing.bot_activity_events FOR UPDATE TO service_role USING (true) WITH CHECK (true);

-- ---------------------------------------------------------------------------
-- Reporting views
-- idea_id is never guessed from source_name or dates — only explicit attribution.
-- ---------------------------------------------------------------------------

CREATE OR REPLACE VIEW marketing.v_job_attribution
WITH (security_invoker = true)
AS
SELECT
  j.jnid::text AS job_jnid,
  j.number AS job_number,
  j.name AS job_name,
  j.address_line1,
  j.source_name,
  to_timestamp(j.jn_date_created) AS lead_created_at,
  CASE
    WHEN a.first_idea_id ~ '^MV[0-9]{3,}$' OR a.first_idea_id = 'none'
      THEN a.first_idea_id
    ELSE 'unknown'
  END AS idea_id,
  COALESCE(a.capture_method, 'unknown') AS capture_method,
  (
    COALESCE(j.is_archived, false) = true
    OR EXISTS (
      SELECT 1
      FROM metrics.lead_exclusions le
      WHERE le.job_jnid = j.jnid
        AND COALESCE(le.active, true) = true
    )
  ) AS is_excluded,
  COALESCE(sm.sold, false) AS sold,
  sm.sold_at,
  COALESCE(sm.sold_value, 0)::numeric AS sold_value,
  COALESCE(sm.billed_revenue, 0)::numeric AS billed_revenue,
  COALESCE(sm.invoice_revenue, 0)::numeric AS invoice_revenue,
  gp.final_gross_profit,
  gp.is_final_gp_ready,
  gp.gp_confidence
FROM public.jobs j
LEFT JOIN marketing.job_idea_attribution a
  ON a.job_jnid = j.jnid::text
LEFT JOIN metrics.v_sales_metrics_jobs sm
  ON sm.job_jnid = j.jnid::text
LEFT JOIN public.v_job_final_gp gp
  ON gp.job_jnid = j.jnid;

CREATE OR REPLACE VIEW marketing.v_idea_roi
WITH (security_invoker = true)
AS
WITH ideas AS (
  SELECT r.idea_id
  FROM marketing.idea_registry r
  UNION ALL
  SELECT 'unknown'::text AS idea_id
),
spend AS (
  SELECT
    s.idea_id,
    COALESCE(SUM(s.amount), 0)::numeric(12, 2) AS total_spend
  FROM marketing.idea_spend s
  GROUP BY s.idea_id
),
activity AS (
  SELECT
    b.idea_id,
    COUNT(*)::integer AS activity_count,
    COALESCE(SUM(b.volume), 0)::integer AS total_volume
  FROM marketing.bot_activity_log b
  WHERE b.status <> 'cancelled'
  GROUP BY b.idea_id
),
jobs AS (
  SELECT
    ja.idea_id,
    COUNT(*) FILTER (WHERE NOT ja.is_excluded)::integer AS leads,
    COUNT(*) FILTER (WHERE NOT ja.is_excluded AND ja.sold)::integer AS sold_jobs,
    COALESCE(
      SUM(ja.sold_value) FILTER (WHERE NOT ja.is_excluded AND ja.sold),
      0
    )::numeric(12, 2) AS sold_revenue,
    COALESCE(
      SUM(ja.billed_revenue) FILTER (WHERE NOT ja.is_excluded),
      0
    )::numeric(12, 2) AS billed_revenue,
    COALESCE(
      SUM(ja.final_gross_profit) FILTER (
        WHERE NOT ja.is_excluded AND COALESCE(ja.is_final_gp_ready, false)
      ),
      0
    )::numeric(12, 2) AS final_gross_profit,
    COUNT(*) FILTER (
      WHERE NOT ja.is_excluded
        AND ja.sold
        AND NOT COALESCE(ja.is_final_gp_ready, false)
    )::integer AS sold_pending_gp_count,
    COALESCE(
      SUM(ja.final_gross_profit) FILTER (
        WHERE NOT ja.is_excluded
          AND COALESCE(ja.is_final_gp_ready, false)
          AND ja.sold
          AND ja.sold_at IS NOT NULL
          AND ja.lead_created_at IS NOT NULL
          AND ja.sold_at <= ja.lead_created_at + INTERVAL '60 days'
      ),
      0
    )::numeric(12, 2) AS gross_profit_60d
  FROM marketing.v_job_attribution ja
  GROUP BY ja.idea_id
)
SELECT
  i.idea_id,
  COALESCE(s.total_spend, 0)::numeric(12, 2) AS total_spend,
  COALESCE(a.activity_count, 0) AS activity_count,
  COALESCE(a.total_volume, 0) AS total_volume,
  COALESCE(j.leads, 0) AS leads,
  COALESCE(j.sold_jobs, 0) AS sold_jobs,
  COALESCE(j.sold_revenue, 0)::numeric(12, 2) AS sold_revenue,
  COALESCE(j.billed_revenue, 0)::numeric(12, 2) AS billed_revenue,
  COALESCE(j.final_gross_profit, 0)::numeric(12, 2) AS final_gross_profit,
  COALESCE(j.sold_pending_gp_count, 0) AS sold_pending_gp_count,
  COALESCE(j.gross_profit_60d, 0)::numeric(12, 2) AS gross_profit_60d,
  ROUND(
    COALESCE(j.final_gross_profit, 0) / NULLIF(COALESCE(s.total_spend, 0), 0),
    2
  ) AS roi,
  ROUND(
    COALESCE(j.gross_profit_60d, 0) / NULLIF(COALESCE(s.total_spend, 0), 0),
    2
  ) AS payback_60d,
  ROUND(
    COALESCE(s.total_spend, 0) / NULLIF(COALESCE(j.leads, 0), 0),
    2
  ) AS cpl,
  ROUND(
    COALESCE(s.total_spend, 0) / NULLIF(COALESCE(j.sold_jobs, 0), 0),
    2
  ) AS cps
FROM ideas i
LEFT JOIN spend s ON s.idea_id = i.idea_id
LEFT JOIN activity a ON a.idea_id = i.idea_id
LEFT JOIN jobs j ON j.idea_id = i.idea_id;

CREATE OR REPLACE VIEW marketing.v_lead_source_roi
WITH (security_invoker = true)
AS
SELECT
  COALESCE(NULLIF(TRIM(ja.source_name), ''), 'Unknown') AS source_name,
  COUNT(*)::integer AS leads,
  COUNT(*) FILTER (WHERE ja.sold)::integer AS sold_jobs,
  COALESCE(SUM(ja.sold_value) FILTER (WHERE ja.sold), 0)::numeric(12, 2) AS sold_revenue,
  COALESCE(SUM(ja.billed_revenue), 0)::numeric(12, 2) AS billed_revenue,
  COALESCE(
    SUM(ja.final_gross_profit) FILTER (WHERE COALESCE(ja.is_final_gp_ready, false)),
    0
  )::numeric(12, 2) AS final_gross_profit,
  COALESCE(
    SUM(ja.final_gross_profit) FILTER (
      WHERE COALESCE(ja.is_final_gp_ready, false)
        AND ja.sold
        AND ja.sold_at IS NOT NULL
        AND ja.lead_created_at IS NOT NULL
        AND ja.sold_at <= ja.lead_created_at + INTERVAL '60 days'
    ),
    0
  )::numeric(12, 2) AS gross_profit_60d
FROM marketing.v_job_attribution ja
WHERE NOT ja.is_excluded
GROUP BY COALESCE(NULLIF(TRIM(ja.source_name), ''), 'Unknown');

REVOKE ALL ON
  marketing.v_job_attribution,
  marketing.v_idea_roi,
  marketing.v_lead_source_roi
FROM PUBLIC, anon, authenticated;

GRANT SELECT ON
  marketing.v_job_attribution,
  marketing.v_idea_roi,
  marketing.v_lead_source_roi
TO service_role;

-- ---------------------------------------------------------------------------
-- Idempotent bot write RPC (Dr. Bot Builder log-marketing-activity skill 1:1)
-- ---------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.marketing_activity_log(
  p_idempotency_key text,
  p_actor text,
  p_bot_name text,
  p_activity_type text,
  p_channel text,
  p_launched_at timestamptz,
  p_idea_id text DEFAULT 'unknown',
  p_volume integer DEFAULT NULL,
  p_spend numeric(12, 2) DEFAULT 0,
  p_spend_status text DEFAULT 'none',
  p_vendor text DEFAULT NULL,
  p_vendor_ref text DEFAULT NULL,
  p_summary text DEFAULT NULL,
  p_evidence jsonb DEFAULT '{}'::jsonb,
  p_status text DEFAULT 'launched',
  p_expected_version integer DEFAULT NULL
)
RETURNS TABLE (
  id uuid,
  idempotency_key text,
  idea_id text,
  version integer,
  action text,
  spend_synced boolean
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = marketing, public, pg_temp
AS $$
DECLARE
  existing marketing.bot_activity_log;
  result marketing.bot_activity_log;
  next_idea_id text;
  next_spend numeric(12, 2);
  next_spend_status text;
  next_status text;
  next_evidence jsonb;
  event_type text;
  did_sync_spend boolean := false;
  spend_month date;
BEGIN
  IF p_idempotency_key IS NULL OR btrim(p_idempotency_key) = '' THEN
    RAISE EXCEPTION 'idempotency_key is required for marketing_activity_log';
  END IF;

  IF p_actor IS NULL OR btrim(p_actor) = '' THEN
    RAISE EXCEPTION 'actor is required for marketing_activity_log';
  END IF;

  IF p_bot_name IS NULL OR btrim(p_bot_name) = '' THEN
    RAISE EXCEPTION 'bot_name is required for marketing_activity_log';
  END IF;

  IF p_launched_at IS NULL THEN
    RAISE EXCEPTION 'launched_at is required for marketing_activity_log';
  END IF;

  next_idea_id := COALESCE(NULLIF(btrim(p_idea_id), ''), 'unknown');
  next_spend := COALESCE(p_spend, 0);
  next_spend_status := COALESCE(NULLIF(btrim(p_spend_status), ''), 'none');
  next_status := COALESCE(NULLIF(btrim(p_status), ''), 'launched');
  next_evidence := COALESCE(p_evidence, '{}'::jsonb);

  IF next_spend < 0 THEN
    RAISE EXCEPTION 'spend must be >= 0 for marketing_activity_log';
  END IF;

  IF p_volume IS NOT NULL AND p_volume < 0 THEN
    RAISE EXCEPTION 'volume must be null or >= 0 for marketing_activity_log';
  END IF;

  IF next_idea_id <> 'unknown'
    AND NOT EXISTS (
      SELECT 1
      FROM marketing.idea_registry r
      WHERE r.idea_id = next_idea_id
    )
  THEN
    RAISE EXCEPTION
      'unknown idea_id % — register it in marketing.idea_registry before logging activity (bots cannot invent MV### IDs)',
      next_idea_id;
  END IF;

  SELECT bal.*
  INTO existing
  FROM marketing.bot_activity_log AS bal
  WHERE bal.idempotency_key = p_idempotency_key
  FOR UPDATE;

  IF existing.id IS NULL THEN
    INSERT INTO marketing.bot_activity_log AS bal (
      idempotency_key,
      idea_id,
      bot_name,
      activity_type,
      channel,
      launched_at,
      volume,
      spend,
      spend_status,
      vendor,
      vendor_ref,
      summary,
      evidence,
      status,
      version,
      created_by,
      updated_by
    )
    VALUES (
      p_idempotency_key,
      next_idea_id,
      p_bot_name,
      p_activity_type,
      p_channel,
      p_launched_at,
      p_volume,
      next_spend,
      next_spend_status,
      p_vendor,
      p_vendor_ref,
      p_summary,
      next_evidence,
      next_status,
      1,
      p_actor,
      p_actor
    )
    RETURNING bal.* INTO result;

    event_type := 'created';
    action := 'created';
  ELSE
    IF p_expected_version IS NOT NULL
      AND existing.version IS DISTINCT FROM p_expected_version
    THEN
      RAISE EXCEPTION
        'marketing_activity_log version mismatch for %: expected %, found %',
        p_idempotency_key,
        p_expected_version,
        existing.version;
    END IF;

    UPDATE marketing.bot_activity_log AS bal
    SET
      idea_id = next_idea_id,
      bot_name = p_bot_name,
      activity_type = p_activity_type,
      channel = p_channel,
      launched_at = p_launched_at,
      volume = p_volume,
      spend = next_spend,
      spend_status = next_spend_status,
      vendor = p_vendor,
      vendor_ref = p_vendor_ref,
      summary = p_summary,
      evidence = next_evidence,
      status = next_status,
      version = existing.version + 1,
      updated_by = p_actor
    WHERE bal.id = existing.id
    RETURNING bal.* INTO result;

    event_type := CASE
      WHEN next_status = 'cancelled' THEN 'cancelled'
      ELSE 'updated'
    END;
    action := event_type;
  END IF;

  INSERT INTO marketing.bot_activity_events AS ev (
    activity_id,
    idempotency_key,
    event_type,
    actor,
    version,
    payload
  )
  VALUES (
    result.id,
    result.idempotency_key,
    event_type,
    p_actor,
    result.version,
    jsonb_build_object(
      'idea_id', result.idea_id,
      'bot_name', result.bot_name,
      'activity_type', result.activity_type,
      'channel', result.channel,
      'launched_at', result.launched_at,
      'volume', result.volume,
      'spend', result.spend,
      'spend_status', result.spend_status,
      'status', result.status,
      'expected_version', p_expected_version,
      'source', 'marketing_activity_log'
    )
  );

  IF next_spend_status = 'confirmed'
    AND next_spend > 0
    AND next_idea_id <> 'unknown'
    AND next_status <> 'cancelled'
  THEN
    spend_month := date_trunc(
      'month',
      p_launched_at AT TIME ZONE 'America/Chicago'
    )::date;

    INSERT INTO marketing.idea_spend AS sp (
      idea_id,
      spend_month,
      amount,
      spend_type,
      source_ref,
      notes
    )
    VALUES (
      next_idea_id,
      spend_month,
      next_spend,
      'activity_confirmed',
      p_idempotency_key,
      COALESCE(p_summary, 'Synced from marketing_activity_log')
    )
    ON CONFLICT ON CONSTRAINT idea_spend_unique_month_type_ref
    DO UPDATE SET
      amount = EXCLUDED.amount,
      notes = EXCLUDED.notes,
      updated_at = now();

    did_sync_spend := true;
  END IF;

  id := result.id;
  idempotency_key := result.idempotency_key;
  idea_id := result.idea_id;
  version := result.version;
  spend_synced := did_sync_spend;
  RETURN NEXT;
END;
$$;

REVOKE ALL ON FUNCTION public.marketing_activity_log(
  text, text, text, text, text, timestamptz, text, integer, numeric,
  text, text, text, text, jsonb, text, integer
) FROM PUBLIC, anon, authenticated;

GRANT EXECUTE ON FUNCTION public.marketing_activity_log(
  text, text, text, text, text, timestamptz, text, integer, numeric,
  text, text, text, text, jsonb, text, integer
) TO service_role;

COMMENT ON SCHEMA marketing IS
  'Owners Meeting marketing ROI tables/views. Separate from JobNimbus-synced public CRM tables.';

COMMENT ON TABLE marketing.idea_registry IS
  'Canonical MV### marketing idea registry. Bots may not invent IDs; register before attribution or activity logging.';

COMMENT ON TABLE marketing.idea_spend IS
  'Monthly spend rows per idea. UNIQUE (idea_id, spend_month, spend_type, source_ref) prevents double-counting.';

COMMENT ON TABLE marketing.job_idea_attribution IS
  'Explicit first-touch MV### attribution per JobNimbus job_jnid. Never inferred from source_name or dates.';

COMMENT ON TABLE marketing.idea_payback_monthly IS
  'Materialized monthly payback snapshots (spend, leads, sold, revenue, GP, payback ratio).';

COMMENT ON TABLE marketing.bot_activity_log IS
  'Idempotent bot activity launches (mailer/sms/email/social/etc). Mutated via public.marketing_activity_log.';

COMMENT ON TABLE marketing.bot_activity_events IS
  'Append-oriented audit history for marketing.bot_activity_log.';

COMMENT ON VIEW marketing.v_job_attribution IS
  'One row per JobNimbus job with strict idea_id resolution, exclusions, sales metrics, and final GP (public.v_job_final_gp).';

COMMENT ON VIEW marketing.v_idea_roi IS
  'Cumulative ROI by MV### idea_id (plus unknown bucket). Uses final_gross_profit only when is_final_gp_ready.';

COMMENT ON VIEW marketing.v_lead_source_roi IS
  'Day-1 Owners Meeting By Lead Source companion on marketing.v_job_attribution (exclusions removed).';

COMMENT ON FUNCTION public.marketing_activity_log IS
  'Idempotent bot activity upsert by idempotency_key with optional optimistic locking. Syncs confirmed spend into marketing.idea_spend.';

COMMIT;
