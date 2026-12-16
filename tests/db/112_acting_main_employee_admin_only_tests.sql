-- Tests for migration 112 (SEC-003): only Admin / Super Admin may insert a hand-over whose
-- Main Employee is someone other than the sender (the "Acting Main Employee").
--   bash tests/db/build_local_db.sh 110
--   su postgres -c "psql -q -d erp_test -f tests/db/112_acting_main_employee_admin_only_tests.sql" 2>&1 | grep -E "FAIL|PASSED|FAILED"
-- The file records the "acting" sends BEFORE applying 112 (they succeed: the hole), then applies 112.
\set ON_ERROR_STOP off
\pset format unaligned
\pset tuples_only on
CREATE TEMP TABLE t_results (name text, ok boolean);
CREATE OR REPLACE FUNCTION pg_temp.chk(p_name text, p_ok boolean) RETURNS void LANGUAGE plpgsql AS $$
BEGIN INSERT INTO t_results VALUES (p_name, coalesce(p_ok,false));
      RAISE NOTICE '%  %', CASE WHEN coalesce(p_ok,false) THEN 'PASS' ELSE 'FAIL' END, p_name; END $$;
-- Runs p_sql as an API caller (anon when p_uid = ''); returns the text result or 'ERR <sqlstate>'.
-- p_keep = false: the statement is rolled back (raises after it ran) and 'ok' is returned.
CREATE OR REPLACE FUNCTION pg_temp.q_user(p_uid text, p_sql text, p_keep boolean DEFAULT false) RETURNS text LANGUAGE plpgsql AS $$
DECLARE v text;
BEGIN
  PERFORM set_config('request.jwt.claim.sub', p_uid, true);
  PERFORM set_config('request.jwt.claim.role', CASE WHEN p_uid = '' THEN 'anon' ELSE 'authenticated' END, true);
  IF p_uid = '' THEN SET LOCAL ROLE anon; ELSE SET LOCAL ROLE authenticated; END IF;
  BEGIN
    EXECUTE p_sql INTO v;
    IF NOT p_keep THEN RAISE EXCEPTION USING ERRCODE = 'P0112', MESSAGE = 'ok'; END IF;
    v := coalesce(v, 'ok');
  EXCEPTION WHEN OTHERS THEN
    v := CASE WHEN SQLSTATE = 'P0112' THEN 'ok' ELSE 'ERR ' || SQLSTATE END;
  END;
  RESET ROLE; PERFORM set_config('request.jwt.claim.sub', '', true); PERFORM set_config('request.jwt.claim.role', '', true);
  RETURN v;
END $$;

\set SA  '''d1120000-0000-0000-0000-000000000001'''
\set ADM '''d1120000-0000-0000-0000-000000000002'''
\set PRD '''d1120000-0000-0000-0000-000000000003'''
\set DEP '''d1120000-0000-0000-0000-000000000004'''
\set WRK '''d1120000-0000-0000-0000-000000000005'''
\set DIS '''d1120000-0000-0000-0000-000000000006'''
INSERT INTO auth.users (id, email) VALUES (:SA,'sa@t'),(:ADM,'adm@t'),(:PRD,'prd@t'),(:DEP,'dep@t'),(:WRK,'wrk@t'),(:DIS,'dis@t');
UPDATE public.users SET role_key='super_admin', status='active',   departments='{}'           WHERE id=:SA;
UPDATE public.users SET role_key='Admin',       status='active',   departments='{}'           WHERE id=:ADM;
UPDATE public.users SET role_key='Production',  status='active',   departments='{Mechanical}' WHERE id=:PRD;
UPDATE public.users SET role_key='dept_staff',  status='active',   departments='{Mechanical}' WHERE id=:DEP;
UPDATE public.users SET role_key='dept_staff',  status='active',   departments='{Mechanical}' WHERE id=:WRK;
UPDATE public.users SET role_key='Admin',       status='disabled', departments='{}'           WHERE id=:DIS;

INSERT INTO public.machine_log (id,bom_key,bom_label,serial_no,stage,status,created_date,history,current_department)
SELECT g, 'M-12', 'K', 'SN-' || g, 'Mechanical', 'active', current_date, '[]', 'Mechanical' FROM generate_series(1121, 1140) g;

-- A Finish & Transfer insert exactly as handoverStore.createHandover sends it (Mechanical → Electrical).
CREATE OR REPLACE FUNCTION pg_temp.send(p_uid text, p_mid int, p_main text) RETURNS text LANGUAGE sql AS $f$
  SELECT pg_temp.q_user(p_uid, format($q$INSERT INTO public.handover_events
      (machine_id,bom_key,serial_no,from_department,to_department,sent_by,expected_duration_minutes,actual_duration_minutes,
       status,accept_timeout_minutes,release_required,main_employee_id,main_employee_ref)
    VALUES (%s,'M-12','SN-%s','Mechanical','Electrical',%L,60,50,'pending',120,false,%s,%s) RETURNING 'ok'$q$,
    p_mid, p_mid, p_uid, coalesce(quote_literal(p_main) || '::uuid', 'NULL'), coalesce(quote_literal(p_main), 'NULL')))
$f$;

-- ── BEFORE 112: the hole (a non-admin names another worker as Main Employee) ──
SELECT pg_temp.chk('before 112: Production CAN name another worker as Main Employee (SEC-003 hole reproduced)',
  pg_temp.send(:PRD, 1121, :WRK) = 'ok');
SELECT pg_temp.chk('before 112: dept_staff CAN name another worker as Main Employee (SEC-003 hole reproduced)',
  pg_temp.send(:DEP, 1121, :WRK) = 'ok');

\o /dev/null
\i supabase/migrations/112_acting_main_employee_admin_only.sql
\o

-- ── AFTER 112 ──
SELECT pg_temp.chk('policy exists: RESTRICTIVE, INSERT, TO authenticated',
  EXISTS (SELECT 1 FROM pg_policies WHERE tablename='handover_events' AND policyname='handover_events_main_employee_admin'
           AND permissive='RESTRICTIVE' AND cmd='INSERT' AND roles='{authenticated}'));
SELECT pg_temp.chk('insert_sender policy unchanged (still the only permissive INSERT policy)',
  (SELECT count(*) FROM pg_policies WHERE tablename='handover_events' AND cmd='INSERT' AND permissive='PERMISSIVE') = 1
  AND (SELECT with_check FROM pg_policies WHERE tablename='handover_events' AND policyname='handover_events_insert_sender')
      = '((sent_by = ( SELECT auth.uid() AS uid)) AND ( SELECT has_permission(''machines''::text, ''finishTransfer''::text) AS has_permission) AND in_dept(from_department))');

-- Refused: non-admins naming someone else, a disabled admin, anon.
SELECT pg_temp.chk('Production naming another worker as Main Employee: refused (42501)', pg_temp.send(:PRD, 1122, :WRK) = 'ERR 42501');
SELECT pg_temp.chk('dept_staff naming another worker as Main Employee: refused (42501)', pg_temp.send(:DEP, 1122, :WRK) = 'ERR 42501');
SELECT pg_temp.chk('dept_staff naming the Super Admin as Main Employee: refused (42501)', pg_temp.send(:DEP, 1122, :SA) = 'ERR 42501');
SELECT pg_temp.chk('disabled Admin naming another worker: refused', pg_temp.send(:DIS, 1122, :WRK) LIKE 'ERR %');
SELECT pg_temp.chk('anon: refused', pg_temp.send('', 1122, :WRK) LIKE 'ERR %');

-- Unchanged for allowed users (exactly what the app sends).
SELECT pg_temp.chk('Production, Main Employee = himself (normal Finish & Transfer): allowed', pg_temp.send(:PRD, 1123, :PRD) = 'ok');
SELECT pg_temp.chk('dept_staff, Main Employee = himself: allowed', pg_temp.send(:DEP, 1124, :DEP) = 'ok');
SELECT pg_temp.chk('dept_staff, no Main Employee (Trial → Ready style, NULL): allowed', pg_temp.send(:DEP, 1125, NULL) = 'ok');
SELECT pg_temp.chk('Admin assigns an Acting Main Employee (another worker): allowed', pg_temp.send(:ADM, 1126, :WRK) = 'ok');
SELECT pg_temp.chk('Super Admin assigns an Acting Main Employee: allowed', pg_temp.send(:SA, 1127, :WRK) = 'ok');
SELECT pg_temp.chk('Admin, Main Employee = himself: allowed', pg_temp.send(:ADM, 1128, :ADM) = 'ok');
UPDATE public.roles SET actions = jsonb_set(actions, '{machines,finishTransfer}', 'false'::jsonb) WHERE key='dept_staff';
SELECT pg_temp.chk('dept_staff without Finish & Transfer is still refused by insert_sender (unchanged)', pg_temp.send(:DEP, 1129, :DEP) = 'ERR 42501');
UPDATE public.roles SET actions = jsonb_set(actions, '{machines,finishTransfer}', 'true'::jsonb) WHERE key='dept_staff';

-- UPDATE path: main_employee_id cannot be changed afterwards by a non-service caller (053 update guard).
INSERT INTO public.handover_events (machine_id,bom_key,serial_no,from_department,to_department,sent_by,expected_duration_minutes,
  actual_duration_minutes,status,accept_timeout_minutes,release_required,main_employee_id)
VALUES (1131,'M-12','SN-1131','Mechanical','Electrical',:DEP,60,50,'pending',120,false,:DEP);
SELECT pg_temp.chk('UPDATE of main_employee_id to another worker by the sender: refused (053 guard)',
  pg_temp.q_user(:DEP, $q$UPDATE public.handover_events SET main_employee_id = 'd1120000-0000-0000-0000-000000000005' WHERE machine_id = 1131 RETURNING 'ok'$q$) LIKE 'ERR %');
SELECT pg_temp.chk('row 1131 still has the sender as Main Employee',
  (SELECT main_employee_id::text FROM public.handover_events WHERE machine_id = 1131) = 'd1120000-0000-0000-0000-000000000004');

-- Service role (server-side tools, Edge Functions) bypasses RLS as before.
SELECT pg_temp.chk('service_role still bypasses RLS (rolbypassrls) — no change for server-side code',
  (SELECT rolbypassrls FROM pg_roles WHERE rolname = 'service_role'));

-- Rollback file removes exactly the one policy.
\o /dev/null
\i supabase/migrations/112_acting_main_employee_admin_only_rollback.sql
\o
SELECT pg_temp.chk('rollback removes the policy (and only it)',
  NOT EXISTS (SELECT 1 FROM pg_policies WHERE policyname='handover_events_main_employee_admin')
  AND EXISTS (SELECT 1 FROM pg_policies WHERE policyname='handover_events_insert_sender'));

SELECT 'FAILED: ' || count(*) FROM t_results WHERE NOT ok;
SELECT 'PASSED: ' || count(*) FROM t_results WHERE ok;
