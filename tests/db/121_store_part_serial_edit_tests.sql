-- Tests for migration 121: the store may correct / add PART serial numbers and add a pending job (store_raise_pending_item) (owner 2027-01-01 10:34
-- "सीरियल में एडिट भी कर सकना चाहिए ... वो पुराने गलत डाले थे ना, वो नए वाले उनसे डलवाऊंगा"). Runs against a
-- database built with 001..121:
--   ERP_TEST_DB=erp_t121 bash tests/db/build_local_db.sh 121
--   su postgres -c "psql -q -d erp_t121 -f tests/db/121_store_part_serial_edit_tests.sql" 2>&1 | grep -E 'FAIL|PASSED|FAILED'
-- On a 120 build the Store checks fail (store refused, store_part_serial_editor missing).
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

\set ADM '''b1190000-0000-0000-0000-000000000002'''
\set PRD '''b1190000-0000-0000-0000-000000000003'''
\set DIS '''b1190000-0000-0000-0000-000000000004'''
\set SH  '''b1190000-0000-0000-0000-000000000005'''
\set PUR '''b1190000-0000-0000-0000-000000000006'''
INSERT INTO auth.users (id, email) VALUES (:ADM,'adm@t'),(:PRD,'prd@t'),(:DIS,'dis@t'),(:SH,'sh@t'),(:PUR,'pur@t');
UPDATE public.users SET role_key='Admin', status='active' WHERE id=:ADM;
UPDATE public.users SET role_key='Production', status='active', departments='{Assembly}' WHERE id=:PRD;
UPDATE public.users SET role_key='Store Manager', status='disabled' WHERE id=:DIS;
UPDATE public.users SET role_key='Store Manager', status='active', full_name='Store Keeper' WHERE id=:SH;
UPDATE public.users SET role_key='Purchase Manager', status='active' WHERE id=:PUR;
INSERT INTO public.items (code, name, category, unit, stock, is_critical) VALUES ('PLC-9','PLC unit','Electrical','Nos',5,true);

-- 401 Mechanical M-20: 2 gearboxes issued, 1 serial typed (a wrong placeholder) + a PLC with no serial. 402 bystander carrying GB-77777.
INSERT INTO public.machine_log (id,issue_id,bom_key,bom_label,serial_no,stage,status,created_date,history,current_department) VALUES
 (401,9401,'M-20','K','SN-M20-1401','Mechanical','active',current_date,'[]','Mechanical'),
 (402,9402,'M-20','K','SN-M20-1402','Ready','completed',current_date,'[]','Ready');
INSERT INTO public.outward_log (event_date,type,ref,label,units,serial_no,issue_id,items) VALUES
 (current_date,'bom','M-20','K',1,'SN-M20-1401',9401,'[{"code":"GBX-9","name":"Gearbox","issueQty":2,"criticalInput":{"type":"serial","serials":["0000"]}},{"code":"PLC-9","name":"PLC unit","issueQty":1}]'),
 (current_date,'bom','M-20','K',1,'SN-M20-1402',9402,'[{"code":"GBX-9","name":"Gearbox","issueQty":1,"criticalInput":{"type":"serial","serials":["GB-77777"]}}]');
CREATE TEMP TABLE before_cnt AS SELECT (SELECT count(*) FROM public.stock_movements) sm, (SELECT stock FROM public.items WHERE code='PLC-9') plc;

-- ── 0. the probe ─────────────────────────────────────────────────────────────────────
SELECT pg_temp.chk('store_part_serial_editor: true for the store', pg_temp.q_user(:SH, 'SELECT public.store_part_serial_editor()::text') = 'true');
SELECT pg_temp.chk('store_part_serial_editor: false for Production (outward.bom but no inward.submit)', pg_temp.q_user(:PRD, 'SELECT public.store_part_serial_editor()::text') = 'false');
SELECT pg_temp.chk('store_part_serial_editor: false for Purchase (inward but no outward.bom)', pg_temp.q_user(:PUR, 'SELECT public.store_part_serial_editor()::text') = 'false');
SELECT pg_temp.chk('store_part_serial_editor: false for a disabled store account', pg_temp.q_user(:DIS, 'SELECT public.store_part_serial_editor()::text') = 'false');
CREATE OR REPLACE FUNCTION pg_temp.as_anon(p_sql text) RETURNS text LANGUAGE plpgsql AS $$
DECLARE v text;
BEGIN
  SET LOCAL ROLE anon;
  BEGIN EXECUTE p_sql; v := '00000'; EXCEPTION WHEN OTHERS THEN v := SQLSTATE; END;
  RESET ROLE;
  RETURN v;
END $$;
SELECT pg_temp.chk('anon cannot call the probe (42501)', pg_temp.as_anon('SELECT public.store_part_serial_editor()') = '42501');

-- ── 1. correct: the store replaces an old wrong serial ─────────────────────────────────
SELECT pg_temp.chk('store corrects a wrong part serial', pg_temp.as_user(:SH,$q$SELECT public.correct_critical_serial(401,'outward',9401,'GBX-9','0000','GB-50001','old wrong serial')$q$) = '00000');
SELECT pg_temp.chk('the corrected serial is saved', (SELECT items->0->'criticalInput'->'serials' = '["GB-50001"]'::jsonb FROM public.outward_log WHERE issue_id=9401));
SELECT pg_temp.chk('audit names Stores (critical_serial_corrected, old -> new, reason)', (SELECT user_role='Store Manager' AND action LIKE 'Serial corrected by Stores:%' AND old_value->>'serial'='0000' AND new_value->>'serial'='GB-50001' AND details->>'reason'='old wrong serial' FROM public.audit_log WHERE type='critical_serial_corrected' ORDER BY id DESC LIMIT 1));
SELECT pg_temp.chk('duplicate still refused for the store (23505)', pg_temp.as_user(:SH,$q$SELECT public.correct_critical_serial(401,'outward',9401,'GBX-9','GB-50001','GB-77777','old wrong serial')$q$) LIKE '23505%');
SELECT pg_temp.chk('reason still required', pg_temp.as_user(:SH,$q$SELECT public.correct_critical_serial(401,'outward',9401,'GBX-9','GB-50001','GB-50009','x')$q$) LIKE '22023%');
SELECT pg_temp.chk('stale old serial still refused', pg_temp.as_user(:SH,$q$SELECT public.correct_critical_serial(401,'outward',9401,'GBX-9','0000','GB-50009','old wrong serial')$q$) LIKE 'P0002%');
SELECT pg_temp.chk('Production still refused (42501)', pg_temp.as_user(:PRD,$q$SELECT public.correct_critical_serial(401,'outward',9401,'GBX-9','GB-50001','GB-50021','typo by staff')$q$) LIKE '42501%');
SELECT pg_temp.chk('Purchase refused (42501)', pg_temp.as_user(:PUR,$q$SELECT public.correct_critical_serial(401,'outward',9401,'GBX-9','GB-50001','GB-50021','typo by staff')$q$) LIKE '42501%');
SELECT pg_temp.chk('disabled store account refused (42501)', pg_temp.as_user(:DIS,$q$SELECT public.correct_critical_serial(401,'outward',9401,'GBX-9','GB-50001','GB-50021','typo by staff')$q$) LIKE '42501%');
SELECT pg_temp.chk('Admin still allowed', pg_temp.as_user(:ADM,$q$SELECT public.correct_critical_serial(402,'outward',9402,'GBX-9','GB-77777','GB-77778','typo by staff')$q$) = '00000');
SELECT pg_temp.chk('Admin audit still says Admin', (SELECT action LIKE 'Serial corrected by Admin:%' FROM public.audit_log WHERE type='critical_serial_corrected' ORDER BY id DESC LIMIT 1));

-- ── 2. add: the store types the missing serial ─────────────────────────────────────────
SELECT pg_temp.chk('store adds the missing gearbox serial', pg_temp.as_user(:SH,$q$SELECT public.add_critical_serial(401,9401,'GBX-9','GB-50002','missing serial')$q$) = '00000');
SELECT pg_temp.chk('both serials now recorded', (SELECT items->0->'criticalInput'->'serials' = '["GB-50001","GB-50002"]'::jsonb FROM public.outward_log WHERE issue_id=9401));
SELECT pg_temp.chk('audit names Stores (critical_serial_added)', (SELECT action LIKE 'Serial added by Stores:%' FROM public.audit_log WHERE type='critical_serial_added' ORDER BY id DESC LIMIT 1));
SELECT pg_temp.chk('a full part refuses another serial', pg_temp.as_user(:SH,$q$SELECT public.add_critical_serial(401,9401,'GBX-9','GB-50003','missing serial')$q$) LIKE '22023%');
SELECT pg_temp.chk('Production add refused (42501)', pg_temp.as_user(:PRD,$q$SELECT public.add_critical_serial(401,9401,'PLC-9','PLC-001','missing serial')$q$) LIKE '42501%');

-- ── 3. the main serial / identity stays admin-only ─────────────────────────────────────
SELECT pg_temp.chk('store cannot change the machine main serial (42501)', pg_temp.as_user(:SH,$q$SELECT public.change_machine_serial(401,'SN-M20-1401','SN-M20-1499','store try')$q$) LIKE '42501%');
SELECT pg_temp.chk('main serial unchanged', (SELECT serial_no='SN-M20-1401' FROM public.machine_log WHERE id=401));
SELECT pg_temp.chk('store cannot write machine_log.serial_no directly', pg_temp.as_user(:SH,$q$UPDATE public.machine_log SET serial_no='SN-X' WHERE id=401$q$) <> '00000' OR (SELECT serial_no='SN-M20-1401' FROM public.machine_log WHERE id=401));
SELECT pg_temp.chk('stock never touched', (SELECT sm = (SELECT count(*) FROM public.stock_movements) AND plc = (SELECT stock FROM public.items WHERE code='PLC-9') FROM before_cnt));

-- ── 4. store_raise_pending_item: the store desk's Add pending (owner 09:54 "ऐड पेंडिंग") ─────────────────────
INSERT INTO public.machine_log (id,issue_id,bom_key,bom_label,serial_no,stage,status,created_date,history,current_department,hold_active,hold_reason) VALUES
 (403,9403,'M-20','K','SN-M20-1403','Electrical','active',current_date,'[]','Electrical',true,'motor bracket');
SELECT pg_temp.chk('store adds a pending job for Mechanical', pg_temp.as_user(:SH,$q$SELECT public.store_raise_pending_item(401,'Tighten the belt guard','Mechanical')$q$) = '00000');
SELECT pg_temp.chk('row: open, raised in Stores by the store, fault, no hand-over', (SELECT status='open' AND raised_in_department='Stores' AND raised_by=:SH::uuid AND kind='fault' AND raised_in_handover_id IS NULL AND assigned_department='Mechanical' FROM public.pending_handover_items WHERE description='Tighten the belt guard'));
SELECT pg_temp.chk('store adds an owed part for Stores with code / qty / reason', pg_temp.as_user(:SH,$q$SELECT public.store_raise_pending_item(401,'Cover plate missing','Stores','owed','PLC-9','PLC unit',1,'not in store')$q$) = '00000');
SELECT pg_temp.chk('owed row keeps the part fields', (SELECT kind='owed' AND item_code='PLC-9' AND item_name='PLC unit' AND qty=1 AND reason='not in store' FROM public.pending_handover_items WHERE description='Cover plate missing'));
SELECT pg_temp.chk('Production refused (42501) — 077 gap stays closed', pg_temp.as_user(:PRD,$q$SELECT public.store_raise_pending_item(401,'x job','Mechanical')$q$) LIKE '42501%');
SELECT pg_temp.chk('Purchase refused (42501)', pg_temp.as_user(:PUR,$q$SELECT public.store_raise_pending_item(401,'x job','Mechanical')$q$) LIKE '42501%');
SELECT pg_temp.chk('disabled store refused (42501)', pg_temp.as_user(:DIS,$q$SELECT public.store_raise_pending_item(401,'x job','Mechanical')$q$) LIKE '42501%');
SELECT pg_temp.chk('anon cannot call it (42501)', pg_temp.as_anon($q$SELECT public.store_raise_pending_item(401,'x job','Mechanical')$q$) = '42501');
SELECT pg_temp.chk('Ready machine refused', pg_temp.as_user(:SH,$q$SELECT public.store_raise_pending_item(402,'x job','Mechanical')$q$) LIKE '22023%');
SELECT pg_temp.chk('held machine refused', pg_temp.as_user(:SH,$q$SELECT public.store_raise_pending_item(403,'x job','Electrical')$q$) LIKE '22023%');
SELECT pg_temp.chk('unknown machine refused', pg_temp.as_user(:SH,$q$SELECT public.store_raise_pending_item(999,'x job','Electrical')$q$) LIKE 'P0002%');
SELECT pg_temp.chk('bad department refused', pg_temp.as_user(:SH,$q$SELECT public.store_raise_pending_item(401,'x job','Ready')$q$) LIKE '22023%');
SELECT pg_temp.chk('bad kind refused', pg_temp.as_user(:SH,$q$SELECT public.store_raise_pending_item(401,'x job','Mechanical','resolved')$q$) LIKE '22023%');
SELECT pg_temp.chk('empty description refused', pg_temp.as_user(:SH,$q$SELECT public.store_raise_pending_item(401,'   ','Mechanical')$q$) LIKE '22023%');
SELECT pg_temp.chk('negative qty refused', pg_temp.as_user(:SH,$q$SELECT public.store_raise_pending_item(401,'x job','Stores','owed','PLC-9','PLC unit',-1,'')$q$) LIKE '22023%');
SELECT pg_temp.chk('RLS unchanged: the store still cannot insert a fault row directly', pg_temp.as_user(:SH,$q$INSERT INTO public.pending_handover_items (machine_id, raised_in_department, raised_by, description, assigned_department, kind) VALUES (401,'Stores','b1190000-0000-0000-0000-000000000005','direct try','Mechanical','fault')$q$) <> '00000');
SELECT pg_temp.chk('only the 2 store jobs were written', (SELECT count(*) = 2 FROM public.pending_handover_items WHERE machine_id IN (401,402,403)));

-- ── 5. READ access for the store desk (owner 12:11: assembled rack machines looked EMPTY for the store) ─────────
-- 404: Assembly machine on rack slot M-20-1#1 whose Mechanical hand-over is parked (release required, not released).
INSERT INTO public.machine_log (id,issue_id,bom_key,bom_label,serial_no,stage,status,created_date,history,current_department,rack_slot) VALUES
 (404,9404,'M-20','K','SN-M20-1404','Assembly','active',current_date,'[]','Assembly','M-20-1#1');
INSERT INTO public.handover_events (id, machine_id, bom_key, from_department, to_department, sent_by, expected_duration_minutes, actual_duration_minutes, accept_timeout_minutes, status, release_required)
 VALUES (94040, 404, 'M-20', 'Assembly', 'Mechanical', :ADM, 60, 60, 120, 'pending', true);
INSERT INTO public.pending_handover_items (machine_id, raised_in_department, description, assigned_department, kind) VALUES (404,'Assembly','Wire the lamp','Assembly','owed');
SELECT pg_temp.chk('store sees the Assembly machine', pg_temp.q_user(:SH, $q$SELECT count(*)::text FROM public.machine_log WHERE id = 404$q$) = '1');
SELECT pg_temp.chk('store sees its parked rack hand-over', pg_temp.q_user(:SH, $q$SELECT count(*)::text FROM public.handover_events WHERE machine_id = 404 AND status = 'pending' AND release_required$q$) = '1');
SELECT pg_temp.chk('store sees the open job on it', pg_temp.q_user(:SH, $q$SELECT count(*)::text FROM public.pending_handover_items WHERE machine_id = 404$q$) = '1');
SELECT pg_temp.chk('store sees machines of every department', pg_temp.q_user(:SH, $q$SELECT count(*)::text FROM public.machine_log WHERE id IN (401,402,403,404)$q$) = '4');
SELECT pg_temp.chk('store still cannot UPDATE the machine', pg_temp.as_user(:SH, $q$UPDATE public.machine_log SET stage = 'Mechanical', current_department = 'Mechanical' WHERE id = 404$q$) <> '00000' OR (SELECT stage = 'Assembly' FROM public.machine_log WHERE id = 404));
SELECT pg_temp.chk('store still cannot UPDATE the hand-over', pg_temp.as_user(:SH, $q$UPDATE public.handover_events SET status = 'accepted' WHERE id = 94040$q$) <> '00000' OR (SELECT status = 'pending' FROM public.handover_events WHERE id = 94040));
SELECT pg_temp.chk('store still cannot INSERT a hand-over', pg_temp.as_user(:SH, $q$INSERT INTO public.handover_events (machine_id, bom_key, from_department, to_department, sent_by, expected_duration_minutes, actual_duration_minutes, accept_timeout_minutes, status) VALUES (404,'M-20','Assembly','Mechanical','b1190000-0000-0000-0000-000000000005',60,60,120,'pending')$q$) <> '00000');
SELECT pg_temp.chk('store still cannot DELETE the machine', pg_temp.as_user(:SH, $q$DELETE FROM public.machine_log WHERE id = 404$q$) <> '00000' OR (SELECT count(*) = 1 FROM public.machine_log WHERE id = 404));
SELECT pg_temp.chk('Production (Assembly) does NOT gain other departments', pg_temp.q_user(:PRD, $q$SELECT count(*)::text FROM public.machine_log WHERE id = 401$q$) = '0');
SELECT pg_temp.chk('Purchase does NOT gain machine read', pg_temp.q_user(:PUR, $q$SELECT count(*)::text FROM public.machine_log WHERE id = 404$q$) = '0');
SELECT pg_temp.chk('disabled store sees nothing', pg_temp.q_user(:DIS, $q$SELECT count(*)::text FROM public.machine_log WHERE id = 404$q$) = '0');

SELECT CASE WHEN bool_and(ok) THEN 'ALL ' || count(*) || ' PASSED' ELSE 'FAILED: ' || string_agg(name, ' | ') FILTER (WHERE NOT ok) END FROM t_results;
