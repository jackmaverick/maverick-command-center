BEGIN;

-- Rollback for 20261223184500_create_marketing_roi_schema.sql
-- Rename-to-archive pattern (matches team_task_items / supplier_ap_snapshots downs).

DROP FUNCTION IF EXISTS public.marketing_activity_log(
  text, text, text, text, text, timestamptz, text, integer, numeric,
  text, text, text, text, jsonb, text, integer
);

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_namespace WHERE nspname = 'marketing') THEN
    IF EXISTS (
      SELECT 1 FROM pg_namespace WHERE nspname = 'marketing_rollback_20261223'
    ) THEN
      RAISE EXCEPTION
        'Rollback archive schema marketing_rollback_20261223 already exists';
    END IF;

    ALTER SCHEMA marketing RENAME TO marketing_rollback_20261223;

    REVOKE ALL ON SCHEMA marketing_rollback_20261223
      FROM PUBLIC, anon, authenticated, service_role;

    REVOKE ALL ON ALL TABLES IN SCHEMA marketing_rollback_20261223
      FROM PUBLIC, anon, authenticated, service_role;

    REVOKE ALL ON ALL SEQUENCES IN SCHEMA marketing_rollback_20261223
      FROM PUBLIC, anon, authenticated, service_role;
  END IF;
END $$;

-- Leave public.set_updated_at() in place; other tables may reuse it.

COMMIT;
