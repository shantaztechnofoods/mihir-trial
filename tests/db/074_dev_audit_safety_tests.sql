-- Tests for migration 074 (dev-audit safety). Run against erp_test built with 001..074:
--   bash tests/db/build_local_db.sh 074
--   su postgres -c "psql -q -d erp_test -f tests/db/074_dev_audit_safety_tests.sql" 2>&1 | grep -E 'FAIL|PASSED|FAILED'
-- Users: super admin, Admin, Store Manager, Purchase Manager, Production (Mechanical),
-- a department user (dept_staff, Mechanical) with NO stock permission except pending.fulfill,
-- a disabled Admin, anon and the service role.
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
CREATE OR REPLACE FUNCTION pg_temp.as_service(p_sql text) RETURNS text LANGUAGE plpgsql AS $$
DECLARE v text;
BEGIN
  PERFORM set_config('request.jwt.claim.sub', '', true); PERFORM set_config('request.jwt.claim.role', 'service_role', true);
  SET LOCAL ROLE service_role;
  BEGIN EXECUTE p_sql; v := '00000'; EXCEPTION WHEN OTHERS THEN v := SQLSTATE || ' ' || SQLERRM; END;
  RESET ROLE; PERFORM set_config('request.jwt.claim.role', '', true);
  RETURN v;
END $$;
CREATE OR REPLACE FUNCTION pg_temp.stock(p_code text) RETURNS numeric LANGUAGE sql AS $$ SELECT stock FROM public.items WHERE code = p_code $$;

\set SA    '''d0000000-0000-0000-0000-000000000001'''
\set ADM   '''d0000000-0000-0000-0000-000000000002'''
\set STORE '''d0000000-0000-0000-0000-000000000003'''
\set PM    '''d0000000-0000-0000-0000-000000000004'''
\set PRD   '''d0000000-0000-0000-0000-000000000005'''
\set DEPT  '''d0000000-0000-0000-0000-000000000006'''
\set OFF   '''d0000000-0000-0000-0000-000000000007'''
INSERT INTO auth.users (id, email) VALUES (:SA,'sa@t'),(:ADM,'adm@t'),(:STORE,'st@t'),(:PM,'pm@t'),(:PRD,'prd@t'),(:DEPT,'dept@t'),(:OFF,'off@t');
UPDATE public.users SET role_key='super_admin',      status='active',   full_name='Super Boss', departments='{}'           WHERE id=:SA;
UPDATE public.users SET role_key='Admin',            status='active',   full_name='Ada Admin',  departments='{}'           WHERE id=:ADM;
UPDATE public.users SET role_key='Store Manager',    status='active',   full_name='Sam Store',  departments='{}'           WHERE id=:STORE;
UPDATE public.users SET role_key='Purchase Manager', status='active',   full_name='Pia Buyer',  departments='{}'           WHERE id=:PM;
UPDATE public.users SET role_key='Production',       status='active',   full_name='Pro Mech',   departments='{Mechanical}' WHERE id=:PRD;
UPDATE public.users SET role_key='dept_staff',       status='active',   full_name='Dee Staff',  departments='{Mechanical}' WHERE id=:DEPT;
UPDATE public.users SET role_key='Admin',            status='disabled', full_name='Old Admin',  departments='{}'           WHERE id=:OFF;

INSERT INTO public.items (code, name, category, unit, stock, min_stock) VALUES
  ('IT-1', 'Bolt', 'Hardware', 'pcs', 10, 2),
  ('IT-2', 'Nut',  'Hardware', 'pcs', 20, 2);

-- ── 0. shape ────────────────────────────────────────────────────────────────
SELECT pg_temp.chk('receive_po / next_po_number / fulfil_pending_on_inward are SECURITY DEFINER',
  (SELECT bool_and(prosecdef) FROM pg_proc WHERE oid IN (to_regprocedure('public.receive_po(text,jsonb,date,jsonb)'),
     to_regprocedure('public.next_po_number()'), to_regprocedure('public.fulfil_pending_on_inward(text,jsonb)'))));
SELECT pg_temp.chk('anon cannot EXECUTE any 074 RPC or record_stock_movement',
  NOT has_function_privilege('anon', 'public.receive_po(text,jsonb,date,jsonb)', 'EXECUTE')
  AND NOT has_function_privilege('anon', 'public.next_po_number()', 'EXECUTE')
  AND NOT has_function_privilege('anon', 'public.fulfil_pending_on_inward(text,jsonb)', 'EXECUTE')
  AND NOT has_function_privilege('anon', 'public.record_stock_movement(text,text,numeric,text,text,text,uuid,text)', 'EXECUTE'));
SELECT pg_temp.chk('authenticated can EXECUTE the 074 RPCs',
  has_function_privilege('authenticated', 'public.receive_po(text,jsonb,date,jsonb)', 'EXECUTE')
  AND has_function_privilege('authenticated', 'public.next_po_number()', 'EXECUTE')
  AND has_function_privilege('authenticated', 'public.fulfil_pending_on_inward(text,jsonb)', 'EXECUTE'));
SELECT pg_temp.chk('authenticated has no INSERT/UPDATE/DELETE/TRUNCATE on stock_movements',
  NOT has_table_privilege('authenticated', 'public.stock_movements', 'INSERT')
  AND NOT has_table_privilege('authenticated', 'public.stock_movements', 'UPDATE')
  AND NOT has_table_privilege('authenticated', 'public.stock_movements', 'DELETE')
  AND NOT has_table_privilege('authenticated', 'public.stock_movements', 'TRUNCATE')
  AND has_table_privilege('authenticated', 'public.stock_movements', 'SELECT'));
SELECT pg_temp.chk('authenticated keeps INSERT on item_history + audit_log (the app writes them), loses TRUNCATE',
  has_table_privilege('authenticated', 'public.item_history', 'INSERT') AND has_table_privilege('authenticated', 'public.audit_log', 'INSERT')
  AND NOT has_table_privilege('authenticated', 'public.item_history', 'TRUNCATE') AND NOT has_table_privilege('authenticated', 'public.audit_log', 'TRUNCATE'));
SELECT pg_temp.chk('v_dept_roster is security_invoker',
  (SELECT 'security_invoker=true' = ANY (reloptions) FROM pg_class WHERE oid = 'public.v_dept_roster'::regclass));
SELECT pg_temp.chk('no RLS policy calls auth.uid() unwrapped (advisor auth_rls_initplan)',
  (SELECT count(*) FROM pg_policies WHERE schemaname='public'
     AND (coalesce(qual,'')||coalesce(with_check,'')) ~ 'auth\.uid\(\)'
     AND (coalesce(qual,'')||coalesce(with_check,'')) !~ 'SELECT auth\.uid\(\)') = 0);

-- ── 1. (#1) record_stock_movement permission per movement type ──────────────
SELECT pg_temp.chk('dept user (no stock permission) manual_adjustment +5 is refused 42501',
  pg_temp.as_user(:DEPT, $q$SELECT public.record_stock_movement('IT-1','manual_adjustment',5)$q$) LIKE '42501%');
SELECT pg_temp.chk('dept user purchase_in +5 is refused 42501',
  pg_temp.as_user(:DEPT, $q$SELECT public.record_stock_movement('IT-1','purchase_in',5)$q$) LIKE '42501%');
SELECT pg_temp.chk('dept user return_in +5 is refused 42501',
  pg_temp.as_user(:DEPT, $q$SELECT public.record_stock_movement('IT-1','return_in',5)$q$) LIKE '42501%');
SELECT pg_temp.chk('refusals left stock at 10', pg_temp.stock('IT-1') = 10);
SELECT pg_temp.chk('dept user production_issue -1 allowed (holds pending.fulfill — Pending Stock fulfil)',
  pg_temp.as_user(:DEPT, $q$SELECT public.record_stock_movement('IT-1','production_issue',-1)$q$) = '00000' AND pg_temp.stock('IT-1') = 9);
SELECT pg_temp.chk('Production (outward.bom) production_issue -1 allowed (BOM issue)',
  pg_temp.as_user(:PRD, $q$SELECT public.record_stock_movement('IT-1','production_issue',-1,'BOM','x','BOM: K')$q$) = '00000' AND pg_temp.stock('IT-1') = 8);
SELECT pg_temp.chk('Production purchase_in +1 refused',
  pg_temp.as_user(:PRD, $q$SELECT public.record_stock_movement('IT-1','purchase_in',1)$q$) LIKE '42501%');
SELECT pg_temp.chk('Production purchase_in -1 (old client label containing "po") checked as an issue → allowed',
  pg_temp.as_user(:PRD, $q$SELECT public.record_stock_movement('IT-1','purchase_in',-1)$q$) = '00000' AND pg_temp.stock('IT-1') = 7);
SELECT pg_temp.chk('Production return_in +1 allowed (undo of a part issue, outward.bom)',
  pg_temp.as_user(:PRD, $q$SELECT public.record_stock_movement('IT-1','return_in',1)$q$) = '00000' AND pg_temp.stock('IT-1') = 8);
SELECT pg_temp.chk('Store Manager (inventory.adjust) manual_adjustment +2 allowed',
  pg_temp.as_user(:STORE, $q$SELECT public.record_stock_movement('IT-1','manual_adjustment',2)$q$) = '00000' AND pg_temp.stock('IT-1') = 10);
SELECT pg_temp.chk('Purchase Manager (inward.submit) purchase_in +1 allowed (Inward page)',
  pg_temp.as_user(:PM, $q$SELECT public.record_stock_movement('IT-1','purchase_in',1)$q$) = '00000' AND pg_temp.stock('IT-1') = 11);
SELECT pg_temp.chk('Purchase Manager manual_adjustment refused',
  pg_temp.as_user(:PM, $q$SELECT public.record_stock_movement('IT-1','manual_adjustment',1)$q$) LIKE '42501%');
SELECT pg_temp.chk('Super Admin manual_adjustment -1 allowed (Correction)',
  pg_temp.as_user(:SA, $q$SELECT public.record_stock_movement('IT-1','manual_adjustment',-1)$q$) = '00000' AND pg_temp.stock('IT-1') = 10);
SELECT pg_temp.chk('disabled Admin refused',
  pg_temp.as_user(:OFF, $q$SELECT public.record_stock_movement('IT-1','manual_adjustment',1)$q$) LIKE '42501%');
SELECT pg_temp.chk('anon refused',
  pg_temp.as_user('', $q$SELECT public.record_stock_movement('IT-1','manual_adjustment',1)$q$) LIKE '42501%');
SELECT pg_temp.chk('service role still allowed',
  pg_temp.as_service($q$SELECT public.record_stock_movement('IT-1','manual_adjustment',1)$q$) = '00000' AND pg_temp.stock('IT-1') = 11);
SELECT pg_temp.as_user(:STORE, format($q$SELECT public.record_stock_movement('IT-2','manual_adjustment',1,NULL,NULL,'spoof',%L,'Super Boss')$q$, :SA)) AS r \gset
SELECT pg_temp.chk('ledger names the real caller, not p_user_id/p_user_name from the client',
  :'r' = '00000' AND (SELECT created_by = :STORE AND created_by_name = 'Sam Store' FROM public.stock_movements WHERE notes = 'spoof'));

-- receive_pending_part (department receiver: finishTransfer, no inward.submit) still inwards stock.
INSERT INTO public.machine_log (id,bom_key,bom_label,serial_no,stage,status,created_date,history,current_department)
  VALUES (901,'M-74','K','SN-901','Mechanical','active',current_date,'[]','Mechanical');
INSERT INTO public.pending_handover_items (id,machine_id,description,kind,status,assigned_department,raised_in_department,raised_by,qty,item_name,item_code)
  VALUES (9001,901,'Bolt','owed','open','Mechanical','Assembly',:PRD,3,'Bolt','IT-1');
SELECT pg_temp.chk('Production (Mechanical) receive_pending_part still adds stock via record_stock_movement',
  pg_temp.as_user(:PRD, 'SELECT public.receive_pending_part(9001, 2)') = '00000' AND pg_temp.stock('IT-1') = 13);

-- ── 2. (#8) items: stock only through the engine ────────────────────────────
SELECT pg_temp.chk('Store Manager direct UPDATE items.stock refused 42501',
  pg_temp.as_user(:STORE, $q$UPDATE public.items SET stock = 999 WHERE code = 'IT-1'$q$) LIKE '42501%');
SELECT pg_temp.chk('Super Admin direct UPDATE items.status / trend refused 42501',
  pg_temp.as_user(:SA, $q$UPDATE public.items SET status = 'safe', trend = '[1]' WHERE code = 'IT-1'$q$) LIKE '42501%');
SELECT pg_temp.chk('stock unchanged (13)', pg_temp.stock('IT-1') = 13);
SELECT pg_temp.as_user(:ADM, $q$UPDATE public.items SET name = 'Bolt M6', min_stock = 3 WHERE code = 'IT-1'$q$) AS r \gset
SELECT pg_temp.chk('metadata edit (name, min_stock) still works for inventory.edit',
  :'r' = '00000' AND (SELECT name FROM public.items WHERE code='IT-1') = 'Bolt M6');
SELECT pg_temp.chk('service role / SQL editor may still fix stock directly',
  pg_temp.as_service($q$UPDATE public.items SET stock = stock WHERE code = 'IT-1'$q$) = '00000');

-- ── 3. (#2) receive_po ──────────────────────────────────────────────────────
INSERT INTO public.purchase_orders (id, vendor, status, line_items) VALUES
  ('PO-7', 'Acme', 'ordered', '[{"code":"IT-1","name":"Bolt","qty":5,"unit":"pcs"},{"code":"IT-2","name":"Nut","qty":4,"unit":"pcs"},{"code":"NOPE","name":"Not in master","qty":2}]');
SELECT pg_temp.chk('dept user cannot receive a PO (42501)',
  pg_temp.as_user(:DEPT, $q$SELECT public.receive_po('PO-7')$q$) LIKE '42501%');
SELECT pg_temp.chk('PO still ordered after refusal', (SELECT status FROM public.purchase_orders WHERE id='PO-7') = 'ordered');
SELECT pg_temp.chk('over-receipt refused (IT-1 6 > 5 ordered) and nothing changed',
  pg_temp.as_user(:PM, $q$SELECT public.receive_po('PO-7', '[{"code":"IT-1","qty":6}]')$q$) LIKE '22023%'
  AND (SELECT status FROM public.purchase_orders WHERE id='PO-7') = 'ordered' AND pg_temp.stock('IT-1') = 13);
SELECT pg_temp.chk('Purchase Manager receives PO-7 (IT-1 net 3 after 2 auto-fulfilled, IT-2 4)',
  pg_temp.as_user(:PM, $q$SELECT public.receive_po('PO-7', '[{"code":"IT-1","qty":3},{"code":"IT-2","qty":4},{"code":"NOPE","qty":2}]', DATE '2026-12-05', '[{"action":"Received"}]')$q$) = '00000');
SELECT pg_temp.chk('stock added once: IT-1 13→16, IT-2 21→25',
  pg_temp.stock('IT-1') = 16 AND pg_temp.stock('IT-2') = 25);
SELECT pg_temp.chk('PO is received with date + activity log',
  (SELECT status = 'received' AND received_date = DATE '2026-12-05' AND activity_log = '[{"action":"Received"}]' FROM public.purchase_orders WHERE id='PO-7'));
SELECT pg_temp.chk('3 inward rows written (full line qty, created_by = receiver)',
  (SELECT count(*) = 3 AND bool_and(created_by = :PM) AND sum(qty) = 11 FROM public.inward_log WHERE from_po='PO-7'));
SELECT pg_temp.chk('receive_po twice: second call raises "already received"',
  pg_temp.as_user(:PM, $q$SELECT public.receive_po('PO-7', '[{"code":"IT-1","qty":3},{"code":"IT-2","qty":4}]')$q$) LIKE 'P0001%already received%');
SELECT pg_temp.chk('receive_po twice adds stock only once (IT-1 16, IT-2 25), no extra inward rows',
  pg_temp.stock('IT-1') = 16 AND pg_temp.stock('IT-2') = 25 AND (SELECT count(*) FROM public.inward_log WHERE from_po='PO-7') = 3);
SELECT pg_temp.chk('stock_movements: exactly one purchase_in per line for PO-7',
  (SELECT count(*) FROM public.stock_movements WHERE reference_id='PO-7' AND movement_type='purchase_in') = 2);
SELECT pg_temp.chk('unknown PO → P0002',
  pg_temp.as_user(:PM, $q$SELECT public.receive_po('PO-404')$q$) LIKE 'P0002%');

-- ── 4. (#4) next_po_number ──────────────────────────────────────────────────
INSERT INTO public.purchase_orders (id, vendor, status) VALUES ('PO-41', 'Acme', 'pending'), ('PO-0009', 'Acme', 'pending');
-- re-running the migration (idempotent) moves the counter past the highest existing PO-n
\ir ../../supabase/migrations/074_dev_audit_safety.sql
CREATE TEMP TABLE t_po (id text); GRANT ALL ON t_po TO PUBLIC;
SELECT pg_temp.as_user(:PM, $q$INSERT INTO t_po SELECT public.next_po_number()$q$) AS r \gset
SELECT pg_temp.chk('Purchase Manager gets PO-42 (continues after PO-41)',
  :'r' = '00000' AND (SELECT id FROM t_po) = 'PO-42');
INSERT INTO public.purchase_orders (id, vendor, status) VALUES ('PO-43', 'Acme', 'pending');  -- an old tab's max+1
SELECT pg_temp.as_user(:PM, $q$INSERT INTO t_po SELECT public.next_po_number()$q$) AS r \gset
SELECT pg_temp.chk('next number skips one an old tab already used (PO-43 → PO-44)',
  :'r' = '00000' AND (SELECT max(id) FROM t_po) = 'PO-44');
SELECT pg_temp.chk('dept user cannot take a PO number', pg_temp.as_user(:DEPT, 'SELECT public.next_po_number()') LIKE '42501%');
SELECT pg_temp.chk('authenticated cannot touch the sequence directly',
  pg_temp.as_user(:PM, $q$SELECT setval('public.po_number_seq', 1)$q$) LIKE '42501%');

-- ── 5. (#6) fulfil_pending_on_inward ────────────────────────────────────────
INSERT INTO public.pending_log (id, code, name, pending_qty, issue_qty, bom_key) VALUES (7001, 'IT-2', 'Nut', 3, 0, 'K'), (7002, 'IT-2', 'Nut', 5, 1, 'K');
SELECT pg_temp.chk('over-fulfil refused and nothing changed',
  pg_temp.as_user(:PM, $q$SELECT public.fulfil_pending_on_inward('IT-2', '[{"id":7001,"qty":4}]')$q$) LIKE '22023%'
  AND pg_temp.stock('IT-2') = 25 AND (SELECT pending_qty FROM public.pending_log WHERE id=7001) = 3);
SELECT pg_temp.chk('Purchase Manager (inward.submit, no pending.clear) auto-fulfils 3 + 2 in one call',
  pg_temp.as_user(:PM, $q$SELECT public.fulfil_pending_on_inward('IT-2', '[{"id":7001,"qty":3},{"id":7002,"qty":2}]')$q$) = '00000');
SELECT pg_temp.chk('stock 25 → 20, 7001 closed, 7002 left 3 with issue 3',
  pg_temp.stock('IT-2') = 20 AND NOT EXISTS (SELECT 1 FROM public.pending_log WHERE id=7001)
  AND (SELECT pending_qty = 3 AND issue_qty = 3 FROM public.pending_log WHERE id=7002));
SELECT pg_temp.as_user(:PM, 'DELETE FROM public.pending_log WHERE id=7002') AS r \gset
SELECT pg_temp.chk('Purchase Manager direct DELETE of pending_log is still refused by RLS (0 rows)',
  :'r' = '00000' AND EXISTS (SELECT 1 FROM public.pending_log WHERE id=7002));
UPDATE public.pending_log SET pending_qty = 500 WHERE id = 7002;
SELECT pg_temp.chk('insufficient stock → whole call refused, pending row unchanged',
  pg_temp.as_user(:PM, $q$SELECT public.fulfil_pending_on_inward('IT-2', '[{"id":7002,"qty":100}]')$q$) LIKE '23514%'
  AND pg_temp.stock('IT-2') = 20 AND (SELECT pending_qty FROM public.pending_log WHERE id=7002) = 500);
SELECT pg_temp.chk('disabled Admin refused',
  pg_temp.as_user(:OFF, $q$SELECT public.fulfil_pending_on_inward('IT-2', '[{"id":7002,"qty":1}]')$q$) LIKE '42501%');

-- ── 6. (#7) audit rows carry the real caller ────────────────────────────────
SELECT pg_temp.chk('dept user inserts an audit row claiming to be the Super Admin — accepted…',
  pg_temp.as_user(:DEPT, format($q$INSERT INTO public.audit_log (user_id, user_name, user_role, type, module, action) VALUES (%L, 'Super Boss', 'super_admin', 'spoof_test', 'Test', 'spoof')$q$, :SA)) = '00000');
SELECT pg_temp.chk('…but stored in the dept user''s own name: audit rows cannot be written in someone else''s name',
  (SELECT user_id = :DEPT AND user_name = 'Dee Staff' AND user_role = 'dept_staff' FROM public.audit_log WHERE type = 'spoof_test'));
SELECT pg_temp.chk('no audit row exists in the Super Admin''s name for that action',
  NOT EXISTS (SELECT 1 FROM public.audit_log WHERE type = 'spoof_test' AND user_id = :SA));
SELECT pg_temp.as_user(:DEPT, format($q$INSERT INTO public.item_history (item_code, event_type, quantity_change, stock_after, created_by, created_by_name, notes) VALUES ('IT-1','Created',0,0,%L,'Super Boss','hist-spoof')$q$, :SA)) AS r \gset
SELECT pg_temp.chk('item_history author stamped too',
  :'r' = '00000' AND (SELECT created_by = :DEPT AND created_by_name = 'Dee Staff' FROM public.item_history WHERE notes = 'hist-spoof'));
SELECT pg_temp.chk('dept user cannot INSERT into stock_movements directly',
  pg_temp.as_user(:DEPT, $q$INSERT INTO public.stock_movements (item_code, movement_type, qty, before_stock, after_stock) VALUES ('IT-1','purchase_in',99,0,99)$q$) LIKE '42501%');
SELECT pg_temp.as_service($q$INSERT INTO public.audit_log (user_id, user_name, type, module, action) VALUES (NULL, 'System', 'svc_test', 'Test', 'svc')$q$) AS r \gset
SELECT pg_temp.chk('service-role audit rows are left as given (Edge Functions)',
  :'r' = '00000' AND (SELECT user_name = 'System' FROM public.audit_log WHERE type = 'svc_test'));

-- ── 7. v_dept_roster still works for workers (security_invoker + function) ───
CREATE TEMP TABLE t_roster (n int); GRANT ALL ON t_roster TO PUBLIC;
DELETE FROM t_roster;
SELECT pg_temp.as_user(:DEPT, 'INSERT INTO t_roster SELECT count(*) FROM public.v_dept_roster') AS r \gset
SELECT pg_temp.chk('dept user sees every ACTIVE colleague in v_dept_roster (worker picker)', :'r' = '00000' AND (SELECT n FROM t_roster) = (SELECT count(*) FROM public.users WHERE status = 'active'));
DELETE FROM t_roster;
SELECT pg_temp.as_user(:DEPT, 'INSERT INTO t_roster SELECT count(*) FROM public.users') AS r \gset
SELECT pg_temp.chk('dept user still sees only their own row in public.users (RLS unchanged)', :'r' = '00000' AND (SELECT n FROM t_roster) = 1);
DELETE FROM t_roster;
SELECT pg_temp.as_user(:OFF, 'INSERT INTO t_roster SELECT count(*) FROM public.v_dept_roster') AS r \gset
SELECT pg_temp.chk('disabled user sees nobody in v_dept_roster', :'r' = '00000' AND (SELECT n FROM t_roster) = 0);
SELECT pg_temp.chk('anon cannot read v_dept_roster',
  pg_temp.as_user('', 'SELECT count(*) FROM public.v_dept_roster') LIKE '42501%');

-- ── 8. RLS initplan rewrite: same answers ───────────────────────────────────
DELETE FROM t_roster;
SELECT pg_temp.as_user(:SA, 'INSERT INTO t_roster SELECT count(*) FROM public.users') AS r \gset
SELECT pg_temp.chk('super admin still sees every user (users_select)', :'r' = '00000' AND (SELECT n FROM t_roster) = (SELECT count(*) FROM public.users));
SELECT pg_temp.as_user(:DEPT, format($q$UPDATE public.users SET mobile = '999' WHERE id = %L$q$, :DEPT)) AS r \gset
SELECT pg_temp.chk('user can still update own profile row (users_update)',
  :'r' = '00000' AND (SELECT mobile FROM public.users WHERE id = :DEPT) = '999');
SELECT pg_temp.as_user(:DEPT, format($q$UPDATE public.users SET mobile = '111' WHERE id = %L$q$, :STORE)) AS r \gset
SELECT pg_temp.chk('dept user still cannot update someone else (users_update)',
  :'r' = '00000' AND (SELECT mobile IS DISTINCT FROM '111' FROM public.users WHERE id = :STORE));
DELETE FROM t_roster;
SELECT pg_temp.as_user(:DEPT, 'INSERT INTO t_roster SELECT count(*) FROM public.audit_log WHERE user_id IS DISTINCT FROM auth.uid()') AS r \gset
SELECT pg_temp.chk('dept user sees only own audit rows (audit_select)', :'r' = '00000' AND (SELECT n FROM t_roster) = 0);

SELECT CASE WHEN count(*) FILTER (WHERE NOT ok) = 0 THEN 'PASSED ' ELSE 'FAILED ' END || count(*) FILTER (WHERE ok) || '/' || count(*) FROM t_results;
