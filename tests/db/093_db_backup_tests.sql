-- Tests for migrations 092 (backup_files readable for Backup Now) and 093 (daily
-- Supabase-side db backup). Run against erp_test built with 001..093:
--   bash tests/db/build_local_db.sh 093
--   su postgres -c "psql -q -d erp_test -f tests/db/093_db_backup_tests.sql" | grep -E 'FAIL|PASSED|FAILED'
\set ON_ERROR_STOP off
\pset format unaligned
\pset tuples_only on
CREATE TEMP TABLE t_results (name text, ok boolean);
GRANT ALL ON t_results TO PUBLIC;
CREATE OR REPLACE FUNCTION pg_temp.chk(p_name text, p_ok boolean) RETURNS void LANGUAGE plpgsql AS $$
BEGIN INSERT INTO t_results VALUES (p_name, coalesce(p_ok,false));
      RAISE NOTICE '%  %', CASE WHEN coalesce(p_ok,false) THEN 'PASS' ELSE 'FAIL' END, p_name; END $$;
CREATE OR REPLACE FUNCTION pg_temp.as_user(p_uid text, p_sql text) RETURNS text LANGUAGE plpgsql AS $$
DECLARE v text;
BEGIN
  PERFORM set_config('request.jwt.claim.sub', p_uid, true);
  PERFORM set_config('request.jwt.claim.role', CASE WHEN p_uid = '' THEN 'anon' ELSE 'authenticated' END, true);
  IF p_uid = '' THEN SET LOCAL ROLE anon; ELSE SET LOCAL ROLE authenticated; END IF;
  BEGIN EXECUTE p_sql; v := '00000'; EXCEPTION WHEN OTHERS THEN v := SQLSTATE || ' ' || SQLERRM; END;
  RESET ROLE; PERFORM set_config('request.jwt.claim.sub', '', true); PERFORM set_config('request.jwt.claim.role', '', true);
  RETURN v;
END $$;

CREATE OR REPLACE FUNCTION pg_temp.as_service(p_sql text) RETURNS text LANGUAGE plpgsql AS $$
DECLARE v text;
BEGIN
  PERFORM set_config('request.jwt.claim.sub', '', true); PERFORM set_config('request.jwt.claim.role', 'service_role', true);
  SET LOCAL ROLE service_role;
  BEGIN EXECUTE p_sql; v := '00000'; EXCEPTION WHEN OTHERS THEN v := SQLSTATE || ' ' || SQLERRM; END;
  RESET ROLE; PERFORM set_config('request.jwt.claim.role', '', true);
  RETURN v;
END $$;

\set SA  '''c0000000-0000-0000-0000-000000000001'''
\set ADM '''c0000000-0000-0000-0000-000000000002'''
\set PRD '''c0000000-0000-0000-0000-000000000003'''
\set OFF '''c0000000-0000-0000-0000-000000000004'''
INSERT INTO auth.users (id, email) VALUES (:SA,'sa@t'),(:ADM,'adm@t'),(:PRD,'prd@t'),(:OFF,'off@t');
UPDATE public.users SET role_key='super_admin', status='active'   WHERE id=:SA;
UPDATE public.users SET role_key='Admin',       status='active'   WHERE id=:ADM;
UPDATE public.users SET role_key='Production',  status='active'   WHERE id=:PRD;
UPDATE public.users SET role_key='Admin',       status='disabled' WHERE id=:OFF;

INSERT INTO public.backup_files (src, drive_id, size) VALUES ('item-media/a.jpg','d1',10),('machine-attachments/9/x.png','d2',20);

-- ── 092: backup_files readable for Backup Now ───────────────────────────────
SELECT pg_temp.chk('092 Super Admin SELECT backup_files works (was 42501)', pg_temp.as_user(:SA, 'SELECT count(*) FROM public.backup_files') = '00000');
SELECT pg_temp.chk('092 Admin SELECT backup_files works', pg_temp.as_user(:ADM, 'SELECT count(*) FROM public.backup_files') = '00000');
SELECT pg_temp.chk('092 Production SELECT backup_files no longer errors', pg_temp.as_user(:PRD, 'SELECT count(*) FROM public.backup_files') = '00000');
SELECT pg_temp.chk('092 Super Admin sees 2 rows', pg_temp.as_user(:SA, $q$DO $x$ BEGIN IF (SELECT count(*) FROM public.backup_files) <> 2 THEN RAISE EXCEPTION 'n'; END IF; END $x$$q$) = '00000');
SELECT pg_temp.chk('092 Admin sees 2 rows', pg_temp.as_user(:ADM, $q$DO $x$ BEGIN IF (SELECT count(*) FROM public.backup_files) <> 2 THEN RAISE EXCEPTION 'n'; END IF; END $x$$q$) = '00000');
SELECT pg_temp.chk('092 Production sees 0 rows', pg_temp.as_user(:PRD, $q$DO $x$ BEGIN IF (SELECT count(*) FROM public.backup_files) <> 0 THEN RAISE EXCEPTION 'n'; END IF; END $x$$q$) = '00000');
SELECT pg_temp.chk('092 disabled Admin sees 0 rows', pg_temp.as_user(:OFF, $q$DO $x$ BEGIN IF (SELECT count(*) FROM public.backup_files) <> 0 THEN RAISE EXCEPTION 'n'; END IF; END $x$$q$) = '00000');
SELECT pg_temp.chk('092 anon still refused', pg_temp.as_user('', 'SELECT count(*) FROM public.backup_files') LIKE '42501%');
SELECT pg_temp.chk('092 Admin INSERT still refused', pg_temp.as_user(:ADM, $q$INSERT INTO public.backup_files (src, drive_id) VALUES ('x','y')$q$) LIKE '42501%');
SELECT pg_temp.chk('092 Super Admin DELETE still refused', pg_temp.as_user(:SA, $q$DELETE FROM public.backup_files$q$) LIKE '42501%');
SELECT pg_temp.chk('092 backup_secrets still hidden from Super Admin', pg_temp.as_user(:SA, 'SELECT count(*) FROM public.backup_secrets') LIKE '42501%');

-- ── 093: db backup schedule objects ─────────────────────────────────────────
SELECT pg_temp.chk('093 bucket erp-db-backups is private', EXISTS (SELECT 1 FROM storage.buckets WHERE id='erp-db-backups' AND public=false));
SELECT pg_temp.chk('093 cron token made (64 hex)', (SELECT value ~ '^[0-9a-f]{64}$' FROM public.backup_secrets WHERE key='db_backup_cron_token'));
SELECT pg_temp.chk('093 cron token hidden from Super Admin', pg_temp.as_user(:SA, $q$SELECT value FROM public.backup_secrets WHERE key='db_backup_cron_token'$q$) LIKE '42501%');
SELECT pg_temp.chk('093 kick not callable by authenticated', pg_temp.as_user(:SA, 'SELECT public.db_backup_kick()') LIKE '42501%');
SELECT pg_temp.chk('093 kick not callable by anon', pg_temp.as_user('', 'SELECT public.db_backup_kick()') LIKE '42501%');
SELECT pg_temp.chk('093 health not callable by anon', pg_temp.as_user('', 'SELECT public.db_backup_health(NULL)') LIKE '42501%');
SELECT pg_temp.chk('093 db_backup_runs hidden from anon', pg_temp.as_user('', 'SELECT count(*) FROM public.db_backup_runs') LIKE '42501%');
SELECT pg_temp.chk('093 Admin cannot write db_backup_runs', pg_temp.as_user(:ADM, $q$INSERT INTO public.db_backup_runs (status) VALUES ('ok')$q$) LIKE '42501%');
SELECT pg_temp.chk('093 service role can write db_backup_runs', pg_temp.as_service($q$INSERT INTO public.db_backup_runs (source,status,started_at,finished_at) VALUES ('cron','failed', now()-interval '2 hours', now()-interval '2 hours')$q$) = '00000');

-- health: non-Super-Admin gets NULL and cannot register a URL
CREATE TEMP TABLE t_h (who text, v jsonb); GRANT ALL ON t_h TO PUBLIC;
SELECT pg_temp.chk('093 Production health call runs', pg_temp.as_user(:PRD, $q$INSERT INTO t_h SELECT 'prd', public.db_backup_health('https://abcdefghijklmnopqrst.supabase.co')$q$) = '00000');
SELECT pg_temp.chk('093 Production gets NULL', (SELECT v IS NULL FROM t_h WHERE who='prd'));
SELECT pg_temp.chk('093 Production did not register a URL', NOT EXISTS (SELECT 1 FROM public.backup_secrets WHERE key='db_backup_function_url'));
-- bad URL is ignored even for Super Admin
SELECT pg_temp.chk('093 SA health with a non-Supabase URL runs', pg_temp.as_user(:SA, $q$INSERT INTO t_h SELECT 'sa-bad', public.db_backup_health('https://evil.example.com')$q$) = '00000');
SELECT pg_temp.chk('093 non-Supabase URL not stored', NOT EXISTS (SELECT 1 FROM public.backup_secrets WHERE key='db_backup_function_url'));
SELECT pg_temp.chk('093 SA health shows last failed run, no ok yet', (SELECT v->>'last_status' = 'failed' AND v->'last_ok_at' = 'null'::jsonb FROM t_h WHERE who='sa-bad'));
-- Super Admin with this app's own project URL registers it once
SELECT pg_temp.chk('093 SA health with project URL runs', pg_temp.as_user(:SA, $q$INSERT INTO t_h SELECT 'sa', public.db_backup_health('https://abcdefghijklmnopqrst.supabase.co')$q$) = '00000');
SELECT pg_temp.chk('093 function URL stored', (SELECT value FROM public.backup_secrets WHERE key='db_backup_function_url') = 'https://abcdefghijklmnopqrst.supabase.co/functions/v1/db-backup');
SELECT pg_temp.chk('093 recent attempt (2 h ago) → no new kick', (SELECT (v->>'kicked')::boolean = false FROM t_h WHERE who='sa'));
SELECT pg_temp.chk('093 URL is not overwritten later', pg_temp.as_user(:SA, $q$SELECT public.db_backup_health('https://zzzzzzzzzzzzzzzzzzzz.supabase.co')$q$) = '00000'
  AND (SELECT value FROM public.backup_secrets WHERE key='db_backup_function_url') LIKE 'https://abcdefghijklmnopqrst%');
SELECT pg_temp.chk('093 service writes an ok run', pg_temp.as_service($q$INSERT INTO public.db_backup_runs (source,status,started_at,finished_at,file_path) VALUES ('cron','ok', now(), now(), 'x.zip')$q$) = '00000');
SELECT pg_temp.chk('093 SA health after ok run runs', pg_temp.as_user(:SA, $q$INSERT INTO t_h SELECT 'sa2', public.db_backup_health(NULL)$q$) = '00000');
SELECT pg_temp.chk('093 last_ok_at set, last_status ok', (SELECT v->>'last_ok_at' IS NOT NULL AND v->>'last_status' = 'ok' FROM t_h WHERE who='sa2'));
SELECT pg_temp.chk('093 Super Admin can read db_backup_runs', pg_temp.as_user(:SA, $q$DO $x$ BEGIN IF (SELECT count(*) FROM public.db_backup_runs) <> 2 THEN RAISE EXCEPTION 'n'; END IF; END $x$$q$) = '00000');
SELECT pg_temp.chk('093 Admin sees 0 db_backup_runs rows', pg_temp.as_user(:ADM, $q$DO $x$ BEGIN IF (SELECT count(*) FROM public.db_backup_runs) <> 0 THEN RAISE EXCEPTION 'n'; END IF; END $x$$q$) = '00000');
-- kick without pg_net locally → false, never an error
SELECT pg_temp.chk('093 kick without pg_net returns false (no crash)', public.db_backup_kick() = false);

-- kick WITH a pg_net stand-in: posts to the stored URL with the per-DB token
CREATE SCHEMA IF NOT EXISTS net;
CREATE TABLE IF NOT EXISTS net.t_calls (url text, headers jsonb);
CREATE OR REPLACE FUNCTION net.http_post(url text, body jsonb DEFAULT '{}'::jsonb, params jsonb DEFAULT '{}'::jsonb,
  headers jsonb DEFAULT '{}'::jsonb, timeout_milliseconds integer DEFAULT 5000) RETURNS bigint
LANGUAGE sql AS $f$ INSERT INTO net.t_calls VALUES (url, headers) RETURNING 1::bigint $f$;
SELECT pg_temp.chk('093 kick with pg_net returns true', public.db_backup_kick() = true);
SELECT pg_temp.chk('093 kick posted to the function URL with the DB token',
  (SELECT count(*) FROM net.t_calls c WHERE c.url = 'https://abcdefghijklmnopqrstuvwxyz'::text) = 0
  AND (SELECT c.url = 'https://abcdefghijklmnopqrst.supabase.co/functions/v1/db-backup'
          AND c.headers->>'x-backup-token' = (SELECT value FROM public.backup_secrets WHERE key='db_backup_cron_token')
       FROM net.t_calls c LIMIT 1));
-- self-heal: no ok run for 26 h and nothing tried for 6 h → health starts one backup
UPDATE public.db_backup_runs SET started_at = now() - interval '30 hours', finished_at = now() - interval '30 hours';
TRUNCATE net.t_calls;
SELECT pg_temp.chk('093 stale health call runs', pg_temp.as_user(:SA, $q$INSERT INTO t_h SELECT 'stale', public.db_backup_health(NULL)$q$) = '00000');
SELECT pg_temp.chk('093 stale → kicked once', (SELECT (v->>'kicked')::boolean FROM t_h WHERE who='stale') AND (SELECT count(*) FROM net.t_calls) = 1);

SELECT CASE WHEN count(*) FILTER (WHERE NOT ok) = 0 THEN 'PASSED ' ELSE 'FAILED ' END || count(*) FILTER (WHERE ok) || '/' || count(*) FROM t_results;
SELECT 'FAIL ' || name FROM t_results WHERE NOT ok;
