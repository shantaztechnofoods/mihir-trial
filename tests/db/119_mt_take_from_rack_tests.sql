-- Tests for migration 119: the receiving department takes its machine off the rack (owner 2027-01-01 09:43 IST).
--   bash tests/db/build_local_db.sh 119
--   su postgres -c "psql -q -d erp_test -f tests/db/119_mt_take_from_rack_tests.sql" 2>&1 | grep -E "FAIL|PASSED|FAILED"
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

\set SA   '''e0000000-0000-0000-0000-000000000001'''
\set PH   '''e0000000-0000-0000-0000-000000000002'''
\set ASM  '''e0000000-0000-0000-0000-000000000003'''
\set MEC  '''e0000000-0000-0000-0000-000000000004'''
\set MEC2 '''e0000000-0000-0000-0000-000000000005'''
\set ELE  '''e0000000-0000-0000-0000-000000000006'''
\set OFF  '''e0000000-0000-0000-0000-000000000007'''
\set STO  '''e0000000-0000-0000-0000-000000000008'''
\set NUL  '''e0000000-0000-0000-0000-000000000009'''
INSERT INTO auth.users (id, email) VALUES (:SA,'sa@t'),(:PH,'ph@t'),(:ASM,'asm@t'),(:MEC,'mec@t'),(:MEC2,'mec2@t'),(:ELE,'ele@t'),(:OFF,'off@t'),(:STO,'sto@t'),(:NUL,'nul@t');
UPDATE public.users SET role_key='super_admin',     status='active' WHERE id=:SA;
UPDATE public.users SET role_key='Production Head', status='active', departments='{}' WHERE id=:PH;
UPDATE public.users SET role_key='dept_staff',      status='active', departments='{Assembly}' WHERE id=:ASM;
UPDATE public.users SET role_key='dept_staff',      status='active', departments='{Mechanical}' WHERE id=:MEC;
UPDATE public.users SET role_key='dept_staff',      status='active', departments='{Mechanical}' WHERE id=:MEC2;
UPDATE public.users SET role_key='dept_staff',      status='active', departments='{Electrical}' WHERE id=:ELE;
UPDATE public.users SET role_key='dept_staff',      status='disabled', departments='{Mechanical}' WHERE id=:OFF;
UPDATE public.users SET role_key='Store Manager',   status='active', departments='{}' WHERE id=:STO;
UPDATE public.users SET role_key='dept_staff',      status='active', departments=ARRAY[NULL,'Electrical']::text[] WHERE id=:NUL;

-- Machines assembled and put back on their rack (Assembly → Mechanical, waiting for release).
INSERT INTO public.machine_log (id,bom_key,bom_label,serial_no,stage,status,created_date,history,current_department,rack_slot) VALUES
 (1191,'M-10','K','SN-1191','Assembly','active',current_date,'[]','Assembly','M-10-1#1'),
 (1192,'M-10','K','SN-1192','Assembly','active',current_date,'[]','Assembly','M-10-1#2'),
 (1193,'M-15','K','SN-1193','Assembly','active',current_date,'[]','Assembly','M-15-1#1'),
 (1194,'M-10','K','SN-1194','Assembly','active',current_date,'[]','Assembly',NULL),
 (1195,'M-15','K','SN-1195','Assembly','active',current_date,'[]','Assembly','M-15-1#2');
INSERT INTO public.handover_events (id,machine_id,bom_key,serial_no,from_department,to_department,sent_by,sent_at,expected_duration_minutes,actual_duration_minutes,status,accept_timeout_minutes,release_required) VALUES
 (11910,1191,'M-10','SN-1191','Assembly','Mechanical',:ASM,now(),60,50,'pending',120,true),
 (11920,1192,'M-10','SN-1192','Assembly','Mechanical',:ASM,now(),60,50,'pending',120,true),
 (11930,1193,'M-15','SN-1193','Assembly','Mechanical',:ASM,now(),60,50,'pending',120,true),
 (11940,1194,'M-10','SN-1194','Assembly','Mechanical',:ASM,now(),60,50,'pending',120,false),
 (11950,1195,'M-15','SN-1195','Assembly','Mechanical',:ASM,now(),60,50,'pending',120,true);
UPDATE public.machine_log SET pending_handover_id = id * 10 WHERE id BETWEEN 1191 AND 1195;
UPDATE public.machine_log SET hold_active = true, hold_reason = 'Part not arrived' WHERE id = 1193;

CREATE OR REPLACE FUNCTION pg_temp.take(p_uid text, p_hid bigint) RETURNS text LANGUAGE sql AS $f$
  SELECT pg_temp.q_user(p_uid, format($q$SELECT (public.mt_take_from_rack(%s)->>'released_by')$q$, p_hid)) $f$;

-- Owner 2027-01-01 12:13: Mechanical must SEE its parked machines (existing department RLS, nothing widened).
INSERT INTO public.machine_log (id,bom_key,bom_label,serial_no,stage,status,created_date,history,current_department,rack_slot) VALUES
 (1196,'M-20','K','SN-1196','BOM Issued','active',current_date,'[]','BOM Issued','M-20-1#1');
SELECT pg_temp.chk('Mechanical staff sees the parked hand-over (to Mechanical) under the existing select policy',
  pg_temp.q_user(:MEC, $q$SELECT count(*)::text FROM public.handover_events WHERE id IN (11910,11920)$q$) = '2');
SELECT pg_temp.chk('Mechanical staff sees the parked machine (machine_in_scope via its hand-over)',
  pg_temp.q_user(:MEC, $q$SELECT count(*)::text FROM public.machine_log WHERE id IN (1191,1192)$q$) = '2');
SELECT pg_temp.chk('documented limit: a filled rack machine not yet handed to Mechanical stays out of Mechanical''s scope (its crate reads Empty there)',
  pg_temp.q_user(:MEC, $q$SELECT count(*)::text FROM public.machine_log WHERE id = 1196$q$) = '0');
-- The old direct UPDATE path stays closed for Mechanical staff (policy handover_events_release NOT widened).
SELECT pg_temp.chk('Mechanical staff still cannot stamp released_at directly (policy unchanged)',
  pg_temp.q_user(:MEC, $q$WITH u AS (UPDATE public.handover_events SET released_at=now(), released_by=auth.uid() WHERE id=11910 RETURNING id) SELECT count(*)::text FROM u$q$) IN ('0','ERR 42501'));
-- Refusals
SELECT pg_temp.chk('anon cannot execute', (SELECT NOT has_function_privilege('anon', 'public.mt_take_from_rack(bigint)', 'EXECUTE')));
SELECT pg_temp.chk('authenticated may execute', (SELECT has_function_privilege('authenticated', 'public.mt_take_from_rack(bigint)', 'EXECUTE')));
SELECT pg_temp.chk('Electrical staff (not the receiving department) is refused', pg_temp.take(:ELE, 11910) LIKE 'ERR 42501');
SELECT pg_temp.chk('Assembly staff (the sender) is refused', pg_temp.take(:ASM, 11910) LIKE 'ERR 42501');
SELECT pg_temp.chk('a disabled Mechanical login is refused', pg_temp.take(:OFF, 11910) LIKE 'ERR 42501');
SELECT pg_temp.chk('a store keeper is refused', pg_temp.take(:STO, 11910) LIKE 'ERR 42501');
SELECT pg_temp.chk('a login whose departments hold a NULL entry (not Mechanical) is refused — fails closed', pg_temp.take(:NUL, 11910) LIKE 'ERR 42501');
SELECT pg_temp.chk('a machine ON HOLD is refused', pg_temp.take(:MEC, 11930) LIKE 'ERR 42501');
SELECT pg_temp.chk('a hand-over that does not need a rack release is refused', pg_temp.take(:MEC, 11940) LIKE 'ERR 22023');
SELECT pg_temp.chk('an unknown hand-over is refused', pg_temp.take(:MEC, 999999) LIKE 'ERR P0002');
SELECT pg_temp.chk('refusals changed nothing', (SELECT count(*)=0 FROM public.handover_events WHERE id IN (11910,11930,11940) AND released_at IS NOT NULL));
-- Mechanical staff takes it
SELECT pg_temp.chk('Mechanical staff takes the machine from the rack', pg_temp.take(:MEC, 11910) = trim(both '''' from :MEC));
SELECT pg_temp.chk('hand-over released by the caller, still pending (accept is separate)',
  (SELECT released_at IS NOT NULL AND released_by = :MEC AND status = 'pending' FROM public.handover_events WHERE id = 11910));
SELECT pg_temp.chk('the rack unit is empty again', (SELECT rack_slot IS NULL FROM public.machine_log WHERE id = 1191));
SELECT pg_temp.chk('a second take is refused (another Mechanical login, same machine)', pg_temp.take(:MEC2, 11910) LIKE 'ERR 22023');
SELECT pg_temp.chk('Mechanical staff then accepts through the existing accept policy',
  pg_temp.q_user(:MEC, $q$WITH u AS (UPDATE public.handover_events SET status='accepted',accepted_by=auth.uid(),accepted_at=now() WHERE id=11910 AND status='pending' RETURNING id) SELECT count(*)::text FROM u$q$) = '1');
SELECT pg_temp.chk('Mechanical staff then moves the machine into Mechanical (existing update policy)',
  pg_temp.q_user(:MEC, $q$WITH u AS (UPDATE public.machine_log SET stage='Mechanical', current_department='Mechanical', pending_handover_id=NULL, department_entered_at=now() WHERE id=1191 RETURNING id) SELECT count(*)::text FROM u$q$) = '1');
SELECT pg_temp.chk('an accepted hand-over cannot be taken again', pg_temp.take(:MEC, 11910) LIKE 'ERR 22023');
-- The Production Head / super admin keep their own path and may also use the function
SELECT pg_temp.chk('Production Head (machines.release) may still release directly (Send off rack unchanged)',
  pg_temp.q_user(:PH, $q$WITH u AS (UPDATE public.handover_events SET released_at=now(), released_by=auth.uid() WHERE id=11920 AND released_at IS NULL RETURNING id) SELECT count(*)::text FROM u$q$) = '1');
SELECT pg_temp.chk('Production Head (release, no department / no accept) cannot use the take function — it could not accept', pg_temp.take(:PH, 11950) LIKE 'ERR 42501');
UPDATE public.users SET overrides = jsonb_build_object('actions', jsonb_build_object('machines', jsonb_build_object('configDept', true, 'accept', true))) WHERE id = :ELE;
SELECT pg_temp.chk('configDept + accept but NOT in Mechanical is refused (no release without a possible accept)', pg_temp.take(:ELE, 11950) LIKE 'ERR 42501');
SELECT pg_temp.chk('super admin may take through the function', pg_temp.take(:SA, 11950) = trim(both '''' from :SA));
SELECT pg_temp.chk('the held machine is still on its rack and unreleased', (SELECT h.released_at IS NULL AND m.rack_slot = 'M-15-1#1' FROM public.handover_events h JOIN public.machine_log m ON m.id=h.machine_id WHERE h.id=11930));
SELECT 'FAILED: ' || count(*) FROM t_results WHERE NOT ok;
SELECT 'PASSED: ' || count(*) FROM t_results WHERE ok;
