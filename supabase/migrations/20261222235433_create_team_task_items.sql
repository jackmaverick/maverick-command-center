BEGIN;

-- Platform-owned shared task list (separate from JobNimbus-synced public.tasks / public.task_owners).

CREATE OR REPLACE FUNCTION public.set_updated_at()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  NEW.updated_at = now();
  RETURN NEW;
END;
$$;

CREATE TABLE public.team_task_items (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  external_key text UNIQUE,
  parent_id uuid REFERENCES public.team_task_items (id) ON DELETE SET NULL,
  kind text NOT NULL DEFAULT 'task' CHECK (kind IN ('task', 'big_date')),
  title text NOT NULL,
  details text,
  links jsonb NOT NULL DEFAULT '[]'::jsonb,
  tags text[] NOT NULL DEFAULT '{}'::text[],
  horizon text NOT NULL CHECK (horizon IN ('monthly', 'weekly', 'daily')),
  period_start date NOT NULL,
  section text NOT NULL CHECK (section IN ('to_be_completed', 'radar', 'study', 'target')),
  owner_type text NOT NULL CHECK (owner_type IN ('human', 'bot')),
  owner_key text NOT NULL,
  priority text NOT NULL DEFAULT 'medium' CHECK (priority IN ('high', 'medium', 'low')),
  status text NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'in_progress', 'blocked', 'done', 'dropped')),
  completed_at timestamptz,
  completed_by text,
  big_date date,
  due_date date,
  scheduled_date date,
  slot_time text,
  focus_rank smallint CHECK (focus_rank BETWEEN 1 AND 3),
  version integer NOT NULL DEFAULT 1 CHECK (version >= 1),
  created_by text NOT NULL,
  updated_by text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT team_task_items_owner_key_format_check
    CHECK (owner_key ~ '^[a-z0-9][a-z0-9_-]*$'),
  CONSTRAINT team_task_items_human_owner_key_check
    CHECK (
      owner_type <> 'human'
      OR owner_key IN (
        'jack',
        'michael',
        'liz',
        'brent',
        'bob',
        'chester',
        'mia',
        'michelle',
        'kelly'
      )
    ),
  CONSTRAINT team_task_items_completed_at_status_check
    CHECK ((status = 'done') = (completed_at IS NOT NULL))
);

CREATE INDEX team_task_items_horizon_period_section_idx
  ON public.team_task_items (horizon, period_start, section);

CREATE INDEX team_task_items_owner_status_idx
  ON public.team_task_items (owner_key, status);

CREATE INDEX team_task_items_big_date_idx
  ON public.team_task_items (big_date)
  WHERE big_date IS NOT NULL;

CREATE INDEX team_task_items_due_date_open_idx
  ON public.team_task_items (due_date)
  WHERE status IN ('open', 'in_progress', 'blocked');

CREATE UNIQUE INDEX team_task_items_owner_focus_rank_uidx
  ON public.team_task_items (owner_key, scheduled_date, focus_rank)
  WHERE focus_rank IS NOT NULL
    AND status NOT IN ('done', 'dropped');

DROP TRIGGER IF EXISTS set_team_task_items_updated_at ON public.team_task_items;
CREATE TRIGGER set_team_task_items_updated_at
  BEFORE UPDATE ON public.team_task_items
  FOR EACH ROW
  EXECUTE FUNCTION public.set_updated_at();

CREATE TABLE public.team_task_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  item_id uuid NOT NULL REFERENCES public.team_task_items (id) ON DELETE CASCADE,
  event_type text NOT NULL,
  actor text NOT NULL,
  old_status text,
  new_status text,
  payload jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX team_task_events_item_id_created_at_idx
  ON public.team_task_events (item_id, created_at DESC);

ALTER TABLE public.team_task_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.team_task_events ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON public.team_task_items FROM PUBLIC, anon, authenticated;
REVOKE ALL ON public.team_task_events FROM PUBLIC, anon, authenticated;

GRANT SELECT, INSERT, UPDATE ON public.team_task_items TO service_role;
GRANT SELECT, INSERT ON public.team_task_events TO service_role;

CREATE OR REPLACE FUNCTION public.team_task_upsert(
  p_external_key text,
  p_title text,
  p_actor text,
  p_horizon text,
  p_period_start date,
  p_section text,
  p_owner_type text,
  p_owner_key text,
  p_kind text DEFAULT 'task',
  p_details text DEFAULT NULL,
  p_links jsonb DEFAULT '[]'::jsonb,
  p_tags text[] DEFAULT '{}'::text[],
  p_priority text DEFAULT 'medium',
  p_status text DEFAULT 'open',
  p_parent_id uuid DEFAULT NULL,
  p_big_date date DEFAULT NULL,
  p_due_date date DEFAULT NULL,
  p_scheduled_date date DEFAULT NULL,
  p_slot_time text DEFAULT NULL,
  p_focus_rank smallint DEFAULT NULL,
  p_expected_version integer DEFAULT NULL,
  p_completed_by text DEFAULT NULL
)
RETURNS public.team_task_items
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  existing public.team_task_items;
  result public.team_task_items;
  next_completed_at timestamptz;
  next_completed_by text;
  event_type text;
BEGIN
  IF p_external_key IS NULL OR btrim(p_external_key) = '' THEN
    RAISE EXCEPTION 'external_key is required for team_task_upsert';
  END IF;

  IF p_actor IS NULL OR btrim(p_actor) = '' THEN
    RAISE EXCEPTION 'actor is required for team_task_upsert';
  END IF;

  SELECT *
  INTO existing
  FROM public.team_task_items
  WHERE external_key = p_external_key
  FOR UPDATE;

  IF p_status = 'done' THEN
    next_completed_at := COALESCE(existing.completed_at, now());
    next_completed_by := COALESCE(p_completed_by, existing.completed_by, p_actor);
  ELSE
    next_completed_at := NULL;
    next_completed_by := NULL;
  END IF;

  IF existing.id IS NULL THEN
    INSERT INTO public.team_task_items (
      external_key,
      parent_id,
      kind,
      title,
      details,
      links,
      tags,
      horizon,
      period_start,
      section,
      owner_type,
      owner_key,
      priority,
      status,
      completed_at,
      completed_by,
      big_date,
      due_date,
      scheduled_date,
      slot_time,
      focus_rank,
      version,
      created_by,
      updated_by
    )
    VALUES (
      p_external_key,
      p_parent_id,
      p_kind,
      p_title,
      p_details,
      COALESCE(p_links, '[]'::jsonb),
      COALESCE(p_tags, '{}'::text[]),
      p_horizon,
      p_period_start,
      p_section,
      p_owner_type,
      p_owner_key,
      COALESCE(p_priority, 'medium'),
      COALESCE(p_status, 'open'),
      next_completed_at,
      next_completed_by,
      p_big_date,
      p_due_date,
      p_scheduled_date,
      p_slot_time,
      p_focus_rank,
      1,
      p_actor,
      p_actor
    )
    RETURNING * INTO result;

    INSERT INTO public.team_task_events (
      item_id,
      event_type,
      actor,
      old_status,
      new_status,
      payload
    )
    VALUES (
      result.id,
      'created',
      p_actor,
      NULL,
      result.status,
      jsonb_build_object(
        'external_key', result.external_key,
        'version', result.version,
        'source', 'team_task_upsert'
      )
    );

    RETURN result;
  END IF;

  IF p_expected_version IS NOT NULL AND existing.version IS DISTINCT FROM p_expected_version THEN
    RAISE EXCEPTION
      'team_task_upsert version mismatch for %: expected %, found %',
      p_external_key,
      p_expected_version,
      existing.version;
  END IF;

  UPDATE public.team_task_items
  SET
    parent_id = p_parent_id,
    kind = p_kind,
    title = p_title,
    details = p_details,
    links = COALESCE(p_links, '[]'::jsonb),
    tags = COALESCE(p_tags, '{}'::text[]),
    horizon = p_horizon,
    period_start = p_period_start,
    section = p_section,
    owner_type = p_owner_type,
    owner_key = p_owner_key,
    priority = COALESCE(p_priority, 'medium'),
    status = COALESCE(p_status, 'open'),
    completed_at = next_completed_at,
    completed_by = next_completed_by,
    big_date = p_big_date,
    due_date = p_due_date,
    scheduled_date = p_scheduled_date,
    slot_time = p_slot_time,
    focus_rank = p_focus_rank,
    version = existing.version + 1,
    updated_by = p_actor
  WHERE id = existing.id
  RETURNING * INTO result;

  event_type := CASE
    WHEN existing.status IS DISTINCT FROM result.status THEN 'status_changed'
    ELSE 'updated'
  END;

  INSERT INTO public.team_task_events (
    item_id,
    event_type,
    actor,
    old_status,
    new_status,
    payload
  )
  VALUES (
    result.id,
    event_type,
    p_actor,
    existing.status,
    result.status,
    jsonb_build_object(
      'external_key', result.external_key,
      'expected_version', p_expected_version,
      'version', result.version,
      'source', 'team_task_upsert'
    )
  );

  RETURN result;
END;
$$;

CREATE OR REPLACE FUNCTION public.team_task_set_status(
  p_id uuid,
  p_status text,
  p_actor text,
  p_expected_version integer
)
RETURNS public.team_task_items
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  existing public.team_task_items;
  result public.team_task_items;
  next_completed_at timestamptz;
  next_completed_by text;
BEGIN
  IF p_id IS NULL THEN
    RAISE EXCEPTION 'id is required for team_task_set_status';
  END IF;

  IF p_status IS NULL OR btrim(p_status) = '' THEN
    RAISE EXCEPTION 'status is required for team_task_set_status';
  END IF;

  IF p_actor IS NULL OR btrim(p_actor) = '' THEN
    RAISE EXCEPTION 'actor is required for team_task_set_status';
  END IF;

  IF p_expected_version IS NULL THEN
    RAISE EXCEPTION 'expected_version is required for team_task_set_status';
  END IF;

  SELECT *
  INTO existing
  FROM public.team_task_items
  WHERE id = p_id
  FOR UPDATE;

  IF existing.id IS NULL THEN
    RAISE EXCEPTION 'team_task_set_status item not found: %', p_id;
  END IF;

  IF existing.version IS DISTINCT FROM p_expected_version THEN
    RAISE EXCEPTION
      'team_task_set_status version mismatch for %: expected %, found %',
      p_id,
      p_expected_version,
      existing.version;
  END IF;

  IF p_status = 'done' THEN
    next_completed_at := COALESCE(existing.completed_at, now());
    next_completed_by := COALESCE(existing.completed_by, p_actor);
  ELSE
    next_completed_at := NULL;
    next_completed_by := NULL;
  END IF;

  UPDATE public.team_task_items
  SET
    status = p_status,
    completed_at = next_completed_at,
    completed_by = next_completed_by,
    version = existing.version + 1,
    updated_by = p_actor
  WHERE id = existing.id
  RETURNING * INTO result;

  INSERT INTO public.team_task_events (
    item_id,
    event_type,
    actor,
    old_status,
    new_status,
    payload
  )
  VALUES (
    result.id,
    'status_changed',
    p_actor,
    existing.status,
    result.status,
    jsonb_build_object(
      'expected_version', p_expected_version,
      'version', result.version,
      'source', 'team_task_set_status'
    )
  );

  RETURN result;
END;
$$;

REVOKE ALL ON FUNCTION public.team_task_upsert(
  text, text, text, text, date, text, text, text, text, text, jsonb, text[], text, text,
  uuid, date, date, date, text, smallint, integer, text
) FROM PUBLIC, anon, authenticated;

REVOKE ALL ON FUNCTION public.team_task_set_status(uuid, text, text, integer)
  FROM PUBLIC, anon, authenticated;

GRANT EXECUTE ON FUNCTION public.team_task_upsert(
  text, text, text, text, date, text, text, text, text, text, jsonb, text[], text, text,
  uuid, date, date, date, text, smallint, integer, text
) TO service_role;

GRANT EXECUTE ON FUNCTION public.team_task_set_status(uuid, text, text, integer)
  TO service_role;

COMMENT ON TABLE public.team_task_items IS
  'Platform-owned shared productivity task items. Not JobNimbus-synced. Mutated only via service_role / helper functions.';

COMMENT ON TABLE public.team_task_events IS
  'Append-only audit history for public.team_task_items. No updates or deletes granted to service_role.';

COMMENT ON FUNCTION public.team_task_upsert IS
  'Idempotent upsert by external_key with optional optimistic locking via expected_version. Increments version and appends team_task_events.';

COMMENT ON FUNCTION public.team_task_set_status IS
  'Status transition helper with required optimistic locking. Updates completed_at/completed_by, increments version, appends team_task_events.';

COMMIT;
