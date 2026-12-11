-- ─────────────────────────────────────────────────────────────────────────────
-- 095_db_backup_schedule.sql — automatic daily database backup inside Supabase
-- (owner 2026-12-11 11:01: "every backup problem must be fixed and run
-- automatically, as little owner action as possible"). Needs NO typed secret.
--
-- Additive only — NEW objects, nothing existing is changed:
--   db_backup_runs         one row per backup (ok / failed) — Super Admin can read
--   erp-db-backups         PRIVATE bucket: dated ZIP + manifest, newest 30 kept
--                          (written by edge function db-backup; no policies →
--                          service role only)
--   backup_secrets rows    db_backup_cron_token (random, made here, never leaves
--                          the DB) and db_backup_function_url (filled by the
--                          function itself / by db_backup_health on first use)
--   db_backup_kick()       pg_net POST to the edge function (service side only)
--   db_backup_health()     Super Admin → last backup time for the bell alert
--   pg_cron job            "shantaz-db-backup-daily" 20:47 UTC = 02:17 IST
--
-- The function URL is never typed and never hard-coded: the edge function and
-- the app (VITE_SUPABASE_URL of THIS deployment) both report their own project
-- URL; a wrong URL cannot back up the wrong ERP because the token is per DB.
--
-- Rollback: 095_db_backup_schedule_rollback.sql
-- ─────────────────────────────────────────────────────────────────────────────
BEGIN;

CREATE TABLE IF NOT EXISTS public.db_backup_runs (
  id               bigserial PRIMARY KEY,
  source           text        NOT NULL DEFAULT 'cron' CHECK (source IN ('cron', 'manual')),
  status           text        NOT NULL DEFAULT 'running' CHECK (status IN ('running', 'ok', 'failed')),
  started_at       timestamptz NOT NULL DEFAULT now(),
  finished_at      timestamptz,
  file_path        text,
  bytes            bigint,
  tables           integer,
  rows             bigint,
  storage_objects  integer,
  pruned           integer,
  error            text
);
CREATE INDEX IF NOT EXISTS db_backup_runs_started_idx ON public.db_backup_runs (started_at DESC);
ALTER TABLE public.db_backup_runs ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.db_backup_runs FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.db_backup_runs TO authenticated;
GRANT ALL ON public.db_backup_runs TO service_role;
GRANT USAGE, SELECT ON SEQUENCE public.db_backup_runs_id_seq TO service_role;
DROP POLICY IF EXISTS db_backup_runs_super_admin_read ON public.db_backup_runs;
CREATE POLICY db_backup_runs_super_admin_read ON public.db_backup_runs
  FOR SELECT TO authenticated USING ((SELECT public.is_super_admin()));

INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES ('erp-db-backups', 'erp-db-backups', false, 524288000, ARRAY['application/zip', 'application/json'])
ON CONFLICT (id) DO NOTHING;

-- Per-database random token for the cron call (64 hex chars, ~244 random bits).
INSERT INTO public.backup_secrets (key, value)
VALUES ('db_backup_cron_token', replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', ''))
ON CONFLICT (key) DO NOTHING;

-- Fire one backup now (async). Service side only: cron, db_backup_health.
CREATE OR REPLACE FUNCTION public.db_backup_kick() RETURNS boolean
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_url   text := (SELECT value FROM public.backup_secrets WHERE key = 'db_backup_function_url');
  v_token text := (SELECT value FROM public.backup_secrets WHERE key = 'db_backup_cron_token');
BEGIN
  IF v_url IS NULL OR v_token IS NULL THEN
    RAISE NOTICE 'db backup: function URL not known yet (it is filled when a Super Admin opens the ERP or the function runs once)';
    RETURN false;
  END IF;
  PERFORM net.http_post(
    url := v_url,
    body := '{}'::jsonb,
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-backup-token', v_token),
    timeout_milliseconds := 10000
  );
  RETURN true;
EXCEPTION WHEN OTHERS THEN
  RAISE WARNING 'db backup kick failed: %', SQLERRM;
  RETURN false;
END $$;
REVOKE ALL ON FUNCTION public.db_backup_kick() FROM PUBLIC, anon, authenticated;

-- Super Admin → { last_ok_at, last_status, last_error, last_started_at, scheduled, stale_hours }.
-- Anyone else → NULL. p_project_url = this app's own VITE_SUPABASE_URL: stored once
-- as the function URL if none is known; when no ok backup exists in 26 h and nothing
-- was tried in the last 6 h, one backup is started (self-healing if cron missed).
CREATE OR REPLACE FUNCTION public.db_backup_health(p_project_url text DEFAULT NULL) RETURNS jsonb
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_last_ok   timestamptz;
  v_last      public.db_backup_runs%ROWTYPE;
  v_has_url   boolean;
  v_kicked    boolean := false;
BEGIN
  IF NOT public.is_super_admin() THEN
    RETURN NULL;
  END IF;
  v_has_url := EXISTS (SELECT 1 FROM public.backup_secrets WHERE key = 'db_backup_function_url' AND value IS NOT NULL);
  IF NOT v_has_url AND p_project_url ~ '^https://[a-z0-9]{20}\.supabase\.co$' THEN
    INSERT INTO public.backup_secrets (key, value) VALUES ('db_backup_function_url', p_project_url || '/functions/v1/db-backup')
    ON CONFLICT (key) DO NOTHING;
    v_has_url := true;
  END IF;
  SELECT max(finished_at) INTO v_last_ok FROM public.db_backup_runs WHERE status = 'ok';
  SELECT * INTO v_last FROM public.db_backup_runs ORDER BY started_at DESC LIMIT 1;
  IF v_has_url
     AND (v_last_ok IS NULL OR v_last_ok < now() - interval '26 hours')
     AND (v_last.id IS NULL OR v_last.started_at < now() - interval '6 hours') THEN
    v_kicked := public.db_backup_kick();
  END IF;
  RETURN jsonb_build_object(
    'last_ok_at', v_last_ok,
    'last_status', v_last.status,
    'last_started_at', v_last.started_at,
    'last_error', v_last.error,
    'scheduled', v_has_url AND EXISTS (SELECT 1 FROM pg_extension WHERE extname = 'pg_cron'),
    'kicked', v_kicked,
    'stale_hours', 26
  );
END $$;
REVOKE ALL ON FUNCTION public.db_backup_health(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.db_backup_health(text) TO authenticated;

-- Daily schedule. pg_cron + pg_net exist on every Supabase project; a plain local
-- Postgres (tests/db) has neither, so the job is skipped there with a warning.
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_available_extensions WHERE name = 'pg_cron')
     AND EXISTS (SELECT 1 FROM pg_available_extensions WHERE name = 'pg_net') THEN
    EXECUTE 'CREATE EXTENSION IF NOT EXISTS pg_net WITH SCHEMA extensions';
    EXECUTE 'CREATE EXTENSION IF NOT EXISTS pg_cron';
    PERFORM cron.schedule('shantaz-db-backup-daily', '47 20 * * *', 'SELECT public.db_backup_kick()');
    RAISE NOTICE '095: daily db backup scheduled (20:47 UTC = 02:17 IST)';
  ELSE
    RAISE WARNING '095: pg_cron / pg_net not available here — daily schedule NOT created (expected only on a local test DB)';
  END IF;
END $$;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM storage.buckets WHERE id = 'erp-db-backups' AND public = false) THEN
    RAISE EXCEPTION 'erp-db-backups bucket missing or public after migration';
  END IF;
  IF has_function_privilege('anon', 'public.db_backup_kick()', 'EXECUTE')
     OR has_function_privilege('authenticated', 'public.db_backup_kick()', 'EXECUTE') THEN
    RAISE EXCEPTION 'db_backup_kick must be service side only';
  END IF;
  IF has_table_privilege('anon', 'public.db_backup_runs', 'SELECT') THEN
    RAISE EXCEPTION 'anon must not read db_backup_runs';
  END IF;
  RAISE NOTICE '095 db backup schedule OK';
END $$;

COMMIT;
