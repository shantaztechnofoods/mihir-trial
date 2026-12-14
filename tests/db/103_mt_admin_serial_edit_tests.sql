-- Tests for migration 103: Admin (and Super Admin) add / change serial numbers on any machine,
-- Ready too, and change the machine's MAIN serial (owner 2026-12-14 11:49 IST). Runs against
-- erp_test built with 001..103:
--   bash tests/db/build_local_db.sh 103
--   su postgres -c "psql -q -d erp_test -f tests/db/103_mt_admin_serial_edit_tests.sql" 2>&1 | grep -E 'FAIL|PASSED|FAILED'
-- On a 102 build the Admin / add / main-serial checks fail (the functions do not exist or refuse Admin).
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
CREATE OR REPLACE FUNCTION pg_temp.q_user(p_uid text, p_sql text) RETURNS text LANGUAGE plpgsql AS $$
DECLARE v text;
BEGIN
  PERFORM set_config('request.jwt.claim.sub', p_uid, true); PERFORM set_config('request.jwt.claim.role', 'authenticated', true);
  SET LOCAL ROLE authenticated;
  BEGIN EXECUTE p_sql INTO v; EXCEPTION WHEN OTHERS THEN v := 'ERR ' || SQLSTATE; END;
  RESET ROLE; PERFORM set_config('request.jwt.claim.sub', '', true); PERFORM set_config('request.jwt.claim.role', '', true);
  RETURN v;
END $$;

\set SA  '''b0000000-0000-0000-0000-000000000001'''
\set ADM '''b0000000-0000-0000-0000-000000000002'''
\set PRD '''b0000000-0000-0000-0000-000000000003'''
\set DIS '''b0000000-0000-0000-0000-000000000004'''
INSERT INTO auth.users (id, email) VALUES (:SA,'sa@t'),(:ADM,'adm@t'),(:PRD,'prd@t'),(:DIS,'dis@t');
UPDATE public.users SET role_key='super_admin', status='active', full_name='Owner SA' WHERE id=:SA;
UPDATE public.users SET role_key='Admin', status='active' WHERE id=:ADM;
UPDATE public.users SET role_key='Production', status='active', departments='{Assembly}' WHERE id=:PRD;
UPDATE public.users SET role_key='super_admin', status='disabled' WHERE id=:DIS;

-- M-20 on the rack (issue 9101): 2 gearboxes + 1 motor at BOM issue, the second motor received later on a pending job.
-- R-20 on the rack (issue 9102): 1 motor + 3 controller cards. Bystander M-20 (issue 9103) carries GB140-77777.
UPDATE public.users SET role_key='Admin', status='disabled' WHERE id=:DIS;
\set SH  '''b0000000-0000-0000-0000-000000000005'''
INSERT INTO auth.users (id, email) VALUES (:SH,'sh@t');
UPDATE public.users SET role_key='Store Manager', status='active' WHERE id=:SH;
INSERT INTO public.items (code, name, category, unit, stock, is_critical) VALUES ('PLC-1','PLC unit','Electrical','Nos',5,true);

-- 301 READY (completed) M-20: 2 gearboxes issued, only 1 serial typed; a PLC with no criticalInput; a checkbox seal.
-- 302 Assembly M-20 on the rack set M-20-1; 303 R-20 on rack R-20-1#1 (same size 20). 304 a M-20 with no issue_id (linked by ref+serial).
INSERT INTO public.machine_log (id,issue_id,bom_key,bom_label,serial_no,stage,status,created_date,history,current_department,rack_slot) VALUES
 (301,9301,'M-20','K','SN-M20-0901','Ready','completed',current_date,'[]','Ready',NULL),
 (302,9302,'M-20','K','SN-M20-0902','Assembly','active',current_date,'[]','Assembly','M-20-1#1'),
 (303,9303,'R-20','K','SN-R20-0903','BOM Issued','active',current_date,'[]','BOM Issued','R-20-1#2'),
 (304,NULL,'M-20','K','SN-M20-0904','Mechanical','active',current_date,'[]','Mechanical',NULL);
INSERT INTO public.outward_log (event_date,type,ref,label,units,serial_no,issue_id,items) VALUES
 (current_date,'bom','M-20','K',1,'SN-M20-0901',9301,'[{"code":"GBX-140","name":"Gearbox 1:40","issueQty":2,"criticalInput":{"type":"serial","serials":["GB140-50001"]}},{"code":"PLC-1","name":"PLC unit","issueQty":1},{"code":"SEAL-45","name":"Oil seal","issueQty":2,"criticalInput":{"type":"checkbox","confirmed":true}},{"code":"MTR-X","name":"Motor","issueQty":1,"criticalInput":{"notIssued":true}},{"code":"BLT-M10","name":"Bolt","issueQty":24}]'),
 (current_date,'bom','M-20','K',1,'SN-M20-0902',9302,'[{"code":"GBX-140","name":"Gearbox 1:40","issueQty":1,"criticalInput":{"type":"serial","serials":["GB140-50002"]}}]'),
 (current_date,'bom','R-20','K',1,'SN-R20-0903',9303,'[]'),
 (current_date,'bom','M-20','K',1,'SN-M20-0904',NULL,'[{"code":"GBX-140","name":"Gearbox 1:40","issueQty":1,"criticalInput":{"type":"serial","serials":["GB140-50004"]}}]');
INSERT INTO public.pending_log (issue_id,bom_key,code,name,pending_qty,issue_qty,serial_no,event_date) VALUES (9301,'M-20','BLT-M10','Bolt',4,0,'SN-M20-0901',current_date);
-- audit join keys of machine 301 (who issued the BOM; a critical part given later from Pending Stock) + an unrelated row with the same text
INSERT INTO public.audit_log (type, module, action, ref, serial_no, item_code, details) VALUES
 ('outward_bom','Outward','BOM Issued: M-20 × 1','M-20','SN-M20-0901',NULL,'{}'),
 ('pending_fulfilled','Pending','Fulfilled: Encoder × 1','9301','SN-M20-0901','ENC-9','{"bomKey":"M-20","criticalInput":{"type":"serial","serials":["ENC9-001"]}}'),
 ('machine_stage','Machine','M-20 [SN-M20-0901] → Ready','M-20','SN-M20-0901',NULL,'{}'),
 ('outward_bom','Outward','BOM Issued: R-20 × 1','R-20','SN-M20-0901',NULL,'{}');
CREATE TEMP TABLE before_cnt AS SELECT (SELECT count(*) FROM public.items) i, (SELECT count(*) FROM public.stock_movements) sm, (SELECT count(*) FROM public.outward_log) o,
  (SELECT stock FROM public.items WHERE code='PLC-1') plc;
SELECT id AS oid_304 FROM public.outward_log WHERE serial_no='SN-M20-0904' \gset

-- ── 1. correct_critical_serial: Admin now allowed, on a READY machine ─────────────────
SELECT pg_temp.chk('Admin corrects a serial on a READY machine', pg_temp.as_user(:ADM,$q$SELECT public.correct_critical_serial(301,'outward',9301,'GBX-140','GB140-50001','GB140-50011','typo by staff')$q$) = '00000');
SELECT pg_temp.chk('the corrected serial is saved', (SELECT items->0->'criticalInput'->'serials' = '["GB140-50011"]'::jsonb FROM public.outward_log WHERE issue_id=9301));
SELECT pg_temp.chk('audit names the Admin (critical_serial_corrected, old -> new)', (SELECT user_role='Admin' AND action LIKE 'Serial corrected by Admin:%' AND old_value->>'serial'='GB140-50001' AND new_value->>'serial'='GB140-50011' FROM public.audit_log WHERE type='critical_serial_corrected'));
SELECT pg_temp.chk('Super Admin still allowed', pg_temp.as_user(:SA,$q$SELECT public.correct_critical_serial(302,'outward',9302,'GBX-140','GB140-50002','GB140-50012','typo by staff')$q$) = '00000');
SELECT pg_temp.chk('Production refused (42501)', pg_temp.as_user(:PRD,$q$SELECT public.correct_critical_serial(301,'outward',9301,'GBX-140','GB140-50011','GB140-50021','typo by staff')$q$) LIKE '42501%');
SELECT pg_temp.chk('Store Manager refused (42501)', pg_temp.as_user(:SH,$q$SELECT public.correct_critical_serial(301,'outward',9301,'GBX-140','GB140-50011','GB140-50021','typo by staff')$q$) LIKE '42501%');
SELECT pg_temp.chk('disabled Admin refused (42501)', pg_temp.as_user(:DIS,$q$SELECT public.correct_critical_serial(301,'outward',9301,'GBX-140','GB140-50011','GB140-50021','typo by staff')$q$) LIKE '42501%');
SELECT pg_temp.chk('duplicate still refused for Admin (23505)', pg_temp.as_user(:ADM,$q$SELECT public.correct_critical_serial(301,'outward',9301,'GBX-140','GB140-50011','gb140-50012','typo by staff')$q$) LIKE '23505%');

-- ── 2. add_critical_serial ──────────────────────────────────────────────────────────
SELECT pg_temp.chk('anon cannot call add_critical_serial', (SELECT has_function_privilege('anon','public.add_critical_serial(bigint,bigint,text,text,text)','EXECUTE'))=false);
SELECT pg_temp.chk('app users cannot call the internal duplicate helper', (SELECT has_function_privilege('authenticated','public.critical_serial_holder(text,text)','EXECUTE'))=false);
SELECT pg_temp.chk('add: Production refused (42501)', pg_temp.as_user(:PRD,$q$SELECT public.add_critical_serial(301,9301,'GBX-140','GB140-50031','missing at issue')$q$) LIKE '42501%');
SELECT pg_temp.chk('add: disabled Admin refused (42501)', pg_temp.as_user(:DIS,$q$SELECT public.add_critical_serial(301,9301,'GBX-140','GB140-50031','missing at issue')$q$) LIKE '42501%');
SELECT pg_temp.chk('add: reason required', pg_temp.as_user(:ADM,$q$SELECT public.add_critical_serial(301,9301,'GBX-140','GB140-50031','x')$q$) LIKE '22023%');
SELECT pg_temp.chk('add: duplicate on another machine refused naming it', (SELECT r LIKE '23505%' AND r LIKE '%SN-M20-0904%' FROM (SELECT pg_temp.as_user(:ADM,$q$SELECT public.add_critical_serial(301,9301,'GBX-140','GB140-50004','missing at issue')$q$) r) x));
SELECT pg_temp.chk('add: another machine''s BOM issue cannot be used', pg_temp.as_user(:ADM,$q$SELECT public.add_critical_serial(301,9302,'GBX-140','GB140-50031','missing at issue')$q$) LIKE 'P0002%');
SELECT pg_temp.chk('Admin adds the missing 2nd gearbox serial on the READY machine', pg_temp.as_user(:ADM,$q$SELECT public.add_critical_serial(301,9301,'GBX-140',' GB140-50031 ','missing at issue')$q$) = '00000');
SELECT pg_temp.chk('appended after the existing serial; qty kept', (SELECT items->0->'criticalInput'->'serials' = '["GB140-50011","GB140-50031"]'::jsonb AND (items->0->>'issueQty')='2' FROM public.outward_log WHERE issue_id=9301));
SELECT pg_temp.chk('add: every serial recorded now -> refused', pg_temp.as_user(:ADM,$q$SELECT public.add_critical_serial(301,9301,'GBX-140','GB140-50032','missing at issue')$q$) LIKE '22023%');
SELECT pg_temp.chk('add: Super Admin records the serial of a critical part issued without criticalInput', pg_temp.as_user(:SA,$q$SELECT public.add_critical_serial(301,9301,'PLC-1','PLC-7788','label found later')$q$) = '00000');
SELECT pg_temp.chk('PLC now carries {type: serial, serials: [PLC-7788]}', (SELECT items->1->'criticalInput' = '{"type":"serial","serials":["PLC-7788"]}'::jsonb FROM public.outward_log WHERE issue_id=9301));
SELECT pg_temp.chk('add: a Confirmed (checkbox) part takes no serial', pg_temp.as_user(:ADM,$q$SELECT public.add_critical_serial(301,9301,'SEAL-45','SEAL-1','label found later')$q$) LIKE '22023%');
SELECT pg_temp.chk('add: a part not issued takes no serial', pg_temp.as_user(:ADM,$q$SELECT public.add_critical_serial(301,9301,'MTR-X','MTRX-1','label found later')$q$) LIKE '22023%');
SELECT pg_temp.chk('add: a non-critical part takes no serial', pg_temp.as_user(:ADM,$q$SELECT public.add_critical_serial(301,9301,'BLT-M10','B-1','label found later')$q$) LIKE '22023%');
SELECT pg_temp.chk('add audit: critical_serial_added with who, before/after list and reason',
  (SELECT count(*)=2 FROM public.audit_log WHERE type='critical_serial_added')
  AND (SELECT user_role='Admin' AND new_value->>'serial'='GB140-50031' AND old_value->'serials'='["GB140-50011"]'::jsonb AND details->>'reason'='missing at issue' AND details->>'stage'='Ready' AND serial_no='SN-M20-0901'
       FROM public.audit_log WHERE type='critical_serial_added' AND item_code='GBX-140'));

-- ── 3. change_machine_serial ────────────────────────────────────────────────────────
SELECT pg_temp.chk('anon cannot call change_machine_serial', (SELECT has_function_privilege('anon','public.change_machine_serial(bigint,text,text,text)','EXECUTE'))=false);
SELECT pg_temp.chk('main serial: Production refused (42501)', pg_temp.as_user(:PRD,$q$SELECT public.change_machine_serial(301,'SN-M20-0901','SN-M20-0991','plate stamped wrong')$q$) LIKE '42501%');
SELECT pg_temp.chk('main serial: Store Manager refused (42501)', pg_temp.as_user(:SH,$q$SELECT public.change_machine_serial(301,'SN-M20-0901','SN-M20-0991','plate stamped wrong')$q$) LIKE '42501%');
SELECT pg_temp.chk('main serial: disabled Admin refused (42501)', pg_temp.as_user(:DIS,$q$SELECT public.change_machine_serial(301,'SN-M20-0901','SN-M20-0991','plate stamped wrong')$q$) LIKE '42501%');
SELECT pg_temp.chk('main serial: Production cannot write serial_no directly either', pg_temp.as_user(:PRD,$q$UPDATE public.machine_log SET serial_no='HACK' WHERE id=304$q$) <> '00000' OR (SELECT serial_no='SN-M20-0904' FROM public.machine_log WHERE id=304));
SELECT pg_temp.chk('main serial: reason required', pg_temp.as_user(:ADM,$q$SELECT public.change_machine_serial(301,'SN-M20-0901','SN-M20-0991','  ')$q$) LIKE '22023%');
SELECT pg_temp.chk('main serial: same value refused', pg_temp.as_user(:ADM,$q$SELECT public.change_machine_serial(301,'SN-M20-0901','SN-M20-0901','plate stamped wrong')$q$) LIKE '22023%');
SELECT pg_temp.chk('main serial: stale old serial refused (P0002)', pg_temp.as_user(:ADM,$q$SELECT public.change_machine_serial(301,'SN-OLD','SN-M20-0991','plate stamped wrong')$q$) LIKE 'P0002%');
SELECT pg_temp.chk('main serial: used by another M-20 (any stage) refused (23505)', (SELECT r LIKE '23505%' AND r LIKE '%Mechanical%' FROM (SELECT pg_temp.as_user(:ADM,$q$SELECT public.change_machine_serial(301,'SN-M20-0901','sn-m20-0904','plate stamped wrong')$q$) r) x));
SELECT pg_temp.chk('main serial: the other rack set of the same size refused (048 rule)', pg_temp.as_user(:ADM,$q$SELECT public.change_machine_serial(302,'SN-M20-0902','SN-R20-0903','plate stamped wrong')$q$) LIKE '23505%');
SELECT pg_temp.chk('main serial: the same serial on a DIFFERENT model off the rack is allowed', pg_temp.as_user(:ADM,$q$SELECT public.change_machine_serial(304,'SN-M20-0904','SN-R20-0903','plate stamped wrong')$q$) = '00000');
SELECT pg_temp.chk('no-issue_id machine: its BOM issue row (ref + serial) followed', (SELECT serial_no='SN-R20-0903' FROM public.outward_log WHERE id=:oid_304));
SELECT pg_temp.chk('Admin changes the main serial of the READY machine', pg_temp.as_user(:ADM,$q$SELECT public.change_machine_serial(301,'SN-M20-0901','SN-M20-0991','plate stamped wrong')$q$) = '00000');
SELECT pg_temp.chk('machine row: new serial; stage, status and history kept', (SELECT serial_no='SN-M20-0991' AND stage='Ready' AND status='completed' AND history='[]'::jsonb FROM public.machine_log WHERE id=301));
SELECT pg_temp.chk('its BOM issue row and Pending Stock row follow; items untouched', (SELECT serial_no='SN-M20-0991' AND items->0->'criticalInput'->'serials'='["GB140-50011","GB140-50031"]'::jsonb FROM public.outward_log WHERE issue_id=9301) AND (SELECT serial_no='SN-M20-0991' FROM public.pending_log WHERE issue_id=9301));
SELECT pg_temp.chk('old serial kept in former_serials; audit rows untouched (immutable)',
  (SELECT former_serials='{SN-M20-0901}' FROM public.machine_log WHERE id=301)
  AND (SELECT count(*)=4 FROM public.audit_log WHERE serial_no='SN-M20-0901' AND type IN ('outward_bom','pending_fulfilled','machine_stage')));
SELECT pg_temp.chk('a serial this machine used before cannot go to another M-20', pg_temp.as_user(:ADM,$q$SELECT public.change_machine_serial(302,'SN-M20-0902','SN-M20-0901','plate stamped wrong')$q$) LIKE '23505%');
SELECT pg_temp.chk('department user: direct UPDATE of former_serials refused (42501)', pg_temp.as_user(:PRD,$q$UPDATE public.machine_log SET former_serials='{SN-M20-0904}' WHERE id=302$q$) LIKE '42501%' AND (SELECT former_serials='{}' FROM public.machine_log WHERE id=302));
SELECT pg_temp.chk('Store Manager: direct UPDATE of former_serials refused (42501)', pg_temp.as_user(:SH,$q$UPDATE public.machine_log SET former_serials='{X}' WHERE id=301$q$) LIKE '42501%' OR (SELECT former_serials='{SN-M20-0901}' FROM public.machine_log WHERE id=301));
SELECT pg_temp.chk('department staff cannot rewrite the serial (identity guard)', pg_temp.as_user(:PRD,$q$UPDATE public.machine_log SET serial_no='X-1' WHERE id=301$q$) <> '00000' OR (SELECT serial_no='SN-M20-0991' FROM public.machine_log WHERE id=301));
SELECT pg_temp.chk('other machines untouched', (SELECT serial_no='SN-M20-0902' FROM public.machine_log WHERE id=302) AND (SELECT serial_no='SN-M20-0902' FROM public.outward_log WHERE issue_id=9302));
SELECT pg_temp.chk('Super Admin may change it too (case-only change is not a duplicate)', pg_temp.as_user(:SA,$q$SELECT public.change_machine_serial(301,'SN-M20-0991','sn-m20-0991','lower case on plate')$q$) = '00000');
SELECT pg_temp.chk('main serial audit: machine_serial_changed with who, old -> new, stage, reason, rows moved; earlier audit rows keep the old serial',
  (SELECT count(*)=3 FROM public.audit_log WHERE type='machine_serial_changed')
  AND (SELECT user_role='Admin' AND old_value->>'serial_no'='SN-M20-0901' AND new_value->>'serial_no'='SN-M20-0991' AND serial_no='SN-M20-0991'
              AND details->>'reason'='plate stamped wrong' AND details->>'stage'='Ready' AND (details->>'outward_rows')::int=1 AND (details->>'pending_rows')::int=1
              AND action LIKE 'Machine serial changed by Admin:%'
       FROM public.audit_log WHERE type='machine_serial_changed' AND (details->>'machine_id')::int=301 AND user_role='Admin')
  AND (SELECT count(*)=2 FROM public.audit_log WHERE type IN ('critical_serial_added') AND serial_no='SN-M20-0901'));
SELECT pg_temp.chk('stock, items and outward row count unchanged', (SELECT i=(SELECT count(*) FROM public.items) AND sm=(SELECT count(*) FROM public.stock_movements) AND o=(SELECT count(*) FROM public.outward_log) AND plc=(SELECT stock FROM public.items WHERE code='PLC-1') FROM before_cnt));

SELECT 'FAILED: ' || count(*) FROM t_results WHERE NOT ok;
SELECT 'PASSED: ' || count(*) FROM t_results WHERE ok;
