-- Tests for migration 115: paired BOMs ("Always joins with BOM") + join Active Builds machines in any
-- department (owner 2026-12-18 19:08 + 2026-12-21 11:38 IST). Runs against erp_test built with 001..115:
--   bash tests/db/build_local_db.sh 115
--   su postgres -c "psql -q -d erp_test -f tests/db/115_mt_bom_join_pair_tests.sql" 2>&1 | grep -E 'FAIL|PASSED|FAILED'
-- On a 114 build every check fails (no join_pair_group column, no functions).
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


-- BOMs: TM15 + TR15 will be paired; M-10, R-10 unpaired; OLD archived.
INSERT INTO public.bom_definitions (key, label, items) VALUES
 ('TM15','THEPLA MAKING MACHINE','[]'),('TR15','THEPLA ROASTING MACHINE','[]'),('M-10','K','[]'),('R-10','R','[]'),('X-1','X','[]');
INSERT INTO public.bom_definitions (key, label, items, retired_at) VALUES ('OLD','O','[]', now());

-- Machines: 501 TM15 on the rack (BOM Issued) serial SZTM6000625; 502 M-10 in Mechanical; 503 R-10 in Electrical;
-- 504 X-1 in Trial; 505 X-1 Ready; 506 M-10 Trial with a Trial → Ready hand-over waiting; 507 X-1 on rack.
INSERT INTO public.machine_log (id,bom_key,bom_label,serial_no,stage,status,created_date,history,current_department) VALUES
 (501,'TM15','THEPLA MAKING MACHINE','SZTM6000625','BOM Issued','active',current_date,'[]',NULL),
 (502,'M-10','K','SZKM10A','Mechanical','active',current_date,'[]','Mechanical'),
 (503,'R-10','R','SZKR10A','Electrical','active',current_date,'[]','Electrical'),
 (504,'X-1','X','SZX1','Trial','active',current_date,'[]','Trial'),
 (505,'X-1','X','SZX2','Ready','completed',current_date,'[]','Ready'),
 (506,'M-10','K','SZKM10B','Trial','active',current_date,'[]','Trial'),
 (507,'X-1','X','SZX3','BOM Issued','active',current_date,'[]',NULL);
INSERT INTO public.handover_events (machine_id, bom_key, serial_no, from_department, to_department, status, sent_by, expected_duration_minutes, actual_duration_minutes, accept_timeout_minutes)
 VALUES (506,'M-10','SZKM10B','Trial','Ready','pending',:SA,0,0,120);
UPDATE public.machine_log SET pending_handover_id = (SELECT max(id) FROM public.handover_events) WHERE id=506;

-- ── bom_set_join_pair ──
SELECT pg_temp.chk('column join_pair_group exists, NULL everywhere', (SELECT count(*)=6 FROM public.bom_definitions WHERE join_pair_group IS NULL));
SELECT pg_temp.chk('anon cannot pair BOMs', pg_temp.as_anon($q$SELECT public.bom_set_join_pair('TM15','TR15')$q$) LIKE '42501%');
SELECT pg_temp.chk('Store Manager (no editBOM) refused', pg_temp.as_user(:STO,$q$SELECT public.bom_set_join_pair('TM15','TR15')$q$) LIKE '42501%');
SELECT pg_temp.chk('disabled Admin refused', pg_temp.as_user(:DIS,$q$SELECT public.bom_set_join_pair('TM15','TR15')$q$) LIKE '42501%');
SELECT pg_temp.chk('Admin cannot write join_pair_group directly (guard)', pg_temp.as_user(:ADM,$q$UPDATE public.bom_definitions SET join_pair_group='x' WHERE key='TM15'$q$) LIKE '42501%');
SELECT pg_temp.chk('pair with itself refused', pg_temp.as_user(:ADM,$q$SELECT public.bom_set_join_pair('TM15','TM15')$q$) LIKE '22023%');
SELECT pg_temp.chk('pair with archived BOM refused', pg_temp.as_user(:ADM,$q$SELECT public.bom_set_join_pair('TM15','OLD')$q$) LIKE 'P0002%');
SELECT pg_temp.chk('Admin pairs TM15 + TR15', pg_temp.as_user(:ADM,$q$SELECT public.bom_set_join_pair('TM15','TR15')$q$) = '00000');
SELECT pg_temp.chk('both BOMs carry the same pair id (mirrored)', (SELECT count(*)=2 AND count(DISTINCT join_pair_group)=1 FROM public.bom_definitions WHERE key IN ('TM15','TR15') AND join_pair_group IS NOT NULL));
SELECT pg_temp.chk('audit bom_join_pair_updated written', (SELECT count(*)=1 FROM public.audit_log WHERE type='bom_join_pair_updated' AND ref='TM15'));
SELECT pg_temp.chk('normal BOM save (label) still works for Admin', pg_temp.as_user(:ADM,$q$UPDATE public.bom_definitions SET label='THEPLA MAKING MACHINE' WHERE key='TM15'$q$) = '00000');
SELECT pg_temp.chk('repair TM15 with X-1 dissolves TR15', pg_temp.as_user(:ADM,$q$SELECT public.bom_set_join_pair('TM15','X-1')$q$) = '00000');
SELECT pg_temp.chk('repair TM15 with X-1 dissolves TR15: result', (SELECT join_pair_group IS NULL FROM public.bom_definitions WHERE key='TR15')
  AND (SELECT count(DISTINCT join_pair_group)=1 FROM public.bom_definitions WHERE key IN ('TM15','X-1')));
SELECT pg_temp.chk('unpair (NULL partner) clears both', pg_temp.as_user(:ADM,$q$SELECT public.bom_set_join_pair('X-1',NULL)$q$) = '00000');
SELECT pg_temp.chk('unpair (NULL partner) clears both: result', (SELECT count(*)=0 FROM public.bom_definitions WHERE join_pair_group IS NOT NULL));
SELECT pg_temp.chk('pair TM15 + TR15 again', pg_temp.as_user(:ADM,$q$SELECT public.bom_set_join_pair('TR15','TM15')$q$) = '00000');

-- ── auto_join_paired_machine ──
SELECT pg_temp.chk('anon cannot auto-join', pg_temp.as_anon('SELECT public.auto_join_paired_machine(501)') LIKE '42501%');
SELECT pg_temp.chk('disabled user cannot auto-join', pg_temp.as_user(:DIS,'SELECT public.auto_join_paired_machine(501)') LIKE '42501%');
SELECT pg_temp.chk('no partner machine yet → nothing joined', pg_temp.as_user(:STO,'SELECT public.auto_join_paired_machine(501)') = '00000');
SELECT pg_temp.chk('no partner machine yet → nothing joined: result', (SELECT trial_group_id IS NULL FROM public.machine_log WHERE id=501));
-- TR15 issued with the same serial (lower case, spaces) — and one TR15 with another serial.
INSERT INTO public.machine_log (id,bom_key,bom_label,serial_no,stage,status,created_date,history,current_department) VALUES
 (510,'TR15','THEPLA ROASTING MACHINE','sztm6000625 ','Assembly','active',current_date,'[]','Assembly'),
 (511,'TR15','THEPLA ROASTING MACHINE','SZTM6000999','Assembly','active',current_date,'[]','Assembly');
SELECT pg_temp.chk('Store user (issuer) auto-joins TM15 + TR15 same serial', pg_temp.as_user(:STO,'SELECT public.auto_join_paired_machine(510)') = '00000');
SELECT pg_temp.chk('501 + 510 share one group; 511 not joined',
  (SELECT count(*)=2 AND count(DISTINCT trial_group_id)=1 FROM public.machine_log WHERE id IN (501,510) AND trial_group_id IS NOT NULL)
  AND (SELECT trial_group_id IS NULL FROM public.machine_log WHERE id=511));
SELECT pg_temp.chk('audit machine_pair_auto_joined written once', (SELECT count(*)=1 FROM public.audit_log WHERE type='machine_pair_auto_joined'));
SELECT pg_temp.chk('second call is idempotent (same group, no new audit)', pg_temp.as_user(:ADM,'SELECT public.auto_join_paired_machine(501)') = '00000');
SELECT pg_temp.chk('second call is idempotent (same group, no new audit): result', (SELECT count(*)=1 FROM public.audit_log WHERE type='machine_pair_auto_joined'));
SELECT pg_temp.chk('unpaired machine → nothing', pg_temp.as_user(:ADM,'SELECT public.auto_join_paired_machine(502)') = '00000');
SELECT pg_temp.chk('unpaired machine → nothing: result', (SELECT trial_group_id IS NULL FROM public.machine_log WHERE id=502));
SELECT pg_temp.chk('stage / department untouched by auto-join', (SELECT stage='BOM Issued' FROM public.machine_log WHERE id=501) AND (SELECT current_department='Assembly' FROM public.machine_log WHERE id=510));

-- ── join_machine_group (any department) ──
SELECT pg_temp.chk('anon cannot join', pg_temp.as_anon('SELECT public.join_machine_group(502,503)') LIKE '42501%');
SELECT pg_temp.chk('Store Manager refused', pg_temp.as_user(:STO,'SELECT public.join_machine_group(502,503)') LIKE '42501%');
SELECT pg_temp.chk('Assembly staff refused (not Trial F&T)', pg_temp.as_user(:ASM,'SELECT public.join_machine_group(502,503)') LIKE '42501%');
SELECT pg_temp.chk('paired-BOM machine cannot be joined by hand', pg_temp.as_user(:ADM,'SELECT public.join_machine_group(502,511)') LIKE '55000%paired%');
SELECT pg_temp.chk('rack machine (BOM Issued) refused', pg_temp.as_user(:ADM,'SELECT public.join_machine_group(502,507)') LIKE '55000%rack%');
SELECT pg_temp.chk('Ready machine refused', pg_temp.as_user(:ADM,'SELECT public.join_machine_group(502,505)') LIKE '55000%');
SELECT pg_temp.chk('machine sent on to Ready refused', pg_temp.as_user(:ADM,'SELECT public.join_machine_group(502,506)') LIKE '55000%');
SELECT pg_temp.chk('Trial staff joins Mechanical M-10 + Electrical R-10', pg_temp.as_user(:TRL,'SELECT public.join_machine_group(502,503)') = '00000');
SELECT pg_temp.chk('Trial staff joins Mechanical M-10 + Electrical R-10: result', (SELECT count(*)=2 AND count(DISTINCT trial_group_id)=1 FROM public.machine_log WHERE id IN (502,503) AND trial_group_id IS NOT NULL));
SELECT pg_temp.chk('audit machine_pair_joined anyDepartment', (SELECT count(*)=1 FROM public.audit_log WHERE type='machine_pair_joined' AND (details->>'anyDepartment')::boolean));
SELECT pg_temp.chk('3rd machine (Trial X-1) joins the group', pg_temp.as_user(:ADM,'SELECT public.join_machine_group(502,504)') = '00000');
SELECT pg_temp.chk('3rd machine (Trial X-1) joins the group: result', (SELECT count(*)=3 FROM public.machine_log WHERE trial_group_id = (SELECT trial_group_id FROM public.machine_log WHERE id=502)));
INSERT INTO public.machine_log (id,bom_key,bom_label,serial_no,stage,status,created_date,history,current_department) VALUES
 (512,'X-1','X','SZX4','Assembly','active',current_date,'[]','Assembly');
SELECT pg_temp.chk('4th machine refused (max 3)', pg_temp.as_user(:ADM,'SELECT public.join_machine_group(503,512)') LIKE '55000%At most 3%');
SELECT pg_temp.chk('stages untouched by join', (SELECT current_department='Mechanical' FROM public.machine_log WHERE id=502) AND (SELECT current_department='Electrical' FROM public.machine_log WHERE id=503));

-- ── leave_machine_group ──
SELECT pg_temp.chk('anon cannot unjoin', pg_temp.as_anon('SELECT public.leave_machine_group(504)') LIKE '42501%');
SELECT pg_temp.chk('paired machine cannot unjoin', pg_temp.as_user(:ADM,'SELECT public.leave_machine_group(501)') LIKE '55000%paired%');
SELECT pg_temp.chk('Admin unjoins X-1 from the 3-group (only it leaves)', pg_temp.as_user(:ADM,'SELECT public.leave_machine_group(504)') = '00000');
SELECT pg_temp.chk('Admin unjoins X-1 from the 3-group (only it leaves): result', (SELECT trial_group_id IS NULL FROM public.machine_log WHERE id=504)
  AND (SELECT count(*)=2 FROM public.machine_log WHERE id IN (502,503) AND trial_group_id IS NOT NULL));
SELECT pg_temp.chk('unjoin of a 2-group dissolves it', pg_temp.as_user(:TRL,'SELECT public.leave_machine_group(503)') = '00000');
SELECT pg_temp.chk('unjoin of a 2-group dissolves it: result', (SELECT count(*)=0 FROM public.machine_log WHERE id IN (502,503) AND trial_group_id IS NOT NULL));
SELECT pg_temp.chk('audit machine_pair_unjoined written twice', (SELECT count(*)=2 FROM public.audit_log WHERE type='machine_pair_unjoined'));
-- group with a member sent on to Ready cannot be unjoined: join 502 + 512, both reach Trial, then 512 goes Ready.
SELECT pg_temp.chk('join 502 + 512', pg_temp.as_user(:ADM,'SELECT public.join_machine_group(502,512)') = '00000');
UPDATE public.machine_log SET stage='Trial', current_department='Trial' WHERE id IN (502,512);
UPDATE public.machine_log SET stage='Ready', status='completed', current_department='Ready' WHERE id=512;
SELECT pg_temp.chk('unjoin refused once a member is Ready', pg_temp.as_user(:ADM,'SELECT public.leave_machine_group(502)') LIKE '55000%Ready%');

-- ── 6. trial_group_members: a scoped Trial user sees the partner in Mechanical ──
CREATE OR REPLACE FUNCTION pg_temp.as_user_val(p_uid text, p_sql text) RETURNS text LANGUAGE plpgsql AS $$
DECLARE v text;
BEGIN
  PERFORM set_config('request.jwt.claim.sub', p_uid, true); PERFORM set_config('request.jwt.claim.role', 'authenticated', true);
  SET LOCAL ROLE authenticated;
  BEGIN EXECUTE p_sql INTO v; EXCEPTION WHEN OTHERS THEN v := 'ERR ' || SQLSTATE || ' ' || SQLERRM; END;
  RESET ROLE; PERFORM set_config('request.jwt.claim.sub', '', true); PERFORM set_config('request.jwt.claim.role', '', true);
  RETURN v;
END $$;
INSERT INTO public.machine_log (id,bom_key,bom_label,serial_no,stage,status,created_date,history,current_department) VALUES
 (530,'X-1','X','SZX30','Trial','active',current_date,'[]','Trial'),
 (531,'M-10','K','SZKM31','Mechanical','active',current_date,'[]','Mechanical');
SELECT pg_temp.chk('Admin joins Trial X-1 (530) + Mechanical M-10 (531)', pg_temp.as_user(:ADM,'SELECT public.join_machine_group(530,531)') = '00000');
SELECT pg_temp.chk('scoped Trial user: RLS hides the Mechanical partner row', pg_temp.as_user_val(:TRL,'SELECT count(*)::text FROM public.machine_log WHERE id=531') = '0');
SELECT pg_temp.chk('scoped Trial user: trial_group_members(530) returns both members', pg_temp.as_user_val(:TRL,'SELECT count(*)::text FROM public.trial_group_members(530)') = '2');
SELECT pg_temp.chk('scoped Trial user: partner row says model, serial and Mechanical', pg_temp.as_user_val(:TRL,$q$SELECT bom_key || '|' || serial_no || '|' || current_department FROM public.trial_group_members(530) WHERE id=531$q$) = 'M-10|SZKM31|Mechanical');
SELECT pg_temp.chk('scoped Trial user: a machine not in scope is refused (42501)', pg_temp.as_user_val(:TRL,'SELECT count(*)::text FROM public.trial_group_members(531)') LIKE 'ERR 42501%');
SELECT pg_temp.chk('Assembly user: Trial machine not in scope refused', pg_temp.as_user_val(:ASM,'SELECT count(*)::text FROM public.trial_group_members(530)') LIKE 'ERR 42501%');
SELECT pg_temp.chk('anon cannot read group members', pg_temp.as_anon('SELECT * FROM public.trial_group_members(530)') LIKE '42501%');
SELECT pg_temp.chk('disabled user cannot read group members', pg_temp.as_user_val(:DIS,'SELECT count(*)::text FROM public.trial_group_members(530)') LIKE 'ERR 42501%');

-- ── 7. Trial → Ready guard: one member can never go to Ready alone ──
SELECT pg_temp.chk('scoped Trial user: Trial → Ready hand-over of 530 refused while 531 is in Mechanical',
  pg_temp.as_user(:TRL,$q$INSERT INTO public.handover_events (machine_id, bom_key, serial_no, from_department, to_department, status, sent_by, expected_duration_minutes, actual_duration_minutes, accept_timeout_minutes) VALUES (530,'X-1','SZX30','Trial','Ready','pending',auth.uid(),0,0,120)$q$) LIKE '55000%Joined machines go to Ready together%M-10 SZKM31 is still in Mechanical%');
SELECT pg_temp.chk('Admin: Trial → Ready hand-over of 530 refused too',
  pg_temp.as_user(:ADM,$q$INSERT INTO public.handover_events (machine_id, bom_key, serial_no, from_department, to_department, status, sent_by, expected_duration_minutes, actual_duration_minutes, accept_timeout_minutes) VALUES (530,'X-1','SZX30','Trial','Ready','pending',auth.uid(),0,0,120)$q$) LIKE '55000%');
SELECT pg_temp.chk('Admin: stage jump of 530 to Ready refused', pg_temp.as_user(:ADM,$q$UPDATE public.machine_log SET stage='Ready', status='completed', current_department='Ready' WHERE id=530$q$) LIKE '55000%');
SELECT pg_temp.chk('nothing moved: no Trial → Ready hand-over for 530, still in Trial',
  (SELECT count(*)=0 FROM public.handover_events WHERE machine_id=530 AND to_department='Ready') AND (SELECT stage='Trial' FROM public.machine_log WHERE id=530));
SELECT pg_temp.chk('a hand-over Mechanical → Electrical of the partner is NOT blocked (only Trial → Ready)',
  pg_temp.as_user(:ADM,$q$INSERT INTO public.handover_events (machine_id, bom_key, serial_no, from_department, to_department, status, sent_by, expected_duration_minutes, actual_duration_minutes, accept_timeout_minutes) VALUES (531,'M-10','SZKM31','Mechanical','Electrical','pending',auth.uid(),0,0,120)$q$) = '00000');
SELECT set_config('app.allow_hard_delete','on',false); DELETE FROM public.handover_events WHERE machine_id=531; SELECT set_config('app.allow_hard_delete','',false);
UPDATE public.machine_log SET stage='Trial', current_department='Trial' WHERE id=531;   -- both accepted in Trial now
SELECT pg_temp.chk('group complete in Trial: Trial → Ready of 530 allowed',
  pg_temp.as_user(:ADM,$q$INSERT INTO public.handover_events (machine_id, bom_key, serial_no, from_department, to_department, status, sent_by, expected_duration_minutes, actual_duration_minutes, accept_timeout_minutes) VALUES (530,'X-1','SZX30','Trial','Ready','pending',auth.uid(),0,0,120)$q$) = '00000');
UPDATE public.machine_log SET pending_handover_id = (SELECT max(id) FROM public.handover_events WHERE machine_id=530) WHERE id=530;
SELECT pg_temp.chk('then Trial → Ready of 531 allowed (530 already sent on)',
  pg_temp.as_user(:ADM,$q$INSERT INTO public.handover_events (machine_id, bom_key, serial_no, from_department, to_department, status, sent_by, expected_duration_minutes, actual_duration_minutes, accept_timeout_minutes) VALUES (531,'M-10','SZKM31','Trial','Ready','pending',auth.uid(),0,0,120)$q$) = '00000');
UPDATE public.machine_log SET pending_handover_id = (SELECT max(id) FROM public.handover_events WHERE machine_id=531) WHERE id=531;
SELECT pg_temp.chk('Ready accepts 530 (stage Ready) once the group is sent', pg_temp.as_user(:ADM,$q$UPDATE public.machine_log SET stage='Ready', status='completed', current_department='Ready', pending_handover_id=NULL WHERE id=530$q$) = '00000');
SELECT pg_temp.chk('a machine that is not joined is not affected (single Trial → Ready)',
  pg_temp.as_user(:ADM,$q$INSERT INTO public.handover_events (machine_id, bom_key, serial_no, from_department, to_department, status, sent_by, expected_duration_minutes, actual_duration_minutes, accept_timeout_minutes) VALUES (504,'X-1','SZX1','Trial','Ready','pending',auth.uid(),0,0,120)$q$) = '00000');

-- ── 8. a group of ONE (partner deleted) is not joined: the re-issued partner joins its survivor ──
INSERT INTO public.machine_log (id,bom_key,bom_label,serial_no,stage,status,created_date,history,current_department) VALUES
 (540,'TM15','T','SZTM7','Assembly','active',current_date,'[]','Assembly'),
 (541,'TR15','R','SZTM7','Assembly','active',current_date,'[]','Assembly');
SELECT pg_temp.chk('TM15 540 + TR15 541 auto-joined', pg_temp.as_user(:ADM,'SELECT public.auto_join_paired_machine(540)') = '00000');
SELECT pg_temp.chk('540 + 541 share a group', (SELECT count(DISTINCT trial_group_id)=1 AND count(*)=2 FROM public.machine_log WHERE id IN (540,541) AND trial_group_id IS NOT NULL));
SELECT set_config('app.allow_hard_delete','on',false); DELETE FROM public.machine_log WHERE id=541; SELECT set_config('app.allow_hard_delete','',false);   -- the partner is deleted (as delete_machine_super_admin does; test database only)
SELECT pg_temp.chk('survivor 540 still carries the old group id (alone)', (SELECT trial_group_id IS NOT NULL FROM public.machine_log WHERE id=540));
INSERT INTO public.machine_log (id,bom_key,bom_label,serial_no,stage,status,created_date,history,current_department) VALUES
 (542,'TR15','R','SZTM7','Assembly','active',current_date,'[]','Assembly');
SELECT pg_temp.chk('re-issued TR15 542 auto-joins the survivor', pg_temp.as_user(:STO,'SELECT public.auto_join_paired_machine(542)') = '00000');
SELECT pg_temp.chk('540 + 542 now share one group', (SELECT count(DISTINCT trial_group_id)=1 AND count(*)=2 FROM public.machine_log WHERE id IN (540,542) AND trial_group_id IS NOT NULL));
INSERT INTO public.machine_log (id,bom_key,bom_label,serial_no,stage,status,created_date,history,current_department) VALUES
 (543,'X-1','X','SZX43','Trial','active',current_date,'[]','Trial'),(544,'R-10','R','SZKR44','Trial','active',current_date,'[]','Trial');
SELECT pg_temp.chk('Join machine: 543 + 544 joined', pg_temp.as_user(:ADM,'SELECT public.join_machine_group(543,544)') = '00000');
SELECT set_config('app.allow_hard_delete','on',false); DELETE FROM public.machine_log WHERE id=544; SELECT set_config('app.allow_hard_delete','',false);
INSERT INTO public.machine_log (id,bom_key,bom_label,serial_no,stage,status,created_date,history,current_department) VALUES
 (545,'R-10','R','SZKR45','Trial','active',current_date,'[]','Trial');
SELECT pg_temp.chk('Join machine: lone 543 joins 545 (a group of one is not joined)', pg_temp.as_user(:ADM,'SELECT public.join_machine_group(545,543)') = '00000');
SELECT pg_temp.chk('543 + 545 share one group', (SELECT count(DISTINCT trial_group_id)=1 AND count(*)=2 FROM public.machine_log WHERE id IN (543,545) AND trial_group_id IS NOT NULL));

-- ── 9. watcher #717 re-review: a machine already sent on to Ready is never auto-joined, and an old group
--      (before 115) whose member is already sent on can still be accepted in Ready / dispatched ──
INSERT INTO public.machine_log (id,bom_key,bom_label,serial_no,stage,status,created_date,history,current_department) VALUES
 (550,'TM15','T','SZTM55','Trial','active',current_date,'[]','Trial');
INSERT INTO public.handover_events (machine_id, bom_key, serial_no, from_department, to_department, status, sent_by, expected_duration_minutes, actual_duration_minutes, accept_timeout_minutes)
 VALUES (550,'TM15','SZTM55','Trial','Ready','pending',:SA,0,0,120);
UPDATE public.machine_log SET pending_handover_id = (SELECT max(id) FROM public.handover_events WHERE machine_id=550) WHERE id=550;
INSERT INTO public.machine_log (id,bom_key,bom_label,serial_no,stage,status,created_date,history,current_department) VALUES
 (551,'TR15','R','SZTM55','BOM Issued','active',current_date,'[]',NULL);
SELECT pg_temp.chk('TR15 551 issued after TM15 550 was sent on to Ready: not auto-joined', pg_temp.as_user(:STO,'SELECT public.auto_join_paired_machine(551)') = '00000'
  AND (SELECT count(*)=0 FROM public.machine_log WHERE id IN (550,551) AND trial_group_id IS NOT NULL));
SELECT pg_temp.chk('...and from the other side (550) too', pg_temp.as_user(:STO,'SELECT public.auto_join_paired_machine(550)') = '00000'
  AND (SELECT count(*)=0 FROM public.machine_log WHERE id IN (550,551) AND trial_group_id IS NOT NULL));
-- an old group (made before 115): 552 sent on to Ready, 553 still in Mechanical
INSERT INTO public.machine_log (id,bom_key,bom_label,serial_no,stage,status,created_date,history,current_department,trial_group_id) VALUES
 (552,'X-1','X','SZX52','Trial','active',current_date,'[]','Trial','c0000000-0000-0000-0000-000000000552'),
 (553,'M-10','K','SZKM53','Mechanical','active',current_date,'[]','Mechanical','c0000000-0000-0000-0000-000000000552'),
 (554,'X-1','X','SZX54','Ready','active',current_date,'[]','Ready','c0000000-0000-0000-0000-000000000554'),
 (555,'M-10','K','SZKM55','Mechanical','active',current_date,'[]','Mechanical','c0000000-0000-0000-0000-000000000554');
INSERT INTO public.handover_events (machine_id, bom_key, serial_no, from_department, to_department, status, sent_by, expected_duration_minutes, actual_duration_minutes, accept_timeout_minutes)
 VALUES (552,'X-1','SZX52','Trial','Ready','pending',:SA,0,0,120);
UPDATE public.machine_log SET pending_handover_id = (SELECT max(id) FROM public.handover_events WHERE machine_id=552) WHERE id=552;
SELECT pg_temp.chk('old group: Ready accepts 552 that was sent on before 115 (partner in Mechanical)',
  pg_temp.as_user(:ADM,$q$UPDATE public.machine_log SET stage='Ready', current_department='Ready', pending_handover_id=NULL WHERE id=552$q$) = '00000');
SELECT pg_temp.chk('old group: a Ready member is dispatched (status completed) while its partner is in Mechanical',
  pg_temp.as_user(:ADM,$q$UPDATE public.machine_log SET status='completed' WHERE id=554$q$) = '00000');
INSERT INTO public.machine_log (id,bom_key,bom_label,serial_no,stage,status,created_date,history,current_department,trial_group_id) VALUES
 (556,'X-1','X','SZX56','Trial','active',current_date,'[]','Trial','c0000000-0000-0000-0000-000000000556'),
 (557,'M-10','K','SZKM57','Assembly','active',current_date,'[]','Assembly','c0000000-0000-0000-0000-000000000556');
SELECT pg_temp.chk('old group not yet sent on: a member still cannot jump to Ready alone (guard kept)',
  pg_temp.as_user(:ADM,$q$UPDATE public.machine_log SET stage='Ready', status='completed', current_department='Ready' WHERE id=556$q$) LIKE '55000%SZKM57 is still in Assembly%');

-- ── 104 still works unchanged ──
INSERT INTO public.machine_log (id,bom_key,bom_label,serial_no,stage,status,created_date,history,current_department) VALUES
 (520,'M-10','K','SZKM10C','Trial','active',current_date,'[]','Trial'),(521,'R-10','R','SZKR10C','Trial','active',current_date,'[]','Trial');
SELECT pg_temp.chk('join_trial_group (104) still joins two Trial machines', pg_temp.as_user(:TRL,'SELECT public.join_trial_group(520,521)') = '00000');

-- ── privileges ──
SELECT pg_temp.chk('privileges: anon none, authenticated the four RPCs, internals none',
  NOT has_function_privilege('anon','public.bom_set_join_pair(text,text)','EXECUTE')
  AND NOT has_function_privilege('anon','public.auto_join_paired_machine(bigint)','EXECUTE')
  AND NOT has_function_privilege('anon','public.join_machine_group(bigint,bigint)','EXECUTE')
  AND NOT has_function_privilege('anon','public.leave_machine_group(bigint)','EXECUTE')
  AND has_function_privilege('authenticated','public.bom_set_join_pair(text,text)','EXECUTE')
  AND has_function_privilege('authenticated','public.auto_join_paired_machine(bigint)','EXECUTE')
  AND has_function_privilege('authenticated','public.join_machine_group(bigint,bigint)','EXECUTE')
  AND has_function_privilege('authenticated','public.leave_machine_group(bigint)','EXECUTE')
  AND NOT has_function_privilege('authenticated','public.bom_join_partner_key(text)','EXECUTE')
  AND has_function_privilege('authenticated','public.trial_group_members(bigint)','EXECUTE')
  AND NOT has_function_privilege('anon','public.trial_group_members(bigint)','EXECUTE')
  AND NOT has_function_privilege('authenticated','public.joined_group_ready_block(bigint)','EXECUTE'));

SELECT 'FAILED: ' || count(*) FROM t_results WHERE NOT ok;
SELECT 'PASSED: ' || count(*) FROM t_results WHERE ok;
