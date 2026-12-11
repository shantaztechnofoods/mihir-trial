-- Tests for migrations 087 (stock goes up only via Inward / PO / Super Admin),
-- 088 (Production Head audit scope) and 089 (Store Manager BOM issue / serial guard).
-- Run against erp_test built with 001..089:
--   bash tests/db/build_local_db.sh 089
--   su postgres -c "psql -q -d erp_test -f tests/db/087_089_db_security_tests.sql" 2>&1 | grep -E 'FAIL|PASSED|FAILED'
-- Against a 086 build the 087/088/089 checks FAIL (the holes are open).
-- Users: super admin, Admin, Store Manager ({}), Purchase Manager, Production (Mechanical),
-- dept_staff (Mechanical), dept_staff (Electrical), Production Head (Mechanical),
-- Production Head with no departments, a disabled Admin, anon.
\set ON_ERROR_STOP off
\pset format unaligned
\pset tuples_only on
CREATE TEMP TABLE t_results (name text, ok boolean);
GRANT ALL ON t_results TO PUBLIC;
CREATE OR REPLACE FUNCTION pg_temp.chk(p_name text, p_ok boolean) RETURNS void LANGUAGE plpgsql AS $$
BEGIN INSERT INTO t_results VALUES (p_name, coalesce(p_ok,false));
      RAISE NOTICE '%  %', CASE WHEN coalesce(p_ok,false) THEN 'PASS' ELSE 'FAIL' END, p_name; END $$;
CREATE OR REPLACE FUNCTION pg_temp.as_user(p_uid text, p_sql text) RETURNS text LANGUAGE plpgsql AS $$
DECLARE v text;
BEGIN
  PERFORM set_config('request.jwt.claim.sub', p_uid, true);
  PERFORM set_config('request.jwt.claim.role', CASE WHEN p_uid = '' THEN 'anon' ELSE 'authenticated' END, true);
  IF p_uid = '' THEN SET LOCAL ROLE anon; ELSE SET LOCAL ROLE authenticated; END IF;
  BEGIN EXECUTE p_sql; v := '00000'; EXCEPTION WHEN OTHERS THEN v := SQLSTATE || ' ' || SQLERRM; END;
  RESET ROLE; PERFORM set_config('request.jwt.claim.sub', '', true); PERFORM set_config('request.jwt.claim.role', '', true);
  RETURN v;
END $$;
CREATE OR REPLACE FUNCTION pg_temp.q_user(p_uid text, p_sql text) RETURNS text LANGUAGE plpgsql AS $$
DECLARE v text;
BEGIN
  PERFORM set_config('request.jwt.claim.sub', p_uid, true);
  PERFORM set_config('request.jwt.claim.role', CASE WHEN p_uid = '' THEN 'anon' ELSE 'authenticated' END, true);
  IF p_uid = '' THEN SET LOCAL ROLE anon; ELSE SET LOCAL ROLE authenticated; END IF;
  BEGIN EXECUTE p_sql INTO v; EXCEPTION WHEN OTHERS THEN v := 'ERR ' || SQLSTATE || ' ' || SQLERRM; END;
  RESET ROLE; PERFORM set_config('request.jwt.claim.sub', '', true); PERFORM set_config('request.jwt.claim.role', '', true);
  RETURN v;
END $$;
CREATE OR REPLACE FUNCTION pg_temp.stock(p_code text) RETURNS numeric LANGUAGE sql AS $$ SELECT stock FROM public.items WHERE code = p_code $$;
CREATE OR REPLACE FUNCTION pg_temp.mv(p_uid text, p_code text, p_type text, p_qty numeric) RETURNS text LANGUAGE sql AS $$
  SELECT pg_temp.as_user(p_uid, format('SELECT public.record_stock_movement(%L,%L,%s)', p_code, p_type, p_qty)) $$;

\set SA    '''e0000000-0000-0000-0000-000000000001'''
\set ADM   '''e0000000-0000-0000-0000-000000000002'''
\set STORE '''e0000000-0000-0000-0000-000000000003'''
\set PM    '''e0000000-0000-0000-0000-000000000004'''
\set PRD   '''e0000000-0000-0000-0000-000000000005'''
\set DEPT  '''e0000000-0000-0000-0000-000000000006'''
\set ELEC  '''e0000000-0000-0000-0000-000000000007'''
\set PH    '''e0000000-0000-0000-0000-000000000008'''
\set PH0   '''e0000000-0000-0000-0000-000000000009'''
\set OFF   '''e0000000-0000-0000-0000-000000000010'''
INSERT INTO auth.users (id, email) VALUES (:SA,'sa@t'),(:ADM,'adm@t'),(:STORE,'st@t'),(:PM,'pm@t'),(:PRD,'prd@t'),
  (:DEPT,'dept@t'),(:ELEC,'elec@t'),(:PH,'ph@t'),(:PH0,'ph0@t'),(:OFF,'off@t');
UPDATE public.users SET role_key='super_admin',      status='active',   full_name='Super Boss', departments='{}'           WHERE id=:SA;
UPDATE public.users SET role_key='Admin',            status='active',   full_name='Ada Admin',  departments='{}'           WHERE id=:ADM;
UPDATE public.users SET role_key='Store Manager',    status='active',   full_name='Sam Store',  departments='{}'           WHERE id=:STORE;
UPDATE public.users SET role_key='Purchase Manager', status='active',   full_name='Pia Buyer',  departments='{}'           WHERE id=:PM;
UPDATE public.users SET role_key='Production',       status='active',   full_name='Pro Mech',   departments='{Mechanical}' WHERE id=:PRD;
UPDATE public.users SET role_key='dept_staff',       status='active',   full_name='Dee Staff',  departments='{Mechanical}' WHERE id=:DEPT;
UPDATE public.users SET role_key='dept_staff',       status='active',   full_name='Eli Elec',   departments='{Electrical}' WHERE id=:ELEC;
UPDATE public.users SET role_key='Production Head',  status='active',   full_name='Hal Head',   departments='{Mechanical}' WHERE id=:PH;
UPDATE public.users SET role_key='Production Head',  status='active',   full_name='Nil Head',   departments='{}'           WHERE id=:PH0;
UPDATE public.users SET role_key='Admin',            status='disabled', full_name='Old Admin',  departments='{}'           WHERE id=:OFF;

INSERT INTO public.items (code, name, category, unit, stock, min_stock) VALUES
  ('IT-1', 'Bolt', 'Hardware', 'pcs', 10, 2), ('IT-2', 'Nut', 'Hardware', 'pcs', 20, 2), ('IT-3', 'Gear', 'Mech', 'pcs', 5, 1);

-- ── 0. shape ────────────────────────────────────────────────────────────────
SELECT pg_temp.chk('087 guard trigger is on stock_movements (BEFORE INSERT)',
  EXISTS (SELECT 1 FROM pg_trigger WHERE tgname='stock_movements_increase_guard' AND tgrelid='public.stock_movements'::regclass AND NOT tgisinternal));
SELECT pg_temp.chk('087/088/089 SECURITY DEFINER helpers pin search_path',
  (SELECT bool_and(prosecdef AND array_to_string(proconfig, ',') LIKE 'search_path=public%') FROM pg_proc
    WHERE proname IN ('stock_increase_allowed','is_production_head','audit_row_in_departments','machine_log_serial_guard')
      AND pronamespace = 'public'::regnamespace)
  AND (SELECT count(*) FROM pg_proc WHERE proname IN ('stock_increase_allowed','is_production_head','audit_row_in_departments','machine_log_serial_guard')
      AND pronamespace = 'public'::regnamespace) = 4);
SELECT pg_temp.chk('anon cannot EXECUTE the new helpers; authenticated cannot call stock_increase_allowed directly',
  NOT has_function_privilege('anon', 'public.stock_increase_allowed(text,text,numeric)', 'EXECUTE')
  AND NOT has_function_privilege('authenticated', 'public.stock_increase_allowed(text,text,numeric)', 'EXECUTE')
  AND NOT has_function_privilege('anon', 'public.is_production_head()', 'EXECUTE')
  AND NOT has_function_privilege('anon', 'public.audit_row_in_departments(jsonb,uuid,text[],bigint[])', 'EXECUTE'));
SELECT pg_temp.chk('088 policy is RESTRICTIVE, SELECT only; audit_select untouched',
  EXISTS (SELECT 1 FROM pg_policies WHERE tablename='audit_log' AND policyname='audit_select_production_head_scope' AND permissive='RESTRICTIVE' AND cmd='SELECT')
  AND EXISTS (SELECT 1 FROM pg_policies WHERE tablename='audit_log' AND policyname='audit_select' AND permissive='PERMISSIVE'));
SELECT pg_temp.chk('no RLS policy calls auth.uid() unwrapped (advisor auth_rls_initplan)',
  (SELECT count(*) FROM pg_policies WHERE schemaname='public'
     AND (coalesce(qual,'')||coalesce(with_check,'')) ~ 'auth\.uid\(\)'
     AND (coalesce(qual,'')||coalesce(with_check,'')) !~ 'SELECT auth\.uid\(\)') = 0);

-- ── 1. (087) a floor user can no longer ADD stock ───────────────────────────
SELECT pg_temp.chk('dept_staff production_issue +1000 REFUSED 42501 (the hole)',
  pg_temp.mv(:DEPT, 'IT-1', 'production_issue', 1000) LIKE '42501%Inward%' AND pg_temp.stock('IT-1') = 10);
SELECT pg_temp.chk('dept_staff return_in +5 refused', pg_temp.mv(:DEPT, 'IT-1', 'return_in', 5) LIKE '42501%' AND pg_temp.stock('IT-1') = 10);
SELECT pg_temp.chk('dept_staff production_output / sales_out / return_out +5 refused',
  pg_temp.mv(:DEPT, 'IT-1', 'production_output', 5) LIKE '42501%' AND pg_temp.mv(:DEPT, 'IT-1', 'sales_out', 5) LIKE '42501%'
  AND pg_temp.mv(:DEPT, 'IT-1', 'return_out', 5) LIKE '42501%' AND pg_temp.stock('IT-1') = 10);
SELECT pg_temp.chk('Production (outward.bom) production_issue +5 with no issue of its own REFUSED',
  pg_temp.mv(:PRD, 'IT-1', 'production_issue', 5) LIKE '42501%' AND pg_temp.stock('IT-1') = 10);
SELECT pg_temp.chk('Production return_in +1 with no issue of its own REFUSED',
  pg_temp.mv(:PRD, 'IT-1', 'return_in', 1) LIKE '42501%' AND pg_temp.stock('IT-1') = 10);
SELECT pg_temp.chk('Production manual_adjustment +1 refused (unchanged)', pg_temp.mv(:PRD, 'IT-1', 'manual_adjustment', 1) LIKE '42501%');
SELECT pg_temp.chk('anon / disabled Admin refused',
  pg_temp.mv('', 'IT-1', 'purchase_in', 1) LIKE '42501%' AND pg_temp.mv(:OFF, 'IT-1', 'purchase_in', 1) LIKE '42501%');

-- negatives still work
SELECT pg_temp.chk('dept_staff production_issue -2 still allowed (Pending Stock fulfil)',
  pg_temp.mv(:DEPT, 'IT-1', 'production_issue', -2) = '00000' AND pg_temp.stock('IT-1') = 8);
SELECT pg_temp.chk('dept_staff puts back its own issue (+2, "Fulfill undone (not saved)")',
  pg_temp.mv(:DEPT, 'IT-1', 'production_issue', 2) = '00000' AND pg_temp.stock('IT-1') = 10);
SELECT pg_temp.chk('…but not one unit more (+1 refused, stock never above the start)',
  pg_temp.mv(:DEPT, 'IT-1', 'production_issue', 1) LIKE '42501%' AND pg_temp.stock('IT-1') = 10);
SELECT pg_temp.chk('Production BOM issue -3 then "BOM rollback" +3 allowed',
  pg_temp.mv(:PRD, 'IT-2', 'production_issue', -3) = '00000' AND pg_temp.mv(:PRD, 'IT-2', 'production_issue', 3) = '00000'
  AND pg_temp.stock('IT-2') = 20);
SELECT pg_temp.chk('Production "Issue now" -2 then "— undo" return_in +2 allowed; a 3rd unit refused',
  pg_temp.mv(:PRD, 'IT-3', 'production_issue', -2) = '00000' AND pg_temp.mv(:PRD, 'IT-3', 'return_in', 2) = '00000'
  AND pg_temp.mv(:PRD, 'IT-3', 'return_in', 1) LIKE '42501%' AND pg_temp.stock('IT-3') = 5);
SELECT pg_temp.chk('another user''s issue does not let dept_staff add (Production -2, dept +1 refused)',
  pg_temp.mv(:PRD, 'IT-1', 'production_issue', -2) = '00000' AND pg_temp.mv(:DEPT, 'IT-1', 'production_issue', 1) LIKE '42501%'
  AND pg_temp.stock('IT-1') = 8);
-- an issue older than 30 minutes cannot be "undone" into new stock
ALTER TABLE public.stock_movements DISABLE TRIGGER stock_movements_no_update;   -- local test DB only
UPDATE public.stock_movements SET created_at = created_at - interval '2 hours' WHERE created_by = :PRD AND item_code = 'IT-1';
ALTER TABLE public.stock_movements ENABLE TRIGGER stock_movements_no_update;
SELECT pg_temp.chk('an issue older than 30 minutes cannot be put back by a floor role',
  pg_temp.mv(:PRD, 'IT-1', 'production_issue', 2) LIKE '42501%' AND pg_temp.stock('IT-1') = 8);

-- Inward / PO / Super Admin / adjust path
SELECT pg_temp.chk('Purchase Manager purchase_in +5 allowed (Inward)', pg_temp.mv(:PM, 'IT-1', 'purchase_in', 5) = '00000' AND pg_temp.stock('IT-1') = 13);
SELECT pg_temp.chk('Purchase Manager production_issue +1 refused (no adjust, no own issue)', pg_temp.mv(:PM, 'IT-1', 'production_issue', 1) LIKE '42501%');
SELECT pg_temp.chk('Store Manager purchase_in +1 and manual_adjustment +2 allowed (Inward / adjust)',
  pg_temp.mv(:STORE, 'IT-1', 'purchase_in', 1) = '00000' AND pg_temp.mv(:STORE, 'IT-1', 'manual_adjustment', 2) = '00000' AND pg_temp.stock('IT-1') = 16);
SELECT pg_temp.chk('Admin production_issue +1 allowed (inventory.adjust)', pg_temp.mv(:ADM, 'IT-1', 'production_issue', 1) = '00000' AND pg_temp.stock('IT-1') = 17);
SELECT pg_temp.chk('Super Admin return_in +1 and manual_adjustment +1 allowed',
  pg_temp.mv(:SA, 'IT-1', 'return_in', 1) = '00000' AND pg_temp.mv(:SA, 'IT-1', 'manual_adjustment', 1) = '00000' AND pg_temp.stock('IT-1') = 19);
SELECT pg_temp.chk('service role still allowed (SQL editor fix)',
  (SELECT public.record_stock_movement('IT-1','production_issue',1) ->> 'success') = 'true' AND pg_temp.stock('IT-1') = 20);

-- existing return / receipt flows keep working
INSERT INTO public.machine_log (id,bom_key,bom_label,serial_no,stage,status,created_date,history,current_department)
  VALUES (901,'M-74','K','SN-901','Mechanical','active',current_date,'[]','Mechanical');
INSERT INTO public.pending_handover_items (id,machine_id,description,kind,status,assigned_department,raised_in_department,raised_by,qty,item_name,item_code)
  VALUES (9001,901,'Bolt','owed','open','Mechanical','Assembly',:PRD,3,'Bolt','IT-3');
SELECT pg_temp.chk('Production receive_pending_part (owed part arrives) still adds stock',
  pg_temp.as_user(:PRD, 'SELECT public.receive_pending_part(9001, 2)') = '00000' AND pg_temp.stock('IT-3') = 7);
UPDATE public.users SET overrides = '{"actions":{"outward":{"delete":true}}}' WHERE id = :PRD;
INSERT INTO public.outward_log (id,event_date,type,ref,label,units,serial_no,issue_id,items) VALUES
  (9101,current_date,'bom','M-10','Rack',1,'SN-R9',9101,'[{"code":"IT-2","issueQty":4}]');
INSERT INTO public.machine_log (id,issue_id,bom_key,bom_label,serial_no,stage,status,created_date,history,current_department,rack_slot)
  VALUES (910,9101,'M-10','Rack','SN-R9','BOM Issued','active',current_date,'[]','BOM Issued','M-10-1#1');
SELECT pg_temp.chk('Remove From Rack (outward.delete, not Super Admin) still returns the parts (return_in +4)',
  pg_temp.as_user(:PRD, 'SELECT public.rack_remove_machine(910)') = '00000' AND pg_temp.stock('IT-2') = 24);
UPDATE public.users SET overrides = '{}' WHERE id = :PRD;

-- ── 2. (088) Production Head audit scope ────────────────────────────────────
INSERT INTO public.machine_log (id,bom_key,bom_label,serial_no,stage,status,created_date,history,current_department)
  VALUES (920,'M-20','K','SN-920','Electrical','active',current_date,'[]','Electrical');
SELECT pg_temp.as_user(:SA,   $q$INSERT INTO public.audit_log (type,module,action,details) VALUES ('t_mech_dept','Machine','a','{"department":"Mechanical"}')$q$);
SELECT pg_temp.as_user(:SA,   $q$INSERT INTO public.audit_log (type,module,action,details) VALUES ('t_to_mech','Machine','a','{"fromDepartment":"Assembly","toDepartment":"Mechanical"}')$q$);
SELECT pg_temp.as_user(:SA,   $q$INSERT INTO public.audit_log (type,module,action,details) VALUES ('t_mech_machine','Machine','a','{"machineId":901}')$q$);
SELECT pg_temp.as_user(:DEPT, $q$INSERT INTO public.audit_log (type,module,action,details) VALUES ('t_by_mech_staff','Machine','a','{}')$q$);
SELECT pg_temp.as_user(:PH,   $q$INSERT INTO public.audit_log (type,module,action,details) VALUES ('t_own','Machine','a','{}')$q$);
SELECT pg_temp.as_user(:PH0,  $q$INSERT INTO public.audit_log (type,module,action,details) VALUES ('t_own0','Machine','a','{}')$q$);
SELECT pg_temp.as_user(:PM,   $q$INSERT INTO public.audit_log (type,module,action,details) VALUES ('t_po','Pipeline','a','{"vendor":"Acme"}')$q$);
SELECT pg_temp.as_user(:SA,   $q$INSERT INTO public.audit_log (type,module,action,details) VALUES ('t_elec_dept','Machine','a','{"department":"Electrical","machineId":920}')$q$);
SELECT pg_temp.as_user(:ELEC, $q$INSERT INTO public.audit_log (type,module,action,details) VALUES ('t_by_elec_staff','Machine','a','{}')$q$);
SELECT pg_temp.as_user(:SA,   $q$INSERT INTO public.audit_log (type,module,action,details) VALUES ('t_settings','Settings','a','{}')$q$);
SELECT pg_temp.chk('Production Head (Mechanical) sees own + Mechanical rows only',
  pg_temp.q_user(:PH, $q$SELECT string_agg(type, ',' ORDER BY type) FROM public.audit_log WHERE type LIKE 't\_%'$q$)
  = 't_by_mech_staff,t_mech_dept,t_mech_machine,t_own,t_to_mech');
SELECT pg_temp.chk('Production Head does NOT see PO, Settings, Electrical rows',
  pg_temp.q_user(:PH, $q$SELECT count(*)::text FROM public.audit_log WHERE type IN ('t_po','t_settings','t_elec_dept','t_by_elec_staff','t_own0')$q$) = '0');
SELECT pg_temp.chk('Production Head with no departments sees only his own actions',
  pg_temp.q_user(:PH0, $q$SELECT string_agg(type, ',') FROM public.audit_log WHERE type LIKE 't\_%'$q$) = 't_own0');
SELECT pg_temp.chk('Admin still sees every row',
  pg_temp.q_user(:ADM, $q$SELECT count(*)::text FROM public.audit_log WHERE type LIKE 't\_%'$q$) = '10');
SELECT pg_temp.chk('Super Admin still sees every row',
  pg_temp.q_user(:SA, $q$SELECT count(*)::text FROM public.audit_log WHERE type LIKE 't\_%'$q$) = '10');
SELECT pg_temp.chk('dept_staff unchanged (own rows only)',
  pg_temp.q_user(:DEPT, $q$SELECT string_agg(type, ',') FROM public.audit_log WHERE type LIKE 't\_%'$q$) = 't_by_mech_staff');
SELECT pg_temp.chk('anon sees no audit rows', pg_temp.q_user('', $q$SELECT count(*)::text FROM public.audit_log$q$) IN ('0') OR pg_temp.q_user('', $q$SELECT count(*)::text FROM public.audit_log$q$) LIKE 'ERR 42501%');
SELECT pg_temp.chk('Production Head can still write his own audit row with RETURNING',
  pg_temp.q_user(:PH, $q$INSERT INTO public.audit_log (type,module,action) VALUES ('t_ret','Machine','a') RETURNING type$q$) = 't_ret');

-- ── 3. (089) Store Manager BOM issue ────────────────────────────────────────
INSERT INTO public.machine_log (id,bom_key,bom_label,serial_no,stage,status,created_date,history,current_department,rack_slot)
  VALUES (930,'M-15','K','SN-R30','BOM Issued','active',current_date,'[]','BOM Issued','M-15-1#1'),
         (931,'M-30','K','SN-D31','Mechanical','active',current_date,'[]','Mechanical',NULL),
         (932,'M-30','K','SN-OK32','Ready','completed',current_date,'[]','Ready',NULL);
SELECT pg_temp.chk('Store Manager creates a rack machine with INSERT … RETURNING (was 42501)',
  pg_temp.q_user(:STORE, $q$INSERT INTO public.machine_log (bom_key,bom_label,serial_no,stage,status,created_date,history,current_department,created_by)
     VALUES ('M-30','K','SN-NEW1','BOM Issued','active',current_date,'[]','BOM Issued',$q$ || quote_literal(:SA) || $q$) RETURNING serial_no$q$) = 'SN-NEW1');
SELECT pg_temp.chk('created_by is stamped with the real caller, not the spoofed value',
  (SELECT created_by FROM public.machine_log WHERE serial_no = 'SN-NEW1') = :STORE);
SELECT pg_temp.chk('Store Manager creates a Direct Production machine (Assembly) and sees it',
  pg_temp.q_user(:STORE, $q$INSERT INTO public.machine_log (bom_key,bom_label,serial_no,stage,status,created_date,history,current_department)
     VALUES ('M-30','K','SN-NEW2','Assembly','active',current_date,'[]','Assembly') RETURNING serial_no$q$) = 'SN-NEW2'
  AND pg_temp.q_user(:STORE, $q$SELECT count(*)::text FROM public.machine_log WHERE serial_no IN ('SN-NEW1','SN-NEW2')$q$) = '2');
SELECT pg_temp.chk('Store Manager sees the rack (BOM Issued) sets made by others',
  pg_temp.q_user(:STORE, $q$SELECT count(*)::text FROM public.machine_log WHERE id = 930$q$) = '1');
SELECT pg_temp.chk('Store Manager still does NOT see department machines made by others',
  pg_temp.q_user(:STORE, $q$SELECT count(*)::text FROM public.machine_log WHERE id IN (901, 920, 931, 932)$q$) = '0');
SELECT pg_temp.chk('Production (Mechanical) does not gain the rack sets of others',
  pg_temp.q_user(:PRD, $q$SELECT count(*)::text FROM public.machine_log WHERE id = 930$q$) = '0');
SELECT pg_temp.chk('serial guard: same BOM + active serial refused for Store Manager (cannot see it)',
  pg_temp.as_user(:STORE, $q$INSERT INTO public.machine_log (bom_key,bom_label,serial_no,stage,status,created_date,history,current_department)
     VALUES ('M-30','K',' sn-d31 ','BOM Issued','active',current_date,'[]','BOM Issued')$q$) LIKE '23505%already active%');
SELECT pg_temp.chk('serial guard: serial of a READY machine refused',
  pg_temp.as_user(:STORE, $q$INSERT INTO public.machine_log (bom_key,bom_label,serial_no,stage,status,created_date,history,current_department)
     VALUES ('M-30','K','SN-OK32','BOM Issued','active',current_date,'[]','BOM Issued')$q$) LIKE '23505%READY%');
SELECT pg_temp.chk('serial guard: same serial on another BOM, and empty serials, are allowed',
  pg_temp.as_user(:STORE, $q$INSERT INTO public.machine_log (bom_key,bom_label,serial_no,stage,status,created_date,history,current_department)
     VALUES ('M-31','K','SN-D31','BOM Issued','active',current_date,'[]','BOM Issued')$q$) = '00000'
  AND pg_temp.as_user(:STORE, $q$INSERT INTO public.machine_log (bom_key,bom_label,serial_no,stage,status,created_date,history,current_department)
     VALUES ('M-31','K','','BOM Issued','active',current_date,'[]','BOM Issued')$q$) = '00000'
  AND pg_temp.as_user(:STORE, $q$INSERT INTO public.machine_log (bom_key,bom_label,serial_no,stage,status,created_date,history,current_department)
     VALUES ('M-31','K','','BOM Issued','active',current_date,'[]','BOM Issued')$q$) = '00000');
SELECT pg_temp.chk('serial guard applies to Super Admin too (same rule as the screen)',
  pg_temp.as_user(:SA, $q$INSERT INTO public.machine_log (bom_key,bom_label,serial_no,stage,status,created_date,history,current_department)
     VALUES ('M-15','K','SN-R30','BOM Issued','active',current_date,'[]','BOM Issued')$q$) LIKE '23505%');
SELECT pg_temp.chk('dept_staff (no outward.bom) still cannot insert a machine',
  pg_temp.as_user(:DEPT, $q$INSERT INTO public.machine_log (bom_key,bom_label,serial_no,stage,status,created_date,history,current_department)
     VALUES ('M-40','K','SN-X','BOM Issued','active',current_date,'[]','BOM Issued')$q$) LIKE '42501%');
SELECT pg_temp.chk('anon cannot see or insert machines',
  pg_temp.as_user('', $q$INSERT INTO public.machine_log (bom_key,serial_no,stage,status,created_date,history) VALUES ('M-40','SN-Y','BOM Issued','active',current_date,'[]')$q$) LIKE '42501%');

SELECT CASE WHEN bool_and(ok) THEN 'ALL ' || count(*) || ' PASSED' ELSE 'FAILED ' || count(*) FILTER (WHERE NOT ok) || '/' || count(*) END FROM t_results;
