-- Tests for migration 084: correct_critical_serial (Super Admin corrects a critical part's serial
-- number in the record it came from; owner 2026-12-10 14:35 IST). Runs against erp_test built with 001..084:
--   bash tests/db/build_local_db.sh 084
--   su postgres -c "psql -q -d erp_test -f tests/db/084_correct_critical_serial_tests.sql" 2>&1 | grep -E 'FAIL|PASSED|FAILED'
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
INSERT INTO public.machine_log (id,issue_id,bom_key,bom_label,serial_no,stage,status,created_date,history,current_department,rack_slot) VALUES
 (201,9101,'M-20','K','SN-M20-0457','BOM Issued','active',current_date,'[]','BOM Issued','M-20-1#1'),
 (202,9102,'R-20','K','SN-R20-0458','BOM Issued','active',current_date,'[]','BOM Issued','R-20-1#1'),
 (203,9103,'M-20','K','SN-M20-0450','Assembly','active',current_date,'[]','Assembly',NULL);
INSERT INTO public.outward_log (event_date,type,ref,label,units,serial_no,issue_id,items) VALUES
 (current_date,'bom','M-20','K',1,'SN-M20-0457',9101,'[{"code":"GBX-140","name":"Gearbox 1:40","issueQty":2,"criticalInput":{"type":"serial","serials":["GB140-88213","GB140-88214"]}},{"code":"MTR-3HP","name":"Main motor 3 HP","issueQty":1,"criticalInput":{"type":"serial","serials":["KM3-240917"]}},{"code":"BLT-M10","name":"Bolt","issueQty":24}]'),
 (current_date,'bom','R-20','K',1,'SN-R20-0458',9102,'[{"code":"CTL-24V","name":"Controller card 24V","issueQty":3,"criticalInput":{"type":"serial","serials":["CTL-001","CTL-002","CTL-003"]}}]'),
 (current_date,'bom','M-20','K',1,'SN-M20-0450',9103,'[{"code":"GBX-140","name":"Gearbox 1:40","issueQty":1,"criticalInput":{"type":"serial","serials":["GB140-77777"]}}]');
INSERT INTO public.pending_handover_items (id,machine_id,raised_in_department,assigned_department,description,kind,item_code,item_name,qty,critical,source,part_serial_no)
 VALUES (61,201,'Stores','Stores','Part not issued at BOM Outward: Main motor 3 HP','owed','MTR-3HP','Main motor 3 HP',1,true,'not_issued',NULL),
        (62,201,'Electrical','Electrical','Encoder replaced','owed','ENC-1','Encoder',1,true,NULL,'ENC-501');
INSERT INTO public.pending_item_receipts (id,pending_item_id,machine_id,item_code,item_name,qty_received,received_by_name,verification)
 VALUES (71,61,201,'MTR-3HP','Main motor 3 HP',1,'Mahesh','{"kind":"serial","critical":true,"serials":["KM3-240988"]}');
CREATE TEMP TABLE before_cnt AS SELECT (SELECT count(*) FROM public.items) i, (SELECT count(*) FROM public.stock_movements) sm,
  (SELECT count(*) FROM public.outward_log) o, (SELECT items FROM public.outward_log WHERE issue_id=9102) r20items,
  (SELECT items FROM public.outward_log WHERE issue_id=9103) other_items;

-- who may call it
SELECT pg_temp.chk('anon key cannot call it', (SELECT has_function_privilege('anon','public.correct_critical_serial(bigint,text,bigint,text,text,text,text)','EXECUTE'))=false);
SELECT pg_temp.chk('Admin is refused (42501)', pg_temp.as_user(:ADM,$q$SELECT public.correct_critical_serial(201,'outward',9101,'GBX-140','GB140-88214','GB140-88215','typo by staff')$q$) LIKE '42501%');
SELECT pg_temp.chk('Production user is refused (42501)', pg_temp.as_user(:PRD,$q$SELECT public.correct_critical_serial(201,'outward',9101,'GBX-140','GB140-88214','GB140-88215','typo by staff')$q$) LIKE '42501%');
SELECT pg_temp.chk('a disabled Super Admin is refused (42501)', pg_temp.as_user(:DIS,$q$SELECT public.correct_critical_serial(201,'outward',9101,'GBX-140','GB140-88214','GB140-88215','typo by staff')$q$) LIKE '42501%');
SELECT pg_temp.chk('nothing changed after the refusals', (SELECT items->0->'criticalInput'->'serials'->>1 FROM public.outward_log WHERE issue_id=9101)='GB140-88214' AND (SELECT count(*)=0 FROM public.audit_log WHERE type='critical_serial_corrected'));
SELECT pg_temp.chk('outward_log still has no direct UPDATE for app users', pg_temp.as_user(:SA,$q$UPDATE public.outward_log SET items='[]' WHERE issue_id=9101$q$) <> '00000' OR (SELECT jsonb_array_length(items)=3 FROM public.outward_log WHERE issue_id=9101));
SELECT pg_temp.chk('pending_item_receipts still refuses a direct UPDATE (append-only for app users)', pg_temp.as_user(:SA,$q$UPDATE public.pending_item_receipts SET verification='{}' WHERE id=71$q$) LIKE '42501%');

-- input checks
SELECT pg_temp.chk('reason required (3 letters)', pg_temp.as_user(:SA,$q$SELECT public.correct_critical_serial(201,'outward',9101,'GBX-140','GB140-88214','GB140-88215',' x ')$q$) LIKE '22023%');
SELECT pg_temp.chk('new serial required', pg_temp.as_user(:SA,$q$SELECT public.correct_critical_serial(201,'outward',9101,'GBX-140','GB140-88214','  ','typo by staff')$q$) LIKE '22023%');
SELECT pg_temp.chk('same serial refused', pg_temp.as_user(:SA,$q$SELECT public.correct_critical_serial(201,'outward',9101,'GBX-140','GB140-88214','GB140-88214','typo by staff')$q$) LIKE '22023%');
SELECT pg_temp.chk('unknown source refused', pg_temp.as_user(:SA,$q$SELECT public.correct_critical_serial(201,'audit',1,'GBX-140','GB140-88214','GB140-88215','typo by staff')$q$) LIKE '22023%');
SELECT pg_temp.chk('stale old serial refused (P0002)', pg_temp.as_user(:SA,$q$SELECT public.correct_critical_serial(201,'outward',9101,'GBX-140','GB140-00000','GB140-88215','typo by staff')$q$) LIKE 'P0002%');
SELECT pg_temp.chk('another machine''s BOM issue cannot be edited through this machine', pg_temp.as_user(:SA,$q$SELECT public.correct_critical_serial(201,'outward',9103,'GBX-140','GB140-77777','GB140-88215','typo by staff')$q$) LIKE 'P0002%');
SELECT pg_temp.chk('duplicate on another machine refused (23505) and names it', (SELECT r LIKE '23505%' AND r LIKE '%SN-M20-0450%' FROM (SELECT pg_temp.as_user(:SA,$q$SELECT public.correct_critical_serial(201,'outward',9101,'GBX-140','GB140-88214','gb140-77777','typo by staff')$q$) r) x));
SELECT pg_temp.chk('duplicate on the same machine refused', pg_temp.as_user(:SA,$q$SELECT public.correct_critical_serial(201,'outward',9101,'GBX-140','GB140-88214','GB140-88213','typo by staff')$q$) LIKE '23505%');
SELECT pg_temp.chk('duplicate held by a pending receipt refused', pg_temp.as_user(:SA,$q$SELECT public.correct_critical_serial(201,'outward',9101,'MTR-3HP','KM3-240917','KM3-240988','typo by staff')$q$) LIKE '23505%');
SELECT pg_temp.chk('same serial text on a DIFFERENT part is allowed (duplicate check is per part)', pg_temp.as_user(:SA,$q$SELECT public.correct_critical_serial(202,'outward',9102,'CTL-24V','CTL-003','GB140-77777','typo by staff')$q$) = '00000');

-- the three sources
SELECT pg_temp.chk('Super Admin corrects a BOM-issue serial', pg_temp.as_user(:SA,$q$SELECT public.correct_critical_serial(201,'outward',9101,'GBX-140','GB140-88214','GB140-88241','staff swapped two digits')$q$) = '00000');
SELECT pg_temp.chk('only that serial changed in the BOM issue row (qty, other serials, other lines kept)',
  (SELECT items->0->'criticalInput'->'serials' = '["GB140-88213","GB140-88241"]'::jsonb AND (items->0->>'issueQty')='2' AND items->1->'criticalInput'->'serials' = '["KM3-240917"]'::jsonb AND (items->2->>'issueQty')='24' FROM public.outward_log WHERE issue_id=9101));
SELECT pg_temp.chk('Super Admin corrects a serial received later on a pending job', pg_temp.as_user(:SA,$q$SELECT public.correct_critical_serial(201,'receipt',71,'MTR-3HP','KM3-240988','KM3-240989','wrong label read')$q$) = '00000');
SELECT pg_temp.chk('receipt: serial changed, qty and receiver kept', (SELECT verification->'serials'='["KM3-240989"]'::jsonb AND qty_received=1 AND received_by_name='Mahesh' FROM public.pending_item_receipts WHERE id=71));
SELECT pg_temp.chk('a receipt of another machine is refused', pg_temp.as_user(:SA,$q$SELECT public.correct_critical_serial(202,'receipt',71,'MTR-3HP','KM3-240989','KM3-240990','wrong label read')$q$) LIKE 'P0002%');
SELECT pg_temp.chk('Super Admin corrects a pending job part serial', pg_temp.as_user(:SA,$q$SELECT public.correct_critical_serial(201,'part_serial',62,'ENC-1','ENC-501','ENC-510','typo by staff')$q$) = '00000');
SELECT pg_temp.chk('part serial changed, job status kept', (SELECT part_serial_no='ENC-510' AND status='open' FROM public.pending_handover_items WHERE id=62));

-- audit + nothing else touched
SELECT pg_temp.chk('one audit row per correction: who, old -> new, machine, item, reason',
  (SELECT count(*)=4 FROM public.audit_log WHERE type='critical_serial_corrected')
  AND (SELECT user_role='super_admin' AND user_name='Owner SA' AND old_value->>'serial'='GB140-88214' AND new_value->>'serial'='GB140-88241' AND item_code='GBX-140' AND serial_no='SN-M20-0457'
         AND details->>'reason'='staff swapped two digits' AND details->>'source'='outward' AND (details->>'machine_id')::int=201
       FROM public.audit_log WHERE type='critical_serial_corrected' AND item_code='GBX-140'));
SELECT pg_temp.chk('stock, items and outward row count unchanged; other machine''s BOM issue unchanged',
  (SELECT i=(SELECT count(*) FROM public.items) AND sm=(SELECT count(*) FROM public.stock_movements) AND o=(SELECT count(*) FROM public.outward_log)
          AND other_items=(SELECT items FROM public.outward_log WHERE issue_id=9103) FROM before_cnt));

SELECT 'FAILED: ' || count(*) FROM t_results WHERE NOT ok;
SELECT 'PASSED: ' || count(*) FROM t_results WHERE ok;
