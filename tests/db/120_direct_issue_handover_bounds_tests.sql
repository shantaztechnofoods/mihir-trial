-- Tests for migration 120: mt_direct_issue_handover accept clock bounded 1…1440 min + dispatched machines refused
-- (owner 2027-01-01 10:15, security audit). Fail on a database built through 118 only.
--   bash tests/db/build_local_db.sh 120
--   su postgres -c "psql -q -d erp_test -f tests/db/120_direct_issue_handover_bounds_tests.sql" 2>&1 | grep -E "FAIL|PASSED|FAILED"
\set ON_ERROR_STOP off
\pset format unaligned
\pset tuples_only on
CREATE TEMP TABLE t_results (name text, ok boolean);
GRANT ALL ON t_results TO authenticated;
CREATE OR REPLACE FUNCTION pg_temp.chk(p_name text, p_ok boolean) RETURNS void LANGUAGE plpgsql AS $$
BEGIN INSERT INTO t_results VALUES (p_name, coalesce(p_ok,false));
      RAISE NOTICE '%  %', CASE WHEN coalesce(p_ok,false) THEN 'PASS' ELSE 'FAIL' END, p_name; END $$;
CREATE OR REPLACE FUNCTION pg_temp.q_user(p_uid text, p_sql text) RETURNS text LANGUAGE plpgsql AS $$
DECLARE v text;
BEGIN
  PERFORM set_config('request.jwt.claim.sub', p_uid, true);
  PERFORM set_config('request.jwt.claim.role', 'authenticated', true);
  SET LOCAL ROLE authenticated;
  BEGIN EXECUTE p_sql INTO v;
  EXCEPTION WHEN OTHERS THEN v := 'ERR ' || SQLSTATE; END;
  RESET ROLE; PERFORM set_config('request.jwt.claim.sub', '', true); PERFORM set_config('request.jwt.claim.role', '', true);
  RETURN v;
END $$;

\set SA  '''d0000000-0000-0000-0000-000000000001'''
\set STO '''d0000000-0000-0000-0000-000000000002'''
\set STO2 '''d0000000-0000-0000-0000-000000000003'''
\set ASM '''d0000000-0000-0000-0000-000000000004'''
\set MEC '''d0000000-0000-0000-0000-000000000005'''
INSERT INTO auth.users (id, email) VALUES (:SA,'sa@t'),(:STO,'sto@t'),(:STO2,'sto2@t'),(:ASM,'asm@t'),(:MEC,'mec@t');
UPDATE public.users SET role_key='super_admin',   status='active' WHERE id=:SA;
UPDATE public.users SET role_key='Store Manager', status='active', departments='{}' WHERE id=:STO;
UPDATE public.users SET role_key='Store Manager', status='active', departments='{}' WHERE id=:STO2;
UPDATE public.users SET role_key='dept_staff',    status='active', departments='{Assembly}' WHERE id=:ASM;
UPDATE public.users SET role_key='dept_staff',    status='active', departments='{Mechanical}' WHERE id=:MEC;

-- Fresh Direct Production machines issued by the store keeper (owner-inserted; created_by = STO).
INSERT INTO public.machine_log (id,bom_key,bom_label,serial_no,stage,status,created_date,history,current_department,rack_slot,created_by) VALUES
 (1201,'M-10','K','SN-1201','Assembly','active',current_date,'[]','Assembly',NULL,:STO),
 (1202,'M-10','K','SN-1202','Assembly','active',current_date,'[]','Assembly',NULL,:STO),
 (1203,'M-10','K','SN-1203','Assembly','active',current_date,'[]','Assembly',NULL,:STO),
 (1204,'M-10','K','SN-1204','Assembly','active',current_date,'[]','Assembly',NULL,:STO),
 (1205,'M-10','K','SN-1205','Assembly','active',current_date,'[]','Assembly',NULL,:STO),
 (1206,'M-10','K','SN-1206','Assembly','active',current_date,'[]','Assembly',NULL,:STO);
-- 1206 is dispatched (114's summary column; NULL = not dispatched).
UPDATE public.machine_log SET dispatch = '{"gatePassNo":"GP-1","vehicle":"GJ01AB1234"}'::jsonb WHERE id = 1206;

CREATE OR REPLACE FUNCTION pg_temp.send_t(p_uid text, p_mid int, p_t text) RETURNS text LANGUAGE sql AS $f$
  SELECT pg_temp.q_user(p_uid, format($q$SELECT (public.mt_direct_issue_handover(%s, %s)->>'accept_timeout_minutes')$q$, p_mid, p_t)) $f$;

SELECT pg_temp.chk('a huge accept timeout is capped at 1440 minutes (24 h)', pg_temp.send_t(:STO, 1201, '2147483647') = '1440');
SELECT pg_temp.chk('1441 minutes is capped at 1440', pg_temp.send_t(:STO, 1202, '1441') = '1440');
SELECT pg_temp.chk('0 / negative becomes 1 minute', pg_temp.send_t(:STO, 1203, '-5') = '1');
SELECT pg_temp.chk('NULL keeps the 120-minute default', pg_temp.send_t(:STO, 1204, 'NULL') = '120');
SELECT pg_temp.chk('an ordinary 90 minutes is kept as 90', pg_temp.send_t(:STO, 1205, '90') = '90');
SELECT pg_temp.chk('stored row carries the capped value',
  (SELECT accept_timeout_minutes = 1440 FROM public.handover_events WHERE machine_id = 1201));
SELECT pg_temp.chk('a dispatched machine is refused (22023)', pg_temp.send_t(:STO, 1206, '120') LIKE 'ERR 22023');
SELECT pg_temp.chk('no hand-over was written for the dispatched machine',
  (SELECT count(*) = 0 FROM public.handover_events WHERE machine_id = 1206));
SELECT pg_temp.chk('Assembly staff still cannot call it (no outward.bom)', pg_temp.send_t(:ASM, 1202, '120') LIKE 'ERR 42501');
SELECT pg_temp.chk('anon still cannot execute', (SELECT NOT has_function_privilege('anon', 'public.mt_direct_issue_handover(bigint,integer)', 'EXECUTE')));
SELECT pg_temp.chk('authenticated can execute', (SELECT has_function_privilege('authenticated', 'public.mt_direct_issue_handover(bigint,integer)', 'EXECUTE')));
SELECT pg_temp.chk('function is SECURITY DEFINER with a fixed search_path',
  (SELECT p.prosecdef AND array_to_string(p.proconfig, ',') LIKE '%search_path=public%' FROM pg_proc p WHERE p.proname = 'mt_direct_issue_handover'));
SELECT 'FAILED: ' || count(*) FROM t_results WHERE NOT ok;
SELECT 'PASSED: ' || count(*) FROM t_results WHERE ok;
