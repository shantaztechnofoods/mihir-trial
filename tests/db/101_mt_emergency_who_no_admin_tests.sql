-- Tests for migration 101 (mt_emergency_who: the sheet can never act as a Super Admin or an Admin).
--   bash tests/db/build_local_db.sh 101
--   su postgres -c "psql -q -d erp_test -f tests/db/101_mt_emergency_who_no_admin_tests.sql" | grep -E 'FAIL|PASSED|FAILED'
-- Without 101 (build through 100) the Super Admin / Admin checks FAIL.
\set ON_ERROR_STOP off
\pset format unaligned
\pset tuples_only on
CREATE TEMP TABLE t_results (name text, ok boolean);
GRANT ALL ON t_results TO PUBLIC;
CREATE OR REPLACE FUNCTION pg_temp.chk(p_name text, p_ok boolean) RETURNS void LANGUAGE plpgsql AS $$
BEGIN INSERT INTO t_results VALUES (p_name, coalesce(p_ok,false));
      RAISE NOTICE '%  %', CASE WHEN coalesce(p_ok,false) THEN 'PASS' ELSE 'FAIL' END, p_name; END $$;
CREATE OR REPLACE FUNCTION pg_temp.q_anon(p_sql text) RETURNS text LANGUAGE plpgsql AS $$
DECLARE v text;
BEGIN
  PERFORM set_config('request.jwt.claim.role', 'anon', true);
  SET LOCAL ROLE anon;
  BEGIN EXECUTE p_sql INTO v; EXCEPTION WHEN OTHERS THEN v := 'ERR ' || SQLSTATE; END;
  RESET ROLE; PERFORM set_config('request.jwt.claim.role', '', true);
  RETURN v;
END $$;
CREATE OR REPLACE FUNCTION pg_temp.q_user(p_uid text, p_sql text) RETURNS text LANGUAGE plpgsql AS $$
DECLARE v text;
BEGIN
  PERFORM set_config('request.jwt.claim.sub', p_uid, true); PERFORM set_config('request.jwt.claim.role', 'authenticated', true);
  SET LOCAL ROLE authenticated;
  BEGIN EXECUTE p_sql INTO v; EXCEPTION WHEN OTHERS THEN v := 'ERR ' || SQLSTATE; END;
  RESET ROLE; PERFORM set_config('request.jwt.claim.sub', '', true); PERFORM set_config('request.jwt.claim.role', '', true);
  RETURN v;
END $$;
CREATE TEMP TABLE t_out (name text, v jsonb);
GRANT ALL ON t_out TO PUBLIC;
CREATE OR REPLACE FUNCTION pg_temp.res(p_name text, p_id text) RETURNS jsonb LANGUAGE sql AS $$
  SELECT e FROM t_out, jsonb_array_elements(v -> 'results') e WHERE name = p_name AND e ->> 'id' = p_id $$;

-- local stand-in for Supabase's extensions.digest (pgcrypto lives in public here)
CREATE OR REPLACE FUNCTION extensions.digest(text, text) RETURNS bytea LANGUAGE sql IMMUTABLE
  AS $$ SELECT public.digest($1, $2) $$;
GRANT USAGE ON SCHEMA extensions TO anon, authenticated;

\set KEY '''k-approved-0123456789012345678901234567890123456789'''
INSERT INTO public.sheet_sync_clients (key_hash, label, status, approved_at) VALUES
  (encode(public.digest(:KEY, 'sha256'), 'hex'), 'v5 test', 'approved', now());

-- ── seed ──────────────────────────────────────────────────────────────────────
\set SA  '''e1010000-0000-0000-0000-000000000001'''
\set ADM '''e1010000-0000-0000-0000-000000000002'''
\set DEP '''e1010000-0000-0000-0000-000000000003'''
\set PRD '''e1010000-0000-0000-0000-000000000004'''
INSERT INTO auth.users (id, email) VALUES (:SA,'sa@t'),(:ADM,'adm@t'),(:DEP,'dep@t'),(:PRD,'prd@t');
UPDATE public.users SET role_key='super_admin', status='active', full_name='Owner Boss', departments='{}'         WHERE id=:SA;
UPDATE public.users SET role_key='Admin',       status='active', full_name='Ada Admin',  departments='{}'         WHERE id=:ADM;
UPDATE public.users SET role_key='dept_staff',  status='active', full_name='Dina Dept',  departments='{Assembly}' WHERE id=:DEP;
UPDATE public.users SET role_key='Production',  status='active', full_name='Ravi Kumar', departments='{Assembly}' WHERE id=:PRD;
INSERT INTO public.machine_log (id, bom_key, bom_label, serial_no, stage, status, created_date, history, current_department) VALUES
  (1101, 'M-11', 'Kneading', 'SN-W1', 'Assembly', 'active', current_date, '[]', 'Assembly'),
  (1102, 'M-11', 'Kneading', 'SN-W2', 'Assembly', 'active', current_date, '[]', 'Assembly');
-- 1102 is ON HOLD (existing path, as the super admin)
SELECT pg_temp.q_user(:SA, $q$SELECT public.machine_append_history(1102,'[{"note":"hold"}]','{"hold_active":true,"hold_reason":"waiting part"}')::text$q$) IS NOT NULL;
SELECT username AS sa_login FROM public.users WHERE id = :SA \gset
SELECT coalesce(max(id), 0) AS audit_before FROM public.audit_log \gset

-- ── 1. the function keeps its shape and its locks ─────────────────────────────
SELECT pg_temp.chk('1 mt_emergency_who is still (text) -> uuid, STABLE, SECURITY DEFINER, search_path=''''',
  (SELECT p.prosecdef AND p.provolatile = 's' AND p.prorettype = 'uuid'::regtype
          AND p.proconfig = ARRAY['search_path=""']
     FROM pg_proc p WHERE p.oid = 'public.mt_emergency_who(text)'::regprocedure));
SELECT pg_temp.chk('1 PUBLIC, anon and authenticated cannot execute mt_emergency_who',
  NOT has_function_privilege('anon', 'public.mt_emergency_who(text)', 'EXECUTE')
  AND NOT has_function_privilege('authenticated', 'public.mt_emergency_who(text)', 'EXECUTE')
  AND NOT EXISTS (SELECT 1 FROM pg_proc p, aclexplode(p.proacl) a
                   WHERE p.oid = 'public.mt_emergency_who(text)'::regprocedure AND a.grantee = 0));
SELECT pg_temp.chk('1 anon call is refused (42501)',
  pg_temp.q_anon($q$SELECT public.mt_emergency_who('Dina Dept')::text$q$) = 'ERR 42501');

-- ── 2. direct resolution ─────────────────────────────────────────────────────
SELECT pg_temp.chk('2 a Super Admin (by full name) resolves to NULL', public.mt_emergency_who('👤 Owner Boss') IS NULL);
SELECT pg_temp.chk('2 a Super Admin (by log-in) resolves to NULL', public.mt_emergency_who(:'sa_login') IS NULL);
SELECT pg_temp.chk('2 an Admin resolves to NULL', public.mt_emergency_who('👤 ada admin') IS NULL);
SELECT pg_temp.chk('2 a department user still resolves to that user', public.mt_emergency_who('👤 Dina Dept') = :DEP::uuid);
SELECT pg_temp.chk('2 a Production user still resolves to that user', public.mt_emergency_who('Ravi Kumar') = :PRD::uuid);

-- ── 3. through the sheet entry point ─────────────────────────────────────────
\set LINES '''[{"id":"EM-202612111501-dd0001","action":"📝 Note","machine":"SN-W1","detail":"by the owner","who":"👤 Owner Boss","at":"2026-12-11T09:31:00.000Z"},{"id":"EM-202612111502-dd0002","action":"⛔ Hold","machine":"SN-W1","detail":"stop it","who":"👤 Ada Admin","at":"2026-12-11T09:32:00.000Z"},{"id":"EM-202612111503-dd0003","action":"▶️ Release hold","machine":"SN-W2","detail":"release it","who":"👤 Owner Boss","at":"2026-12-11T09:33:00.000Z"},{"id":"EM-202612111504-dd0004","action":"📝 Note","machine":"SN-W1","detail":"motor fitted","who":"👤 Dina Dept","at":"2026-12-11T09:34:00.000Z"}]'''
INSERT INTO t_out SELECT 'live', pg_temp.q_anon(format($q$SELECT public.mt_emergency_import(%L, %L::jsonb, false)::text$q$, :KEY, :LINES))::jsonb;
SELECT pg_temp.chk('3 a Note naming a Super Admin is refused with the existing message',
  (pg_temp.res('live', 'EM-202612111501-dd0001') ->> 'status') = 'refused'
  AND (pg_temp.res('live', 'EM-202612111501-dd0001') ->> 'reason') LIKE 'Who "%" is not exactly one active ERP user');
SELECT pg_temp.chk('3 a Hold naming an Admin is refused, machine not on hold',
  (pg_temp.res('live', 'EM-202612111502-dd0002') ->> 'status') = 'refused'
  AND (SELECT NOT hold_active FROM public.machine_log WHERE id = 1101));
SELECT pg_temp.chk('3 a Release naming a Super Admin is refused, machine stays on hold',
  (pg_temp.res('live', 'EM-202612111503-dd0003') ->> 'status') = 'refused'
  AND (SELECT hold_active FROM public.machine_log WHERE id = 1102));
SELECT pg_temp.chk('3 no history line was written by the Super Admin / Admin lines',
  (SELECT count(*) FROM public.machine_log m, jsonb_array_elements(m.history) h
    WHERE h ->> 'entryId' IN ('EM-202612111501-dd0001', 'EM-202612111502-dd0002', 'EM-202612111503-dd0003')) = 0);
SELECT pg_temp.chk('3 no audit row is stamped with the Super Admin or Admin as the actor',
  (SELECT count(*) FROM public.audit_log WHERE id > :audit_before AND user_id IN (:SA::uuid, :ADM::uuid)) = 0);
SELECT pg_temp.chk('3 a Note naming a department user still works (applied, one history line)',
  (pg_temp.res('live', 'EM-202612111504-dd0004') ->> 'status') = 'applied'
  AND (SELECT count(*) FROM public.machine_log m, jsonb_array_elements(m.history) h
        WHERE m.id = 1101 AND h ->> 'entryId' = 'EM-202612111504-dd0004') = 1);
SELECT pg_temp.chk('3 counts: 1 applied, 3 refused',
  (SELECT v -> 'counts' FROM t_out WHERE name = 'live') = '{"applied":1,"needs_review":0,"refused":3,"duplicate":0}'::jsonb);

SELECT CASE WHEN count(*) FILTER (WHERE NOT ok) = 0 THEN 'PASSED ' ELSE 'FAILED ' END || count(*) FILTER (WHERE ok) || '/' || count(*) FROM t_results;
SELECT 'FAIL ' || name FROM t_results WHERE NOT ok;
