-- Tests for migration 079 (inward row = qty that arrived). Run against erp_test built with 001..079:
--   bash tests/db/build_local_db.sh 079
--   su postgres -c "psql -q -d erp_test -f tests/db/079_inward_arrived_qty_tests.sql" 2>&1 | grep -E 'FAIL|PASSED|FAILED'
-- Users: super admin, Admin, Store Manager, Purchase Manager, Production (Mechanical),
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


-- ── 079: inward row = qty that ARRIVED; stock = qty sent (arrived − filled into pending) ──
SELECT pg_temp.as_service($q$UPDATE public.items SET stock = 0 WHERE code IN ('IT-1','IT-2')$q$) AS r \gset
INSERT INTO public.purchase_orders (id, vendor, status, line_items) VALUES
  ('PO-90', 'Acme', 'ordered', '[{"code":"IT-1","name":"Bolt","qty":10,"unit":"pcs"}]'),
  ('PO-91', 'Acme', 'ordered', '[{"code":"IT-2","name":"Nut","qty":10,"unit":"pcs"},{"code":"IT-2","name":"Nut","qty":5,"unit":"pcs"}]'),
  ('PO-92', 'Acme', 'ordered', '[{"code":"IT-1","name":"Bolt","qty":10,"unit":"pcs"}]'),
  ('PO-93', 'Acme', 'ordered', '[{"code":"IT-1","name":"Bolt","qty":10,"unit":"pcs"}]'),
  ('PO-94', 'Acme', 'ordered', '[{"code":"IT-1","name":"Bolt","qty":10,"unit":"pcs"}]'),
  ('PO-95', 'Acme', 'ordered', '[{"code":"IT-1","name":"Bolt","qty":10,"unit":"pcs"}]'),
  ('PO-96', 'Acme', 'ordered', '[{"code":"IT-1","name":"Bolt","qty":10,"unit":"pcs"}]'),
  ('PO-97', 'Acme', 'ordered', '[{"code":"IT-1","name":"Bolt","qty":10,"unit":"pcs"}]');

-- Owner example: 10 arrived, 3 went to pending, 7 to stock.
CREATE TEMP TABLE t_ret (po text, r jsonb);
GRANT ALL ON t_ret TO PUBLIC;
SELECT pg_temp.chk('receive 10 arrived / 7 to stock accepted',
  pg_temp.as_user(:PM, $q$INSERT INTO t_ret SELECT 'PO-90', public.receive_po('PO-90', '[{"code":"IT-1","qty":7,"received":10}]', DATE '2026-12-06')$q$) = '00000');
SELECT pg_temp.chk('inward row = 10 (what arrived), plain note',
  (SELECT sum(qty) = 10 AND count(*) = 1 AND bool_and(notes = 'Auto-received via PO-90') FROM public.inward_log WHERE from_po='PO-90'));
SELECT pg_temp.chk('stock moved by 7 only (stock_movements)',
  (SELECT sum(qty) FROM public.stock_movements WHERE reference_id='PO-90' AND movement_type='purchase_in') = 7);
SELECT pg_temp.chk('items.stock IT-1 = 7', pg_temp.stock('IT-1') = 7);
SELECT pg_temp.chk('return value: inward_qty = arrived, 1 inward id = the row, 1 movement of 7',
  (SELECT r ->> 'inward_qty' = 'arrived' AND jsonb_array_length(r -> 'inward_ids') = 1
          AND (r -> 'inward_ids' ->> 0)::bigint = (SELECT id FROM public.inward_log WHERE from_po='PO-90')
          AND (r -> 'movements' -> 0 ->> 'qty')::numeric = 7
     FROM t_ret WHERE po = 'PO-90'));

-- Two lines, same code, short + pending: 12 arrived of 15, 4 to stock -> rows 10 + 2, stock +4.
SELECT pg_temp.chk('two-line code: 12 arrived / 4 stock accepted',
  pg_temp.as_user(:PM, $q$SELECT public.receive_po('PO-91', '[{"code":"IT-2","qty":4,"received":12}]')$q$) = '00000');
SELECT pg_temp.chk('two-line code: inward rows 10 + 2 = 12, second row short note',
  (SELECT sum(qty) = 12 AND count(*) = 2 AND bool_or(notes LIKE '%short: 2 of 5%') FROM public.inward_log WHERE from_po='PO-91'));
SELECT pg_temp.chk('two-line code: stock IT-2 = 4', pg_temp.stock('IT-2') = 4);

-- All of it went to pending: 10 arrived, 0 to stock -> inward row 10, no stock movement.
SELECT pg_temp.chk('all to pending: qty 0 / received 10 accepted',
  pg_temp.as_user(:PM, $q$SELECT public.receive_po('PO-92', '[{"code":"IT-1","qty":0,"received":10}]')$q$) = '00000');
SELECT pg_temp.chk('all to pending: inward row 10',
  (SELECT sum(qty) FROM public.inward_log WHERE from_po='PO-92') = 10);
SELECT pg_temp.chk('all to pending: no stock movement, stock still 7',
  (SELECT count(*) FROM public.stock_movements WHERE reference_id='PO-92') = 0 AND pg_temp.stock('IT-1') = 7);

-- Old client (no "received"): identical to 075.
SELECT pg_temp.chk('old client (qty only) accepted',
  pg_temp.as_user(:PM, $q$SELECT public.receive_po('PO-93', '[{"code":"IT-1","qty":6}]')$q$) = '00000');
SELECT pg_temp.chk('old client: inward 6 with short note, stock +6 (= 075)',
  (SELECT sum(qty) = 6 AND bool_and(notes LIKE '%short: 6 of 10%') FROM public.inward_log WHERE from_po='PO-93')
  AND pg_temp.stock('IT-1') = 13);

-- Refusals: nothing written.
SELECT pg_temp.chk('received < qty refused (stock cannot exceed arrived)',
  pg_temp.as_user(:PM, $q$SELECT public.receive_po('PO-94', '[{"code":"IT-1","qty":5,"received":4}]')$q$) LIKE '22023%'
  AND (SELECT count(*) FROM public.inward_log WHERE from_po='PO-94') = 0
  AND (SELECT status FROM public.purchase_orders WHERE id='PO-94') = 'ordered');
SELECT pg_temp.chk('arrived > ordered refused (11 > 10), nothing written',
  pg_temp.as_user(:PM, $q$SELECT public.receive_po('PO-95', '[{"code":"IT-1","qty":5,"received":11}]')$q$) LIKE '22023%'
  AND (SELECT count(*) FROM public.inward_log WHERE from_po='PO-95') = 0 AND pg_temp.stock('IT-1') = 13);
SELECT pg_temp.chk('Production (no pipeline.receive) refused',
  pg_temp.as_user(:PRD, $q$SELECT public.receive_po('PO-96', '[{"code":"IT-1","qty":7,"received":10}]')$q$) LIKE '42501%');
SELECT pg_temp.chk('dept user refused',
  pg_temp.as_user(:DEPT, $q$SELECT public.receive_po('PO-96', '[{"code":"IT-1","qty":7,"received":10}]')$q$) LIKE '42501%');
SELECT pg_temp.chk('disabled Admin refused',
  pg_temp.as_user(:OFF, $q$SELECT public.receive_po('PO-96', '[{"code":"IT-1","qty":7,"received":10}]')$q$) LIKE '42501%');
SELECT pg_temp.chk('anon refused',
  pg_temp.as_user('', $q$SELECT public.receive_po('PO-96', '[{"code":"IT-1","qty":7,"received":10}]')$q$) LIKE '42501%');
SELECT pg_temp.chk('service role (no auth.uid) refused',
  pg_temp.as_service($q$SELECT public.receive_po('PO-96', '[{"code":"IT-1","qty":7,"received":10}]')$q$) LIKE '42501%');
SELECT pg_temp.chk('refused callers wrote nothing on PO-96',
  (SELECT count(*) FROM public.inward_log WHERE from_po='PO-96') = 0 AND (SELECT status FROM public.purchase_orders WHERE id='PO-96') = 'ordered');
SELECT pg_temp.chk('super admin allowed',
  pg_temp.as_user(:SA, $q$SELECT public.receive_po('PO-96', '[{"code":"IT-1","qty":7,"received":10}]')$q$) = '00000');
SELECT pg_temp.chk('Admin allowed',
  pg_temp.as_user(:ADM, $q$SELECT public.receive_po('PO-97', '[{"code":"IT-1","qty":7,"received":10}]')$q$) = '00000');
SELECT pg_temp.chk('second receive refused (already received), stock unchanged',
  pg_temp.as_user(:PM, $q$SELECT public.receive_po('PO-97', '[{"code":"IT-1","qty":7,"received":10}]')$q$) LIKE 'P0001%already received%'
  AND pg_temp.stock('IT-1') = 27);

-- Grants unchanged.
SELECT pg_temp.chk('anon has no EXECUTE', NOT has_function_privilege('anon', 'public.receive_po(text, jsonb, date, jsonb)', 'EXECUTE'));
SELECT pg_temp.chk('authenticated has EXECUTE', has_function_privilege('authenticated', 'public.receive_po(text, jsonb, date, jsonb)', 'EXECUTE'));
SELECT pg_temp.chk('still SECURITY DEFINER with search_path=public',
  (SELECT prosecdef AND proconfig @> ARRAY['search_path=public'] FROM pg_proc WHERE oid = 'public.receive_po(text, jsonb, date, jsonb)'::regprocedure));
SELECT pg_temp.chk('only one receive_po overload', (SELECT count(*) FROM pg_proc WHERE proname = 'receive_po') = 1);

SELECT CASE WHEN count(*) FILTER (WHERE NOT ok) = 0 THEN 'PASSED ' ELSE 'FAILED ' END || count(*) FILTER (WHERE ok) || '/' || count(*) FROM t_results;
