-- Tests for migration 080 (DB hardening). Run against erp_test built with 001..080:
--   bash tests/db/build_local_db.sh 080
--   su postgres -c "psql -q -d erp_test -f tests/db/080_db_hardening_tests.sql" 2>&1 | grep -E 'FAIL|PASSED|FAILED'
-- Users: super admin, Admin, Store Manager, Purchase Manager, Production, dept user, disabled Admin, anon, service role.
-- a department user (dept_staff, Mechanical), a disabled Admin, anon and the service role.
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

-- ── A. purchase_orders status guard ──
-- (each action runs in its own statement, then the state is read in the next one)
INSERT INTO public.purchase_orders (id, vendor, status, line_items) VALUES
  ('PO-80', 'Acme', 'ordered', '[{"code":"IT-1","name":"Bolt","qty":5,"unit":"pcs"}]'),
  ('PO-81', 'Acme', 'approved', '[]');
SELECT pg_temp.as_user(:ADM, $q$UPDATE public.purchase_orders SET status='received' WHERE id='PO-80'$q$) AS r \gset
SELECT pg_temp.chk('A1 Admin cannot set ordered -> received directly', :'r' LIKE '42501%');
SELECT pg_temp.as_user(:SA, $q$UPDATE public.purchase_orders SET status='received' WHERE id='PO-80'$q$) AS r \gset
SELECT pg_temp.chk('A2 Super Admin cannot set received directly either', :'r' LIKE '42501%');
SELECT pg_temp.as_user(:PM, $q$INSERT INTO public.purchase_orders (id, vendor, status, line_items) VALUES ('PO-82','Acme','received','[]')$q$) AS r \gset
SELECT pg_temp.chk('A3 browser INSERT of a received PO refused', :'r' LIKE '42501%');
SELECT pg_temp.as_user(:PM, $q$INSERT INTO public.purchase_orders (id, vendor, status, line_items) VALUES ('PO-83','Acme','pending','[]')$q$) AS r \gset
SELECT pg_temp.chk('A4 PM can still create a pending PO', :'r' = '00000');
SELECT pg_temp.as_user(:PM, $q$UPDATE public.purchase_orders SET status='ordered' WHERE id='PO-81'$q$) AS r \gset
SELECT pg_temp.chk('A5 approved -> ordered still works (Confirm Order)', :'r' = '00000' AND (SELECT status FROM public.purchase_orders WHERE id='PO-81') = 'ordered');
SELECT pg_temp.as_user(:PM, $q$SELECT public.receive_po('PO-80', '[{"code":"IT-1","qty":5}]'::jsonb, current_date, NULL)$q$) AS r \gset
SELECT pg_temp.chk('A6 receive_po (RPC) still receives and adds stock', :'r' = '00000'
  AND (SELECT status FROM public.purchase_orders WHERE id='PO-80') = 'received' AND pg_temp.stock('IT-1') = 15);
SELECT pg_temp.as_user(:PM, $q$SELECT public.receive_po('PO-80', '[{"code":"IT-1","qty":5}]'::jsonb, current_date, NULL)$q$) AS r \gset
SELECT pg_temp.chk('A7 second receive_po refused, stock unchanged', :'r' <> '00000' AND pg_temp.stock('IT-1') = 15);
SELECT pg_temp.as_user(:ADM, $q$UPDATE public.purchase_orders SET status='ordered' WHERE id='PO-80'$q$) AS r \gset
SELECT pg_temp.chk('A8 Admin cannot move received PO back to ordered', :'r' LIKE '42501%' AND (SELECT status FROM public.purchase_orders WHERE id='PO-80') = 'received');
SELECT pg_temp.as_user(:PM, $q$UPDATE public.purchase_orders SET status='pending' WHERE id='PO-80'$q$) AS r \gset
SELECT pg_temp.chk('A9 PM cannot move received PO back to pending', :'r' LIKE '42501%' AND (SELECT status FROM public.purchase_orders WHERE id='PO-80') = 'received');
SELECT pg_temp.as_user(:PM, $q$UPDATE public.purchase_orders SET line_items='[{"code":"IT-1","qty":5,"receivedQty":5}]' WHERE id='PO-80'$q$) AS r \gset
SELECT pg_temp.chk('A10 received PO: line_items still editable (receive saves receivedQty)', :'r' = '00000');
SELECT pg_temp.as_user(:SA, $q$UPDATE public.purchase_orders SET status='ordered', received_date=NULL WHERE id='PO-80'$q$) AS r \gset
SELECT pg_temp.chk('A11 Super Admin can reverse (received -> ordered)', :'r' = '00000' AND (SELECT status FROM public.purchase_orders WHERE id='PO-80') = 'ordered');
SELECT pg_temp.as_service($q$UPDATE public.purchase_orders SET status='received' WHERE id='PO-81'$q$) AS r \gset
SELECT pg_temp.chk('A12 service role may set received', :'r' = '00000' AND (SELECT status FROM public.purchase_orders WHERE id='PO-81') = 'received');

-- ── B. fulfil_pending_on_inward duplicate ids ──
INSERT INTO public.pending_log (id, code, name, pending_qty, issue_qty, bom_key) VALUES (8001, 'IT-2', 'Nut', 3, 0, 'K'), (8002, 'IT-2', 'Nut', 5, 1, 'K');
SELECT pg_temp.as_user(:STORE, $q$SELECT public.fulfil_pending_on_inward('IT-2', '[{"id":8001,"qty":3},{"id":8001,"qty":3}]')$q$) AS r \gset
SELECT pg_temp.chk('B1 same pending id twice refused, stock unchanged', :'r' LIKE '22023%'
  AND pg_temp.stock('IT-2') = 20 AND (SELECT pending_qty FROM public.pending_log WHERE id=8001) = 3);
SELECT pg_temp.as_user(:STORE, $q$SELECT public.fulfil_pending_on_inward('IT-2', '[{"id":8001,"qty":1},{"id":"8001","qty":1}]')$q$) AS r \gset
SELECT pg_temp.chk('B2 id as number and as string counted as the same id', :'r' LIKE '22023%');
SELECT pg_temp.as_user(:STORE, $q$SELECT public.fulfil_pending_on_inward('IT-2', '[{"qty":1}]')$q$) AS r \gset
SELECT pg_temp.chk('B3 element without id refused', :'r' LIKE '22023%');
SELECT pg_temp.as_user(:STORE, $q$SELECT public.fulfil_pending_on_inward('IT-2', '[{"id":8001,"qty":3},{"id":8002,"qty":2}]')$q$) AS r \gset
SELECT pg_temp.chk('B4 two different ids still fulfil', :'r' = '00000' AND pg_temp.stock('IT-2') = 15
  AND NOT EXISTS (SELECT 1 FROM public.pending_log WHERE id=8001) AND (SELECT pending_qty FROM public.pending_log WHERE id=8002) = 3);
SELECT pg_temp.as_user('', $q$SELECT public.fulfil_pending_on_inward('IT-2', '[{"id":8002,"qty":1}]')$q$) AS r \gset
SELECT pg_temp.chk('B5 anon refused', :'r' LIKE '42501%');

-- ── C. stock_movements: no direct insert ──
SELECT pg_temp.as_user(:SA, $q$INSERT INTO public.stock_movements (item_code, movement_type, qty, before_stock, after_stock) VALUES ('IT-1','adjustment',1,0,1)$q$) AS r \gset
SELECT pg_temp.chk('C1 authenticated direct INSERT into stock_movements refused', :'r' LIKE '42501%');
SELECT pg_temp.as_user(:STORE, $q$SELECT count(*) FROM public.stock_movements$q$) AS r \gset
SELECT pg_temp.chk('C2 authenticated can still SELECT stock_movements', :'r' = '00000');

-- ── D. quantity CHECKs (qty < 0 refused) ──
SELECT pg_temp.as_service($q$UPDATE public.items SET stock = -1 WHERE code='IT-1'$q$) AS r \gset
SELECT pg_temp.chk('D1 items.stock < 0 refused (even service role)', :'r' LIKE '23514%' AND pg_temp.stock('IT-1') = 15);
SELECT pg_temp.as_service($q$UPDATE public.pending_log SET pending_qty = -1 WHERE id=8002$q$) AS r \gset
SELECT pg_temp.chk('D2 pending_log.pending_qty < 0 refused', :'r' LIKE '23514%');
SELECT pg_temp.as_service($q$UPDATE public.pending_log SET issue_qty = -1 WHERE id=8002$q$) AS r \gset
SELECT pg_temp.chk('D3 pending_log.issue_qty < 0 refused', :'r' LIKE '23514%');
SELECT pg_temp.as_service($q$UPDATE public.items SET reserved_stock = -1 WHERE code='IT-1'$q$) AS r \gset
SELECT pg_temp.chk('D4 items.reserved_stock < 0 refused', :'r' LIKE '23514%');
SELECT pg_temp.as_service($q$INSERT INTO public.inward_log (event_date, item_code, item_name, qty) VALUES (current_date, 'IT-1', 'Bolt', -2)$q$) AS r \gset
SELECT pg_temp.chk('D5 inward_log.qty < 0 refused', :'r' LIKE '23514%');
SELECT pg_temp.as_service($q$UPDATE public.items SET stock = 0 WHERE code='IT-1'$q$) AS r \gset
SELECT pg_temp.chk('D6 stock = 0 still allowed', :'r' = '00000');
SELECT pg_temp.chk('D7 all 7 constraints validated',
  (SELECT count(*) FROM pg_constraint WHERE conname LIKE '%\_nonneg' AND convalidated) = 7);

-- ── E. admin_cleanup_machines: Super Admin only ──
SELECT pg_temp.chk('E1 EXECUTE still revoked from authenticated',
  NOT has_function_privilege('authenticated', 'public.admin_cleanup_machines(bigint[],boolean,bigint[])', 'EXECUTE'));
DO $$ BEGIN
  PERFORM set_config('request.jwt.claim.sub', 'd0000000-0000-0000-0000-000000000002', true);
  BEGIN PERFORM public.admin_cleanup_machines('{}', false, NULL); PERFORM pg_temp.chk('E2 Admin refused', false);
  EXCEPTION WHEN insufficient_privilege THEN PERFORM pg_temp.chk('E2 Admin refused', true); END;
  PERFORM set_config('request.jwt.claim.sub', 'd0000000-0000-0000-0000-000000000001', true);
  BEGIN PERFORM public.admin_cleanup_machines('{}', false, NULL); PERFORM pg_temp.chk('E3 Super Admin preview allowed', true);
  EXCEPTION WHEN OTHERS THEN PERFORM pg_temp.chk('E3 Super Admin preview allowed: ' || SQLERRM, false); END;
  PERFORM set_config('request.jwt.claim.sub', '', true);
END $$;

-- ── F. search_path ──
SELECT pg_temp.chk('F1 every 080 function has a fixed search_path',
  (SELECT bool_and(proconfig::text LIKE '%search_path=public%') FROM pg_proc
    WHERE proname IN ('purchase_orders_status_guard','fulfil_pending_on_inward','admin_cleanup_machines')));

SELECT CASE WHEN bool_and(ok) THEN 'ALL ' || count(*) || ' PASSED' ELSE 'FAILED: ' || string_agg(name, '; ') FILTER (WHERE NOT ok) END FROM t_results;
