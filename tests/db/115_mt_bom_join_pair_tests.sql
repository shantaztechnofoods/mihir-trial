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
-- group with a member sent on to Ready cannot be unjoined: join 502 + 512 then pretend 512 went Ready.
SELECT pg_temp.chk('join 502 + 512', pg_temp.as_user(:ADM,'SELECT public.join_machine_group(502,512)') = '00000');
UPDATE public.machine_log SET stage='Ready', status='completed', current_department='Ready' WHERE id=512;
SELECT pg_temp.chk('unjoin refused once a member is Ready', pg_temp.as_user(:ADM,'SELECT public.leave_machine_group(502)') LIKE '55000%Ready%');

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
  AND NOT has_function_privilege('authenticated','public.bom_join_partner_key(text)','EXECUTE'));

SELECT 'FAILED: ' || count(*) FROM t_results WHERE NOT ok;
SELECT 'PASSED: ' || count(*) FROM t_results WHERE ok;
