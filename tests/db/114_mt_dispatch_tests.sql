-- Tests for migration 114: Dispatch + gate pass (owner 2026-12-18 11:18 IST, item 11).
--   bash tests/db/build_local_db.sh 114
--   su postgres -c "psql -q -d erp_test -f tests/db/114_mt_dispatch_tests.sql" 2>&1 | grep -E "FAIL|PASSED|FAILED"
-- On a build without 114 every check fails (no functions, no column).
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
  PERFORM set_config('request.jwt.claim.sub', p_uid, true);
  PERFORM set_config('request.jwt.claim.role', 'authenticated', true);
  SET LOCAL ROLE authenticated;
  BEGIN EXECUTE p_sql; v := '00000';
  EXCEPTION WHEN OTHERS THEN v := SQLSTATE || ' ' || SQLERRM; END;
  RESET ROLE; PERFORM set_config('request.jwt.claim.sub', '', true); PERFORM set_config('request.jwt.claim.role', '', true);
  RETURN v;
END $$;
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

\set SA  '''c0000000-0000-0000-0000-000000000001'''
\set ADM '''c0000000-0000-0000-0000-000000000002'''
\set TRI '''c0000000-0000-0000-0000-000000000003'''
\set PRD '''c0000000-0000-0000-0000-000000000004'''
\set MEC '''c0000000-0000-0000-0000-000000000005'''
\set PH  '''c0000000-0000-0000-0000-000000000004'''
\set MEC '''c0000000-0000-0000-0000-000000000005'''
\set DIS '''c0000000-0000-0000-0000-000000000007'''
INSERT INTO auth.users (id, email) VALUES (:SA,'sa@t'),(:ADM,'adm@t'),(:PH,'ph@t'),(:MEC,'mec@t'),(:DIS,'dis@t');
UPDATE public.users SET role_key='super_admin', status='active' WHERE id=:SA;
UPDATE public.users SET role_key='Admin',       status='active' WHERE id=:ADM;
UPDATE public.users SET role_key='Production Head', status='active', full_name='Head' WHERE id=:PH;
UPDATE public.users SET role_key='dept_staff',  status='active', departments='{Mechanical}' WHERE id=:MEC;
UPDATE public.users SET role_key='Admin',       status='disabled' WHERE id=:DIS;
INSERT INTO public.machine_log (id,bom_key,bom_label,serial_no,stage,status,created_date,history,current_department) VALUES
 (811,'M-10','K','SN-811','Ready','completed',current_date,'[]','Ready'),
 (812,'M-10','K','SN-812','Ready','completed',current_date,'[]','Ready'),
 (813,'M-10','K','SN-813','Trial','active',current_date,'[]','Trial'),
 (814,'M-10','K','SN-814','Mechanical','active',current_date,'[]','Mechanical');
CREATE OR REPLACE FUNCTION pg_temp.dsp(p_uid text, p_mid int, p_vehicle text DEFAULT 'GJ05AB1234') RETURNS text LANGUAGE sql AS $f$
  SELECT pg_temp.q_user(p_uid, format($q$SELECT public.dispatch_machine(%s, jsonb_build_object('vehicleNo', %L, 'signatureSvg', '<svg>s</svg>', 'customer', 'ACME', 'dispatchDate', '2026-12-18'))->>'gatePassNo'$q$, p_mid, p_vehicle)) $f$;
CREATE OR REPLACE FUNCTION pg_temp.undo(p_uid text, p_mid int, p_why text) RETURNS text LANGUAGE sql AS $f$
  SELECT pg_temp.q_user(p_uid, format($q$SELECT public.undo_machine_dispatch(%s, %L)->>'gatePassNo'$q$, p_mid, p_why)) $f$;
CREATE OR REPLACE FUNCTION pg_temp.gp(n int) RETURNS text LANGUAGE sql AS $f$ SELECT 'GP-' || extract(year FROM (now() AT TIME ZONE 'Asia/Kolkata'))::int || '-' || lpad(n::text, 4, '0') $f$;

SELECT pg_temp.chk('Admin and Production Head roles have machines.dispatch', (SELECT bool_and((actions->'machines'->>'dispatch')::boolean) FROM public.roles WHERE key IN ('Admin','Production Head')));
SELECT pg_temp.chk('no other role got machines.dispatch', (SELECT count(*)=0 FROM public.roles WHERE key NOT IN ('Admin','Production Head') AND (actions->'machines'->>'dispatch')::boolean));
SELECT pg_temp.chk('dept_staff cannot dispatch', pg_temp.dsp(:MEC, 811) = 'ERR 42501');
SELECT pg_temp.chk('disabled admin cannot dispatch', pg_temp.dsp(:DIS, 811) = 'ERR 42501');
SELECT pg_temp.chk('anon cannot call dispatch_machine', NOT has_function_privilege('anon', 'public.dispatch_machine(bigint,jsonb,text)', 'EXECUTE'));
SELECT pg_temp.chk('a machine not Ready is refused', pg_temp.dsp(:ADM, 813) = 'ERR P0001');
SELECT pg_temp.chk('vehicle number required', pg_temp.dsp(:ADM, 811, ' ') = 'ERR 22023');
SELECT pg_temp.chk('Production Head dispatches: GP-<year>-0001', pg_temp.dsp(:PH, 811) = pg_temp.gp(1));
SELECT pg_temp.chk('second dispatch of the same machine refused', pg_temp.dsp(:ADM, 811) = 'ERR P0001');
SELECT pg_temp.chk('machine_log.dispatch set, stage/status unchanged', (SELECT dispatch->>'gatePassNo' = pg_temp.gp(1) AND stage='Ready' AND status='completed' AND dispatch->>'vehicleNo'='GJ05AB1234' FROM public.machine_log WHERE id=811));
SELECT pg_temp.chk('audit row machine_dispatched written', (SELECT count(*)=1 FROM public.audit_log WHERE type='machine_dispatched' AND ref='M-10' AND serial_no='SN-811'));
SELECT pg_temp.chk('direct UPDATE of machine_log.dispatch refused (Admin)', pg_temp.as_user(:ADM, $$UPDATE public.machine_log SET dispatch = NULL WHERE id = 811$$) LIKE '42501%');
SELECT pg_temp.chk('gate_pass_counters not readable by app users', pg_temp.q_user(:ADM, 'SELECT count(*)::text FROM public.gate_pass_counters') = 'ERR 42501');
SELECT pg_temp.chk('Production Head cannot undo', pg_temp.undo(:PH, 811, 'wrong truck') = 'ERR 42501');
SELECT pg_temp.chk('undo needs a reason', pg_temp.undo(:ADM, 811, ' ') = 'ERR 22023');
SELECT pg_temp.chk('Admin undoes with a reason', pg_temp.undo(:ADM, 811, 'wrong truck') = pg_temp.gp(1));
SELECT pg_temp.chk('after undo: dispatch NULL, record kept as undone', (SELECT dispatch IS NULL FROM public.machine_log WHERE id=811) AND (SELECT undone_at IS NOT NULL AND undo_reason='wrong truck' FROM public.machine_dispatches WHERE gate_pass_no = pg_temp.gp(1)));
SELECT pg_temp.chk('re-dispatch gets a NEW number (never reused)', pg_temp.dsp(:SA, 811) = pg_temp.gp(2));
SELECT pg_temp.chk('Super Admin dispatches another: next number', pg_temp.dsp(:SA, 812) = pg_temp.gp(3));
SELECT pg_temp.chk('Admin sees dispatch records', pg_temp.q_user(:ADM, 'SELECT count(*)::text FROM public.machine_dispatches') = '3');
SELECT 'FAILED: ' || count(*) FROM t_results WHERE NOT ok;
SELECT 'PASSED: ' || count(*) FROM t_results WHERE ok;
