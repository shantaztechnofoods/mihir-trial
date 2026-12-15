-- Tests for migration 109: Admin can Unjoin a machine left in Trial after a half-finished group
-- send (daily sweep 2026-12-15, #617). Runs against erp_test built with 001..109:
--   bash tests/db/build_local_db.sh 109
--   su postgres -c "psql -q -d erp_test -f tests/db/109_mt_trial_group_leave_partly_sent_tests.sql" 2>&1 | grep -E 'FAIL|PASSED|FAILED'
-- On a 108 build the "Admin unjoins" checks fail (104 refuses while any machine was sent on).
\set ON_ERROR_STOP off
\pset format unaligned
\pset tuples_only on
CREATE TEMP TABLE t_results (name text, ok boolean);
CREATE OR REPLACE FUNCTION pg_temp.chk(p_name text, p_ok boolean) RETURNS void LANGUAGE plpgsql AS $$
BEGIN INSERT INTO t_results VALUES (p_name, coalesce(p_ok,false));
      RAISE NOTICE '%  %', CASE WHEN coalesce(p_ok,false) THEN 'PASS' ELSE 'FAIL' END, p_name; END $$;
CREATE OR REPLACE FUNCTION pg_temp.as_user(p_uid text, p_sql text) RETURNS text LANGUAGE plpgsql AS $$
DECLARE v text;
BEGIN
  PERFORM set_config('request.jwt.claim.sub', p_uid, true); PERFORM set_config('request.jwt.claim.role', 'authenticated', true);
  SET LOCAL ROLE authenticated;
  BEGIN EXECUTE p_sql; v := '00000'; EXCEPTION WHEN OTHERS THEN v := SQLSTATE || ' ' || SQLERRM; END;
  RESET ROLE; PERFORM set_config('request.jwt.claim.sub', '', true); PERFORM set_config('request.jwt.claim.role', '', true);
  RETURN v;
END $$;
CREATE OR REPLACE FUNCTION pg_temp.as_anon(p_sql text) RETURNS text LANGUAGE plpgsql AS $$
DECLARE v text;
BEGIN
  PERFORM set_config('request.jwt.claim.role', 'anon', true);
  SET LOCAL ROLE anon;
  BEGIN EXECUTE p_sql; v := '00000'; EXCEPTION WHEN OTHERS THEN v := SQLSTATE || ' ' || SQLERRM; END;
  RESET ROLE; PERFORM set_config('request.jwt.claim.role', '', true);
  RETURN v;
END $$;

\set SA  '''b0000000-0000-0000-0000-000000000001'''
\set ADM '''b0000000-0000-0000-0000-000000000002'''
\set TRL '''b0000000-0000-0000-0000-000000000003'''
\set ASM '''b0000000-0000-0000-0000-000000000004'''
\set DIS '''b0000000-0000-0000-0000-000000000005'''
\set STO '''b0000000-0000-0000-0000-000000000006'''
INSERT INTO auth.users (id, email) VALUES (:SA,'sa@t'),(:ADM,'adm@t'),(:TRL,'trl@t'),(:ASM,'asm@t'),(:DIS,'dis@t'),(:STO,'sto@t');
UPDATE public.users SET role_key='super_admin', status='active', full_name='Owner SA' WHERE id=:SA;
UPDATE public.users SET role_key='Admin', status='active' WHERE id=:ADM;
UPDATE public.users SET role_key='dept_staff', status='active', departments='{Trial}', full_name='Trial Staff' WHERE id=:TRL;
UPDATE public.users SET role_key='dept_staff', status='active', departments='{Assembly}' WHERE id=:ASM;
UPDATE public.users SET role_key='Admin', status='disabled' WHERE id=:DIS;
UPDATE public.users SET role_key='Store Manager', status='active' WHERE id=:STO;
-- 501 M-40 + 502 R-40 joined in Trial; 503 M-50 + 504 R-50 joined; 505 M-60 + 506 R-60 joined.
INSERT INTO public.machine_log (id,bom_key,bom_label,serial_no,stage,status,created_date,history,current_department) VALUES
 (501,'M-40','K','SZKM401026180','Trial','active',current_date,'[]','Trial'),
 (502,'R-40','R','SZKR401126180','Trial','active',current_date,'[]','Trial'),
 (503,'M-50','K','SZKM501026181','Trial','active',current_date,'[]','Trial'),
 (504,'R-50','R','SZKR501126181','Trial','active',current_date,'[]','Trial'),
 (505,'M-60','K','SZKM601026182','Trial','active',current_date,'[]','Trial'),
 (506,'R-60','R','SZKR601126182','Trial','active',current_date,'[]','Trial');
SELECT pg_temp.chk('setup: three pairs joined', pg_temp.as_user(:SA,'SELECT public.join_trial_group(501,502)') = '00000'
  AND pg_temp.as_user(:SA,'SELECT public.join_trial_group(503,504)') = '00000'
  AND pg_temp.as_user(:SA,'SELECT public.join_trial_group(505,506)') = '00000');
-- Half-finished send: 501 sent to Ready AND accepted there (the stuck case); 503 sent, Ready not accepted yet.
UPDATE public.machine_log SET stage='Ready', current_department='Ready', status='completed' WHERE id=501;
INSERT INTO public.handover_events (machine_id, bom_key, serial_no, from_department, to_department, status, sent_by, expected_duration_minutes, actual_duration_minutes, accept_timeout_minutes)
 VALUES (503,'M-50','SZKM501026181','Trial','Ready','pending',:SA,0,0,120);
UPDATE public.machine_log SET pending_handover_id = (SELECT max(id) FROM public.handover_events) WHERE id=503;
-- 505 went back to Electrical (not a Ready send): still refused for everyone.
UPDATE public.machine_log SET stage='Electrical', current_department='Electrical' WHERE id=505;

SELECT pg_temp.chk('Trial staff (not Admin) still refused on a partly sent group', pg_temp.as_user(:TRL,'SELECT public.leave_trial_group(502)') LIKE '55000%no longer%');
SELECT pg_temp.chk('Admin unjoins R-40 after M-40 was accepted in Ready', pg_temp.as_user(:ADM,'SELECT public.leave_trial_group(502)') = '00000');
SELECT pg_temp.chk('only R-40 left the group; M-40 (Ready) keeps its id',
  (SELECT trial_group_id IS NULL FROM public.machine_log WHERE id=502) AND (SELECT trial_group_id IS NOT NULL FROM public.machine_log WHERE id=501));
SELECT pg_temp.chk('audit row written with partlySent', (SELECT count(*)=1 FROM public.audit_log WHERE type='machine_pair_unjoined' AND (details->>'machineId')='502' AND (details->>'partlySent')='true'));
SELECT pg_temp.chk('Super Admin unjoins R-50 while M-50 waits for Ready acceptance', pg_temp.as_user(:SA,'SELECT public.leave_trial_group(504)') = '00000');
SELECT pg_temp.chk('only R-50 left; M-50 (hand-over to Ready waiting) keeps its id', (SELECT trial_group_id IS NULL FROM public.machine_log WHERE id=504) AND (SELECT trial_group_id IS NOT NULL FROM public.machine_log WHERE id=503));
SELECT pg_temp.chk('the machine already sent cannot be unjoined', pg_temp.as_user(:SA,'SELECT public.leave_trial_group(503)') LIKE '55000%no longer%');
SELECT pg_temp.chk('partner moved to Electrical (not Ready): Admin still refused', pg_temp.as_user(:ADM,'SELECT public.leave_trial_group(506)') LIKE '55000%no longer%');
SELECT pg_temp.chk('M-60 + R-60 still joined', (SELECT count(*)=2 FROM public.machine_log WHERE id IN (505,506) AND trial_group_id IS NOT NULL));
SELECT pg_temp.chk('stage, department, hand-over untouched by unjoin',
  (SELECT stage='Trial' AND current_department='Trial' AND pending_handover_id IS NULL FROM public.machine_log WHERE id=502)
  AND (SELECT pending_handover_id IS NOT NULL FROM public.machine_log WHERE id=503));
SELECT pg_temp.chk('anon still cannot call leave_trial_group; SECURITY DEFINER kept', pg_temp.as_anon('SELECT public.leave_trial_group(506)') LIKE '42501%'
  AND (SELECT prosecdef FROM pg_proc WHERE proname='leave_trial_group'));

SELECT 'FAILED: ' || count(*) FROM t_results WHERE NOT ok;
SELECT 'PASSED: ' || count(*) FROM t_results WHERE ok;
