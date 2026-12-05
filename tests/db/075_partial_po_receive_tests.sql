-- Tests for migration 075 (partial PO receive). Run against erp_test built with 001..075:
--   bash tests/db/build_local_db.sh 075
--   su postgres -c "psql -q -d erp_test -f tests/db/075_partial_po_receive_tests.sql" 2>&1 | grep -E 'FAIL|PASSED|FAILED'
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


-- ── 075: inward rows carry the RECEIVED qty ─────────────────────────────────
SELECT pg_temp.as_service($q$UPDATE public.items SET stock = 0 WHERE code IN ('IT-1','IT-2')$q$) AS r \gset
INSERT INTO public.purchase_orders (id, vendor, status, line_items) VALUES
  ('PO-75', 'Acme', 'ordered', '[{"code":"IT-1","name":"Bolt","qty":100,"unit":"pcs"},{"code":"IT-2","name":"Nut","qty":10,"unit":"pcs"},{"code":"IT-2","name":"Nut","qty":5,"unit":"pcs"}]'),
  ('PO-76', 'Acme', 'ordered', '[{"code":"IT-1","name":"Bolt","qty":7,"unit":"pcs"}]');
SELECT pg_temp.chk('short receive accepted: IT-1 80 of 100, IT-2 12 of 15 (two lines)',
  pg_temp.as_user(:PM, $q$SELECT public.receive_po('PO-75', '[{"code":"IT-1","qty":80},{"code":"IT-2","qty":12}]', DATE '2026-12-05')$q$) = '00000');
SELECT pg_temp.chk('inward IT-1 row = 80 with short note',
  (SELECT sum(qty) = 80 AND bool_and(notes LIKE '%short: 80 of 100%') FROM public.inward_log WHERE from_po='PO-75' AND item_code='IT-1'));
SELECT pg_temp.chk('inward IT-2 rows total 12 (10 + 2, shared across its two lines)',
  (SELECT sum(qty) = 12 AND count(*) = 2 FROM public.inward_log WHERE from_po='PO-75' AND item_code='IT-2'));
SELECT pg_temp.chk('stock_movements purchase_in for PO-75 = 80 + 12',
  (SELECT sum(qty) FROM public.stock_movements WHERE reference_id='PO-75' AND movement_type='purchase_in') = 92);
SELECT pg_temp.chk('zero received accepted',
  pg_temp.as_user(:PM, $q$SELECT public.receive_po('PO-76', '[{"code":"IT-1","qty":0}]')$q$) = '00000');
SELECT pg_temp.chk('zero received writes no inward row',
  (SELECT count(*) FROM public.inward_log WHERE from_po='PO-76') = 0);
INSERT INTO public.purchase_orders (id, vendor, status, line_items) VALUES
  ('PO-77', 'Acme', 'ordered', '[{"code":"IT-2","name":"Nut","qty":6,"unit":"pcs"}]');
SELECT pg_temp.chk('no lines passed = full receive accepted',
  pg_temp.as_user(:PM, $q$SELECT public.receive_po('PO-77')$q$) = '00000');
SELECT pg_temp.chk('no lines passed = inward 6 with plain note (old behaviour kept)',
  (SELECT sum(qty) = 6 AND bool_and(notes = 'Auto-received via PO-77') FROM public.inward_log WHERE from_po='PO-77'));
INSERT INTO public.purchase_orders (id, vendor, status, line_items) VALUES
  ('PO-78', 'Acme', 'ordered', '[{"code":"IT-1","name":"Bolt","qty":3,"unit":"pcs"}]');
SELECT pg_temp.chk('over-receipt still refused (4 > 3), no inward row',
  pg_temp.as_user(:PM, $q$SELECT public.receive_po('PO-78', '[{"code":"IT-1","qty":4}]')$q$) LIKE '22023%'
  AND (SELECT count(*) FROM public.inward_log WHERE from_po='PO-78') = 0);

SELECT CASE WHEN count(*) FILTER (WHERE NOT ok) = 0 THEN 'PASSED ' ELSE 'FAILED ' END || count(*) FILTER (WHERE ok) || '/' || count(*) FROM t_results;
