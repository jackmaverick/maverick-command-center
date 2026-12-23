BEGIN;

DROP FUNCTION IF EXISTS public.team_task_set_status(uuid, text, text, integer);
DROP FUNCTION IF EXISTS public.team_task_upsert(
  text, text, text, text, date, text, text, text, text, text, jsonb, text[], text, text,
  uuid, date, date, date, text, smallint, integer, text
);

DO $$
BEGIN
  IF to_regclass('public.team_task_items') IS NOT NULL THEN
    IF to_regclass('public.team_task_items_rollback_20261222') IS NOT NULL THEN
      RAISE EXCEPTION
        'Rollback archive public.team_task_items_rollback_20261222 already exists';
    END IF;

    DROP TRIGGER IF EXISTS set_team_task_items_updated_at ON public.team_task_items;

    ALTER TABLE public.team_task_items
      RENAME TO team_task_items_rollback_20261222;

    IF to_regclass('public.team_task_items_horizon_period_section_idx') IS NOT NULL THEN
      ALTER INDEX public.team_task_items_horizon_period_section_idx
        RENAME TO team_task_items_rollback_20261222_horizon_idx;
    END IF;

    IF to_regclass('public.team_task_items_owner_status_idx') IS NOT NULL THEN
      ALTER INDEX public.team_task_items_owner_status_idx
        RENAME TO team_task_items_rollback_20261222_owner_idx;
    END IF;

    IF to_regclass('public.team_task_items_big_date_idx') IS NOT NULL THEN
      ALTER INDEX public.team_task_items_big_date_idx
        RENAME TO team_task_items_rollback_20261222_big_date_idx;
    END IF;

    IF to_regclass('public.team_task_items_due_date_open_idx') IS NOT NULL THEN
      ALTER INDEX public.team_task_items_due_date_open_idx
        RENAME TO team_task_items_rollback_20261222_due_date_idx;
    END IF;

    IF to_regclass('public.team_task_items_owner_focus_rank_uidx') IS NOT NULL THEN
      ALTER INDEX public.team_task_items_owner_focus_rank_uidx
        RENAME TO team_task_items_rollback_20261222_focus_uidx;
    END IF;

    REVOKE ALL ON public.team_task_items_rollback_20261222
      FROM PUBLIC, anon, authenticated, service_role;
  END IF;

  IF to_regclass('public.team_task_events') IS NOT NULL THEN
    IF to_regclass('public.team_task_events_rollback_20261222') IS NOT NULL THEN
      RAISE EXCEPTION
        'Rollback archive public.team_task_events_rollback_20261222 already exists';
    END IF;

    ALTER TABLE public.team_task_events
      RENAME TO team_task_events_rollback_20261222;

    IF to_regclass('public.team_task_events_item_id_created_at_idx') IS NOT NULL THEN
      ALTER INDEX public.team_task_events_item_id_created_at_idx
        RENAME TO team_task_events_rollback_20261222_item_created_idx;
    END IF;

    REVOKE ALL ON public.team_task_events_rollback_20261222
      FROM PUBLIC, anon, authenticated, service_role;
  END IF;
END $$;

-- Leave public.set_updated_at() in place; other tables may reuse it.

COMMIT;
