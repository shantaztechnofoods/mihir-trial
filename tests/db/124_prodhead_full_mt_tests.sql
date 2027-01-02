-- Tests for migration 124: the Production Head gets FULL Machine Tracker authority (owner 2027-01-01 18:39 "प्रोडक्शन हेड के पास
-- सारी अथॉरिटी रहनी चाहिए मशीन ट्रैकर की"). Only "who may" widens, for the role 'Production Head'; every process rule stays.
--   bash tests/db/build_local_db.sh 124
--   su postgres -c "psql -q -d erp_test -f tests/db/124_prodhead_full_mt_tests.sql" 2>&1 | grep -E "FAIL|PASSED|FAILED"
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
\set ELE  '''e0000000-0000-0000-0000-000000000006'''
\set OFF  '''e0000000-0000-0000-0000-000000000007'''
\set PROD '''e0000000-0000-0000-0000-000000000010'''
\set MREL '''e0000000-0000-0000-0000-000000000011'''
INSERT INTO auth.users (id, email) VALUES (:SA,'sa@t'),(:PH,'ph@t'),(:ASM,'asm@t'),(:MEC,'mec@t'),(:ELE,'ele@t'),(:OFF,'off@t'),(:PROD,'prod@t'),(:MREL,'mrel@t');
UPDATE public.users SET role_key='super_admin',     status='active' WHERE id=:SA;
UPDATE public.users SET role_key='Production Head', status='active', departments='{}' WHERE id=:PH;
UPDATE public.users SET role_key='dept_staff',      status='active', departments='{Assembly}' WHERE id=:ASM;
UPDATE public.users SET role_key='dept_staff',      status='active', departments='{Mechanical}' WHERE id=:MEC;
UPDATE public.users SET role_key='dept_staff',      status='active', departments='{Electrical}' WHERE id=:ELE;
UPDATE public.users SET role_key='Production Head', status='disabled', departments='{}' WHERE id=:OFF;
UPDATE public.users SET role_key='Production',      status='active', departments='{Mechanical}' WHERE id=:PROD;
-- a Mechanical login given release + Finish & Transfer (review L1): keeps its department rule in fit_pending_part
UPDATE public.users SET role_key='Production',      status='active', departments='{Mechanical}', overrides=jsonb_build_object('actions', jsonb_build_object('machines', jsonb_build_object('release', true))) WHERE id=:MREL;

-- The role row after 124
SELECT pg_temp.chk('role: Production Head may accept, finish & transfer and issue a rack BOM',
  (SELECT (actions->'machines'->>'accept')::boolean AND (actions->'machines'->>'finishTransfer')::boolean AND (actions->'outward'->>'bom')::boolean FROM public.roles WHERE key='Production Head'));
SELECT pg_temp.chk('role: NOT given pending.fulfill (Pending Stock give-material / fulfil / pending_log delete — review L2)',
  (SELECT coalesce((actions->'pending'->>'fulfill')::boolean,false) = false FROM public.roles WHERE key='Production Head'));
SELECT pg_temp.chk('role: release + dispatch kept', (SELECT (actions->'machines'->>'release')::boolean AND (actions->'machines'->>'dispatch')::boolean FROM public.roles WHERE key='Production Head'));
SELECT pg_temp.chk('role: NOT given stage jump / department set-up / accept into Ready (owner rule 15)',
  (SELECT coalesce((actions->'machines'->>'updateStage')::boolean,false) = false AND coalesce((actions->'machines'->>'configDept')::boolean,false) = false AND coalesce((actions->'machines'->>'acceptReady')::boolean,false) = false FROM public.roles WHERE key='Production Head'));
SELECT pg_temp.chk('other roles untouched: Department Staff / Production unchanged, Store Manager no accept',
  (SELECT (SELECT coalesce((actions->'machines'->>'release')::boolean,false) FROM public.roles WHERE key='dept_staff') = false
      AND (SELECT coalesce((actions->'machines'->>'updateStage')::boolean,false) FROM public.roles WHERE key='Production') = false));

INSERT INTO public.machine_log (id,bom_key,bom_label,serial_no,stage,status,created_date,history,current_department) VALUES
 (1241,'M-10','K','SN-1241','Mechanical','active',current_date,'[]','Mechanical'),
 (1242,'M-10','K','SN-1242','Electrical','active',current_date,'[]','Electrical'),
 (1243,'M-15','K','SN-1243','Assembly','active',current_date,'[]','Assembly'),
 (1244,'M-15','K','SN-1244','Trial','active',current_date,'[]','Trial');
INSERT INTO public.handover_events (id,machine_id,bom_key,serial_no,from_department,to_department,sent_by,sent_at,expected_duration_minutes,actual_duration_minutes,status,accept_timeout_minutes,release_required) VALUES
 (12410,1241,'M-10','SN-1241','Assembly','Mechanical',:ASM,now(),60,50,'pending',120,false),
 (12440,1244,'M-15','SN-1244','Trial','Ready',:ASM,now(),60,50,'pending',120,false);
UPDATE public.machine_log SET pending_handover_id = 12410 WHERE id = 1241;
UPDATE public.machine_log SET pending_handover_id = 12440 WHERE id = 1244;
INSERT INTO public.pending_handover_items (id,machine_id,raised_in_department,raised_by,description,status,assigned_department,kind) VALUES
 (12401,1243,'Mechanical',:MEC,'Belt loose','open','Assembly','fault'),
 (12402,1242,'Electrical',:ELE,'Cover paint','open','Electrical','owed'),
 (12403,1242,'Electrical',:ELE,'Part with no item code','open','Electrical','owed');

-- Production Head ACCEPTS into Mechanical (another department's accept), with his own id
SELECT pg_temp.chk('Production Head accepts a machine into Mechanical (accepted_by = the Production Head)',
  pg_temp.q_user(:PH, $q$WITH u AS (UPDATE public.handover_events SET status='accepted',accepted_by=auth.uid(),accepted_at=now() WHERE id=12410 AND status='pending' RETURNING accepted_by) SELECT accepted_by::text FROM u$q$) = trim(both '''' from :PH));
SELECT pg_temp.chk('Production Head moves it into Mechanical (machine_update)',
  pg_temp.q_user(:PH, $q$WITH u AS (UPDATE public.machine_log SET pending_handover_id=NULL, department_entered_at=now() WHERE id=1241 RETURNING id) SELECT count(*)::text FROM u$q$) = '1');
-- Production Head FINISHES & TRANSFERS Electrical → Trial (sent_by = the Production Head)
SELECT pg_temp.chk('Production Head finishes & transfers Electrical → Trial (hand-over with sent_by = the Production Head)',
  pg_temp.q_user(:PH, $q$WITH u AS (INSERT INTO public.handover_events (machine_id,bom_key,serial_no,from_department,to_department,sent_by,sent_at,expected_duration_minutes,actual_duration_minutes,status,accept_timeout_minutes) VALUES (1242,'M-10','SN-1242','Electrical','Trial',auth.uid(),now(),60,40,'pending',120) RETURNING sent_by) SELECT sent_by::text FROM u$q$) = trim(both '''' from :PH));
-- Production Head COMPLETES a job another department owes (Assembly) and one in Electrical
SELECT pg_temp.chk('Production Head completes a job assigned to Assembly (resolved_by = the Production Head)',
  pg_temp.q_user(:PH, $q$WITH u AS (UPDATE public.pending_handover_items SET status='resolved',resolved_by=auth.uid(),resolved_at=now(),resolved_in_department='Assembly' WHERE id=12401 AND status='open' RETURNING resolved_by) SELECT resolved_by::text FROM u$q$) = trim(both '''' from :PH));
SELECT pg_temp.chk('Production Head completes Electrical''s owed work',
  pg_temp.q_user(:PH, $q$WITH u AS (UPDATE public.pending_handover_items SET status='resolved',resolved_by=auth.uid(),resolved_at=now() WHERE id=12402 AND status='open' RETURNING id) SELECT count(*)::text FROM u$q$) = '1');
-- fit_pending_part: the department check lets the Production Head through (the function then refuses for the job itself)
SELECT pg_temp.chk('fit_pending_part: the Production Head passes the department check (refused only because the job has no item code)',
  pg_temp.q_user(:PH, $q$SELECT public.fit_pending_part(12403, 1)::text$q$) = 'ERR 22023');
SELECT pg_temp.chk('fit_pending_part: Assembly staff is still refused on an Electrical job',
  pg_temp.q_user(:ASM, $q$SELECT public.fit_pending_part(12403, 1)::text$q$) = 'ERR 42501');
SELECT pg_temp.chk('fit_pending_part: a DEPARTMENTED login with Finish & Transfer + release is still refused on another department''s job (review L1)',
  pg_temp.q_user(:MREL, $q$SELECT public.fit_pending_part(12403, 1)::text$q$) = 'ERR 42501');
SELECT pg_temp.chk('fit_pending_part: a disabled Production Head is refused',
  pg_temp.q_user(:OFF, $q$SELECT public.fit_pending_part(12403, 1)::text$q$) = 'ERR 42501');
-- Production Head puts a machine ON HOLD (reason still required) and may release it
SELECT pg_temp.chk('Production Head cannot put on hold without a reason (process rule kept)',
  pg_temp.q_user(:PH, $q$WITH u AS (UPDATE public.machine_log SET hold_active=true, hold_reason='', hold_by=auth.uid(), hold_at=now() WHERE id=1243 RETURNING id) SELECT count(*)::text FROM u$q$) LIKE 'ERR%');
SELECT pg_temp.chk('Production Head puts an Assembly machine ON HOLD with a reason',
  pg_temp.q_user(:PH, $q$WITH u AS (UPDATE public.machine_log SET hold_active=true, hold_reason='Motor missing', hold_by=auth.uid(), hold_at=now() WHERE id=1243 RETURNING id) SELECT count(*)::text FROM u$q$) = '1');
-- Accept into Ready stays admin-only (owner rule 15, restrictive policy 110 untouched)
SELECT pg_temp.chk('Production Head still cannot accept into Ready (Accept into Ready stays admin-only, rule 15)',
  pg_temp.q_user(:PH, $q$WITH u AS (UPDATE public.handover_events SET status='accepted',accepted_by=auth.uid(),accepted_at=now() WHERE id=12440 AND status='pending' RETURNING id) SELECT count(*)::text FROM u$q$) IN ('0','ERR 42501'));
-- Fill Rack / BOM issue: machine_insert needs outward.bom — now the Production Head has it
SELECT pg_temp.chk('Production Head may create a rack machine (Fill Rack, outward.bom)',
  pg_temp.q_user(:PH, $q$WITH u AS (INSERT INTO public.machine_log (id,bom_key,bom_label,serial_no,stage,status,created_date,history,current_department,rack_slot) VALUES (1249,'M-20','K','SN-1249','BOM Issued','active',current_date,'[]','BOM Issued','M-20-1#1') RETURNING id) SELECT count(*)::text FROM u$q$) = '1');
-- Department logins are NOT widened
SELECT pg_temp.chk('Mechanical staff still cannot complete Assembly''s job on a machine in Assembly',
  pg_temp.q_user(:MEC, $q$WITH u AS (UPDATE public.pending_handover_items SET status='resolved',resolved_by=auth.uid(),resolved_at=now() WHERE id=12403 AND status='open' RETURNING id) SELECT count(*)::text FROM u$q$) IN ('0','ERR 42501'));
SELECT pg_temp.chk('Production (Mechanical) still cannot finish & transfer an Electrical machine',
  pg_temp.q_user(:PROD, $q$WITH u AS (INSERT INTO public.handover_events (machine_id,bom_key,serial_no,from_department,to_department,sent_by,sent_at,expected_duration_minutes,actual_duration_minutes,status,accept_timeout_minutes) VALUES (1242,'M-10','SN-1242','Electrical','Trial',auth.uid(),now(),60,40,'pending',120) RETURNING id) SELECT count(*)::text FROM u$q$) IN ('0','ERR 42501'));
SELECT pg_temp.chk('a disabled Production Head cannot finish & transfer',
  pg_temp.q_user(:OFF, $q$WITH u AS (INSERT INTO public.handover_events (machine_id,bom_key,serial_no,from_department,to_department,sent_by,sent_at,expected_duration_minutes,actual_duration_minutes,status,accept_timeout_minutes) VALUES (1241,'M-10','SN-1241','Mechanical','Electrical',auth.uid(),now(),60,40,'pending',120) RETURNING id) SELECT count(*)::text FROM u$q$) IN ('0','ERR 42501'));
SELECT pg_temp.chk('anon cannot execute fit_pending_part', (SELECT NOT has_function_privilege('anon', 'public.fit_pending_part(bigint,numeric,bigint,text,text)', 'EXECUTE')));
SELECT 'FAILED: ' || count(*) FROM t_results WHERE NOT ok;
SELECT 'PASSED: ' || count(*) FROM t_results WHERE ok;
