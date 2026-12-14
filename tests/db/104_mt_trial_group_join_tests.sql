-- Tests for migration 104: join Trial machines (M + R, later a 3rd) so one Trial Certificate covers
-- them (owner 2026-12-14 13:54 + 13:57 IST). Runs against erp_test built with 001..104:
--   bash tests/db/build_local_db.sh 104
--   su postgres -c "psql -q -d erp_test -f tests/db/104_mt_trial_group_join_tests.sql" 2>&1 | grep -E 'FAIL|PASSED|FAILED'
-- On a 103 build every check fails (no trial_group_id column, no functions).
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

-- 401 M-10 and 402 R-10 accepted in Trial; 403 M-15 in Trial; 404 in Electrical; 405 Trial with a hand-over waiting; 406 Ready.
INSERT INTO public.machine_log (id,bom_key,bom_label,serial_no,stage,status,created_date,history,current_department) VALUES
 (401,'M-10','K','SZKM101026159','Trial','active',current_date,'[]','Trial'),
 (402,'R-10','R','SZKR101126159','Trial','active',current_date,'[]','Trial'),
 (403,'M-15','K','SZKM151026160','Trial','active',current_date,'[]','Trial'),
 (404,'R-15','R','SZKR151126160','Electrical','active',current_date,'[]','Electrical'),
 (406,'R-20','R','SZKR201126161','Ready','completed',current_date,'[]','Ready'),
 (407,'D-10','D','SZKD101226159','Trial','active',current_date,'[]','Trial'),
 (408,'M-30','K','SZKM301026170','Trial','active',current_date,'[]','Trial'),
 (409,'R-30','R','SZKR301126170','Trial','active',current_date,'[]','Trial');
INSERT INTO public.machine_log (id,bom_key,bom_label,serial_no,stage,status,created_date,history,current_department) VALUES
 (405,'M-20','K','SZKM201026161','Trial','active',current_date,'[]','Trial');
INSERT INTO public.handover_events (machine_id, bom_key, serial_no, from_department, to_department, status, sent_by, expected_duration_minutes, actual_duration_minutes, accept_timeout_minutes)
 VALUES (405,'M-20','SZKM201026161','Trial','Ready','pending',:SA,0,0,120);
UPDATE public.machine_log SET pending_handover_id = (SELECT max(id) FROM public.handover_events) WHERE id=405;

SELECT pg_temp.chk('column trial_group_id exists, NULL for every existing machine', (SELECT count(*)=9 FROM public.machine_log WHERE trial_group_id IS NULL));
SELECT pg_temp.chk('anon cannot call join_trial_group', pg_temp.as_anon('SELECT public.join_trial_group(401,402)') LIKE '42501%');
SELECT pg_temp.chk('disabled Admin refused (42501)', pg_temp.as_user(:DIS,'SELECT public.join_trial_group(401,402)') LIKE '42501%');
SELECT pg_temp.chk('Assembly staff (finishTransfer, not Trial) refused (42501)', pg_temp.as_user(:ASM,'SELECT public.join_trial_group(401,402)') LIKE '42501%');
SELECT pg_temp.chk('Store Manager refused (42501)', pg_temp.as_user(:STO,'SELECT public.join_trial_group(401,402)') LIKE '42501%');
SELECT pg_temp.chk('Trial staff cannot write trial_group_id directly (guard 42501)', pg_temp.as_user(:TRL,$q$UPDATE public.machine_log SET trial_group_id=gen_random_uuid() WHERE id=401$q$) LIKE '42501%' OR (SELECT trial_group_id IS NULL FROM public.machine_log WHERE id=401));
SELECT pg_temp.chk('Admin cannot write trial_group_id directly either', pg_temp.as_user(:ADM,$q$UPDATE public.machine_log SET trial_group_id=gen_random_uuid() WHERE id=401$q$) LIKE '42501%');
SELECT pg_temp.chk('Admin cannot insert a machine with a trial_group_id', pg_temp.as_user(:ADM,$q$INSERT INTO public.machine_log (bom_key,serial_no,stage,status,history,trial_group_id) VALUES ('M-10','X1','Trial','active','[]',gen_random_uuid())$q$) LIKE '42501%');
SELECT pg_temp.chk('machine not in Trial refused', pg_temp.as_user(:TRL,'SELECT public.join_trial_group(403,404)') LIKE '55000%not in the Trial%');
SELECT pg_temp.chk('Ready machine refused', pg_temp.as_user(:ADM,'SELECT public.join_trial_group(403,406)') LIKE '55000%');
SELECT pg_temp.chk('machine with a hand-over waiting refused', pg_temp.as_user(:TRL,'SELECT public.join_trial_group(403,405)') LIKE '55000%hand-over waiting%');
SELECT pg_temp.chk('same machine twice refused', pg_temp.as_user(:TRL,'SELECT public.join_trial_group(401,401)') LIKE '22023%');
SELECT pg_temp.chk('nothing joined by the refusals', (SELECT count(*)=0 FROM public.machine_log WHERE trial_group_id IS NOT NULL) AND (SELECT count(*)=0 FROM public.audit_log WHERE type LIKE 'machine_pair_%'));

SELECT pg_temp.chk('Trial staff joins M-10 + R-10', pg_temp.as_user(:TRL,'SELECT public.join_trial_group(401,402)') = '00000');
SELECT pg_temp.chk('both carry the same group id, nothing else joined',
  (SELECT count(DISTINCT trial_group_id)=1 AND count(*)=2 FROM public.machine_log WHERE id IN (401,402) AND trial_group_id IS NOT NULL)
  AND (SELECT count(*)=2 FROM public.machine_log WHERE trial_group_id IS NOT NULL));
SELECT pg_temp.chk('stage, department, hand-over and certificate untouched',
  (SELECT bool_and(stage='Trial' AND current_department='Trial' AND pending_handover_id IS NULL AND trial_certificate IS NULL) FROM public.machine_log WHERE id IN (401,402)));
SELECT pg_temp.chk('audit machine_pair_joined with both serials and who',
  (SELECT count(*)=1 FROM public.audit_log WHERE type='machine_pair_joined')
  AND (SELECT user_role='dept_staff' AND details->'serials' = '["SZKM101026159","SZKR101126159"]'::jsonb AND action LIKE 'Trial machines joined:%SZKM101026159%SZKR101126159%'
              AND (details->>'trialGroupId')::uuid = (SELECT trial_group_id FROM public.machine_log WHERE id=401)
       FROM public.audit_log WHERE type='machine_pair_joined'));
SELECT pg_temp.chk('joining the same two again refused', pg_temp.as_user(:ADM,'SELECT public.join_trial_group(402,401)') LIKE '55000%already joined%');
SELECT pg_temp.chk('a 3rd machine (D-10) joins the SAME group (N machines)', pg_temp.as_user(:TRL,'SELECT public.join_trial_group(407,402)') = '00000');
SELECT pg_temp.chk('all three carry one group id', (SELECT count(*)=3 AND count(DISTINCT trial_group_id)=1 FROM public.machine_log WHERE id IN (401,402,407)));
SELECT pg_temp.chk('audit of the 3rd join lists all three serials', (SELECT jsonb_array_length(details->'serials')=3 AND NOT (details->>'newGroup')::bool FROM public.audit_log WHERE type='machine_pair_joined' ORDER BY id DESC LIMIT 1));
SELECT pg_temp.chk('M-30 + R-30 form a second group', pg_temp.as_user(:ADM,'SELECT public.join_trial_group(408,409)') = '00000');
SELECT pg_temp.chk('two groups now', (SELECT count(DISTINCT trial_group_id)=2 FROM public.machine_log WHERE trial_group_id IS NOT NULL));
SELECT pg_temp.chk('two different groups cannot be merged', pg_temp.as_user(:ADM,'SELECT public.join_trial_group(401,408)') LIKE '55000%other machines%');

SELECT pg_temp.chk('unjoin refused for Assembly staff', pg_temp.as_user(:ASM,'SELECT public.leave_trial_group(401)') LIKE '42501%');
SELECT pg_temp.chk('unjoin of a machine that is not joined refused', pg_temp.as_user(:ADM,'SELECT public.leave_trial_group(403)') LIKE '55000%not joined%');
SELECT pg_temp.chk('Admin unjoins D-10 from a group of 3', pg_temp.as_user(:ADM,'SELECT public.leave_trial_group(407)') = '00000');
SELECT pg_temp.chk('D-10 single, M-10 + R-10 stay joined', (SELECT trial_group_id IS NULL FROM public.machine_log WHERE id=407)
  AND (SELECT count(*)=2 AND count(DISTINCT trial_group_id)=1 FROM public.machine_log WHERE id IN (401,402) AND trial_group_id IS NOT NULL));
SELECT pg_temp.chk('Trial staff unjoins R-30 from a group of 2', pg_temp.as_user(:TRL,'SELECT public.leave_trial_group(409)') = '00000');
SELECT pg_temp.chk('M-30 and R-30 both single again', (SELECT count(*)=0 FROM public.machine_log WHERE id IN (408,409) AND trial_group_id IS NOT NULL));
SELECT pg_temp.chk('audit machine_pair_unjoined (two rows, who + serials)', (SELECT count(*)=2 AND bool_and(jsonb_array_length(details->'serials')>=2) FROM public.audit_log WHERE type='machine_pair_unjoined')
  AND (SELECT user_role='Admin' FROM public.audit_log WHERE type='machine_pair_unjoined' AND serial_no='SZKD101226159'));

-- M-10 of the group is sent to Ready: unjoin and joining more are then refused.
INSERT INTO public.handover_events (machine_id, bom_key, serial_no, from_department, to_department, status, sent_by, expected_duration_minutes, actual_duration_minutes, accept_timeout_minutes)
 VALUES (401,'M-10','SZKM101026159','Trial','Ready','pending',:SA,0,0,120);
UPDATE public.machine_log SET pending_handover_id = (SELECT max(id) FROM public.handover_events) WHERE id=401;
SELECT pg_temp.chk('unjoin refused once a machine of the group was sent on', pg_temp.as_user(:SA,'SELECT public.leave_trial_group(402)') LIKE '55000%no longer%'
  AND (SELECT count(*)=2 FROM public.machine_log WHERE trial_group_id IS NOT NULL));
SELECT pg_temp.chk('joining a group that was already sent on is refused', pg_temp.as_user(:SA,'SELECT public.join_trial_group(403,402)') LIKE '55000%already sent on%');
SELECT pg_temp.chk('functions: SECURITY DEFINER, anon no, authenticated yes, internals hidden',
  (SELECT bool_and(prosecdef) FROM pg_proc WHERE proname IN ('join_trial_group','leave_trial_group','trial_group_caller'))
  AND NOT has_function_privilege('anon','public.join_trial_group(bigint,bigint)','EXECUTE')
  AND NOT has_function_privilege('anon','public.leave_trial_group(bigint)','EXECUTE')
  AND has_function_privilege('authenticated','public.join_trial_group(bigint,bigint)','EXECUTE')
  AND has_function_privilege('authenticated','public.leave_trial_group(bigint)','EXECUTE')
  AND NOT has_function_privilege('authenticated','public.trial_group_caller()','EXECUTE'));

SELECT 'FAILED: ' || count(*) FROM t_results WHERE NOT ok;
SELECT 'PASSED: ' || count(*) FROM t_results WHERE ok;
