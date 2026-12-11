-- Tests for migration 092 (PO partly received). Run against erp_test built with 001..092:
--   bash tests/db/build_local_db.sh 092
--   su postgres -c "psql -q -d erp_test -f tests/db/092_po_partial_receive_tests.sql" 2>&1 | grep -E 'FAIL|PASSED|FAILED'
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

CREATE TEMP TABLE t_ret (po text, r jsonb);
GRANT ALL ON t_ret TO PUBLIC;
SELECT pg_temp.as_service($q$UPDATE public.items SET stock = 0 WHERE code IN ('IT-1','IT-2')$q$) AS r \gset
INSERT INTO public.purchase_orders (id, vendor, status, line_items) VALUES
  ('PO-1', 'Acme', 'ordered', '[{"code":"IT-1","name":"Bolt","qty":10,"unit":"pcs"},{"code":"IT-2","name":"Nut","qty":5,"unit":"pcs"}]'),
  ('PO-2', 'Acme', 'ordered', '[{"code":"IT-1","name":"Bolt","qty":10,"unit":"pcs"}]'),
  ('PO-3', 'Acme', 'ordered', '[{"code":"IT-1","name":"Bolt","qty":10,"unit":"pcs"}]'),
  ('PO-4', 'Acme', 'ordered', '[{"code":"IT-2","name":"Nut","qty":10,"unit":"pcs"},{"code":"IT-2","name":"Nut","qty":5,"unit":"pcs"}]');

-- 1. Short receive 6 of 10 (+ 5 of 5 nuts) → partial, PO open, receivedQty saved.
SELECT pg_temp.chk('short receive 6/10 + 5/5 accepted',
  pg_temp.as_user(:PM, $q$INSERT INTO t_ret SELECT 'PO-1a', public.receive_po('PO-1', '[{"code":"IT-1","qty":6,"received":6},{"code":"IT-2","qty":5,"received":5}]')$q$) = '00000');
SELECT pg_temp.chk('status = partial, received_date set',
  (SELECT status = 'partial' AND received_date IS NOT NULL FROM public.purchase_orders WHERE id='PO-1'));
SELECT pg_temp.chk('line_items receivedQty 6 and 5',
  (SELECT (line_items -> 0 ->> 'receivedQty')::numeric = 6 AND (line_items -> 1 ->> 'receivedQty')::numeric = 5 FROM public.purchase_orders WHERE id='PO-1'));
SELECT pg_temp.chk('return po_status = partial + line_items',
  (SELECT r ->> 'po_status' = 'partial' AND jsonb_array_length(r -> 'line_items') = 2 FROM t_ret WHERE po='PO-1a'));
SELECT pg_temp.chk('stock IT-1 = 6, IT-2 = 5', pg_temp.stock('IT-1') = 6 AND pg_temp.stock('IT-2') = 5);
SELECT pg_temp.chk('inward rows 6 (short note 6 of 10) + 5',
  (SELECT sum(qty) = 11 AND count(*) = 2 AND bool_or(notes LIKE '%short: 6 of 10%') FROM public.inward_log WHERE from_po='PO-1'));

-- 2. More than still to come is refused (5 > 4), nothing written.
SELECT pg_temp.chk('receive 5 when 4 still to come refused',
  pg_temp.as_user(:PM, $q$SELECT public.receive_po('PO-1', '[{"code":"IT-1","qty":5,"received":5}]')$q$) LIKE '22023%'
  AND pg_temp.stock('IT-1') = 6 AND (SELECT count(*) FROM public.inward_log WHERE from_po='PO-1') = 2);
-- 3. Stale screen (before = 0, DB has 6) refused.
SELECT pg_temp.chk('stale before refused (stale_receipt), nothing written',
  pg_temp.as_user(:PM, $q$SELECT public.receive_po('PO-1', '[{"code":"IT-1","qty":4,"received":4,"before":0}]')$q$) LIKE 'P0001%another device%'
  AND pg_temp.stock('IT-1') = 6);
-- 4. Receive rest (4) with the right "before" → received, all complete.
SELECT pg_temp.chk('receive rest 4 (before 6) accepted',
  pg_temp.as_user(:PM, $q$INSERT INTO t_ret SELECT 'PO-1b', public.receive_po('PO-1', '[{"code":"IT-1","qty":4,"received":4,"before":6},{"code":"IT-2","qty":0,"received":0,"before":5}]')$q$) = '00000');
SELECT pg_temp.chk('status = received, receivedQty 10 and 5',
  (SELECT status = 'received' AND (line_items -> 0 ->> 'receivedQty')::numeric = 10 AND (line_items -> 1 ->> 'receivedQty')::numeric = 5 FROM public.purchase_orders WHERE id='PO-1'));
SELECT pg_temp.chk('stock IT-1 = 10 exactly (6 + 4), IT-2 still 5', pg_temp.stock('IT-1') = 10 AND pg_temp.stock('IT-2') = 5);
SELECT pg_temp.chk('stock_movements for PO-1 = 6 + 5 + 4 = 15',
  (SELECT sum(qty) FROM public.stock_movements WHERE reference_id='PO-1' AND movement_type='purchase_in') = 15);
SELECT pg_temp.chk('inward rows add up to 15 (6 + 5 + 4), last row plain note',
  (SELECT sum(qty) = 15 AND count(*) = 3 FROM public.inward_log WHERE from_po='PO-1')
  AND (SELECT notes FROM public.inward_log WHERE from_po='PO-1' AND qty = 4) = 'Auto-received via PO-1');
SELECT pg_temp.chk('return po_status = received', (SELECT r ->> 'po_status' = 'received' FROM t_ret WHERE po='PO-1b'));
SELECT pg_temp.chk('third receive refused: already received, stock unchanged',
  pg_temp.as_user(:PM, $q$SELECT public.receive_po('PO-1', '[{"code":"IT-1","qty":1,"received":1}]')$q$) LIKE 'P0001%already received%'
  AND pg_temp.stock('IT-1') = 10);

-- 5. Full receive in one go (old client, no p_lines) → received as before.
SELECT pg_temp.chk('full receive (p_lines NULL) accepted',
  pg_temp.as_user(:PM, $q$SELECT public.receive_po('PO-2')$q$) = '00000');
SELECT pg_temp.chk('full receive → received, stock +10',
  (SELECT status FROM public.purchase_orders WHERE id='PO-2') = 'received' AND pg_temp.stock('IT-1') = 20);

-- 6. Two lines of one code: 12 of 15, then rest 3.
SELECT pg_temp.chk('two-line code 12/15 accepted',
  pg_temp.as_user(:PM, $q$SELECT public.receive_po('PO-4', '[{"code":"IT-2","qty":12,"received":12}]')$q$) = '00000');
SELECT pg_temp.chk('two-line code → partial', (SELECT status FROM public.purchase_orders WHERE id='PO-4') = 'partial');
SELECT pg_temp.chk('two-line code: receivedQty 10 + 2',
  (SELECT (line_items -> 0 ->> 'receivedQty')::numeric = 10 AND (line_items -> 1 ->> 'receivedQty')::numeric = 2 FROM public.purchase_orders WHERE id='PO-4'));
SELECT pg_temp.chk('two-line code: rest 3 accepted',
  pg_temp.as_user(:PM, $q$SELECT public.receive_po('PO-4', '[{"code":"IT-2","qty":3,"received":3,"before":12}]')$q$) = '00000');
SELECT pg_temp.chk('two-line code: received; inward 10 + 2 + 3; stock IT-2 = 5 + 15',
   (SELECT status FROM public.purchase_orders WHERE id='PO-4') = 'received'
  AND (SELECT sum(qty) = 15 AND count(*) = 3 FROM public.inward_log WHERE from_po='PO-4')
  AND pg_temp.stock('IT-2') = 20);

-- 7. Guards: browser users cannot set or leave 'partial', nor change receivedQty.
SELECT pg_temp.chk('short receive PO-3 3/10 accepted',
  pg_temp.as_user(:PM, $q$SELECT public.receive_po('PO-3', '[{"code":"IT-1","qty":3,"received":3}]')$q$) = '00000');
SELECT pg_temp.chk('Admin cannot move partial → ordered',
  pg_temp.as_user(:ADM, $q$UPDATE public.purchase_orders SET status='ordered' WHERE id='PO-3'$q$) LIKE '42501%'
  AND (SELECT status FROM public.purchase_orders WHERE id='PO-3') = 'partial');
SELECT pg_temp.chk('Admin cannot lower receivedQty',
  pg_temp.as_user(:ADM, $q$UPDATE public.purchase_orders SET line_items = jsonb_set(line_items, '{0,receivedQty}', '0') WHERE id='PO-3'$q$) LIKE '42501%'
  AND (SELECT (line_items -> 0 ->> 'receivedQty')::numeric FROM public.purchase_orders WHERE id='PO-3') = 3);
SELECT pg_temp.chk('Admin can still edit other line fields (receivedQty unchanged)',
  pg_temp.as_user(:ADM, $q$UPDATE public.purchase_orders SET line_items = jsonb_set(line_items, '{0,unit}', '"Nos"') WHERE id='PO-3'$q$) = '00000');
SELECT pg_temp.chk('Admin cannot insert a partial PO',
  pg_temp.as_user(:ADM, $q$INSERT INTO public.purchase_orders (id, vendor, status) VALUES ('PO-X', 'Acme', 'partial')$q$) LIKE '42501%');
SELECT pg_temp.chk('Admin cannot set ordered → partial',
  pg_temp.as_user(:ADM, $q$UPDATE public.purchase_orders SET status='partial' WHERE id='PO-2'$q$) LIKE '42501%');
SELECT pg_temp.chk('Super Admin Reverse Receive: partial → ordered and receivedQty cleared',
  pg_temp.as_user(:SA, $q$UPDATE public.purchase_orders SET status='ordered', line_items='[{"code":"IT-1","name":"Bolt","qty":10,"unit":"pcs"}]' WHERE id='PO-3'$q$) = '00000');
SELECT pg_temp.chk('reverse saved: PO-3 ordered', (SELECT status FROM public.purchase_orders WHERE id='PO-3') = 'ordered');
SELECT pg_temp.chk('reversed PO can be received again in full (receivedQty restarts at 0)',
  pg_temp.as_user(:PM, $q$SELECT public.receive_po('PO-3', '[{"code":"IT-1","qty":10,"received":10}]')$q$) = '00000');
SELECT pg_temp.chk('re-received PO-3 is received', (SELECT status FROM public.purchase_orders WHERE id='PO-3') = 'received');
SELECT pg_temp.chk('CHECK refuses an unknown status',
  pg_temp.as_service($q$UPDATE public.purchase_orders SET status='bogus' WHERE id='PO-2'$q$) LIKE '23514%');

-- 8. Refusals and grants unchanged.
SELECT pg_temp.chk('Production refused', pg_temp.as_user(:PRD, $q$SELECT public.receive_po('PO-2')$q$) LIKE '42501%');
SELECT pg_temp.chk('anon refused', pg_temp.as_user('', $q$SELECT public.receive_po('PO-2')$q$) LIKE '42501%');
SELECT pg_temp.chk('anon has no EXECUTE', NOT has_function_privilege('anon', 'public.receive_po(text, jsonb, date, jsonb)', 'EXECUTE'));
SELECT pg_temp.chk('authenticated has EXECUTE', has_function_privilege('authenticated', 'public.receive_po(text, jsonb, date, jsonb)', 'EXECUTE'));
SELECT pg_temp.chk('still SECURITY DEFINER with search_path=public',
  (SELECT prosecdef AND proconfig @> ARRAY['search_path=public'] FROM pg_proc WHERE oid = 'public.receive_po(text, jsonb, date, jsonb)'::regprocedure));
SELECT pg_temp.chk('only one receive_po overload', (SELECT count(*) FROM pg_proc WHERE proname = 'receive_po') = 1);

SELECT CASE WHEN bool_and(ok) THEN 'ALL ' || count(*) || ' PASSED' ELSE 'FAILED ' || count(*) FILTER (WHERE NOT ok) || ' of ' || count(*) END FROM t_results;
