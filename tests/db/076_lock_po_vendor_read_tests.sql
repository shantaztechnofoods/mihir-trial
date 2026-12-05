-- Tests for migration 076 (purchase_orders / vendors read lock). Run against erp_test built with 001..076:
--   bash tests/db/build_local_db.sh 076
--   su postgres -c "psql -q -d erp_test -f tests/db/076_lock_po_vendor_read_tests.sql" 2>&1 | grep -E 'FAIL|PASSED|FAILED'
-- Users: super admin, Admin, Purchase Manager, Store Manager, Production Head,
-- Production (Mechanical), dept_staff (Mechanical), a disabled Admin, a
-- dept_staff with a per-user pages override, anon and the service role.
\set ON_ERROR_STOP off
\pset format unaligned
\pset tuples_only on
CREATE TEMP TABLE t_results (name text, ok boolean);
GRANT ALL ON t_results TO PUBLIC;
CREATE OR REPLACE FUNCTION pg_temp.chk(p_name text, p_ok boolean) RETURNS void LANGUAGE plpgsql AS $$
BEGIN INSERT INTO t_results VALUES (p_name, coalesce(p_ok,false));
      RAISE NOTICE '%  %', CASE WHEN coalesce(p_ok,false) THEN 'PASS' ELSE 'FAIL' END, p_name; END $$;
-- Runs p_sql as the user and returns the single integer it selects (or -1 on error).
CREATE OR REPLACE FUNCTION pg_temp.n_as(p_uid text, p_sql text) RETURNS int LANGUAGE plpgsql AS $$
DECLARE v int;
BEGIN
  PERFORM set_config('request.jwt.claim.sub', p_uid, true);
  PERFORM set_config('request.jwt.claim.role', CASE WHEN p_uid = '' THEN 'anon' ELSE 'authenticated' END, true);
  IF p_uid = '' THEN SET LOCAL ROLE anon; ELSE SET LOCAL ROLE authenticated; END IF;
  BEGIN EXECUTE p_sql INTO v; EXCEPTION WHEN OTHERS THEN v := -1; END;
  RESET ROLE; PERFORM set_config('request.jwt.claim.sub', '', true); PERFORM set_config('request.jwt.claim.role', '', true);
  RETURN v;
END $$;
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
CREATE OR REPLACE FUNCTION pg_temp.n_service(p_sql text) RETURNS int LANGUAGE plpgsql AS $$
DECLARE v int;
BEGIN
  PERFORM set_config('request.jwt.claim.sub', '', true); PERFORM set_config('request.jwt.claim.role', 'service_role', true);
  SET LOCAL ROLE service_role;
  BEGIN EXECUTE p_sql INTO v; EXCEPTION WHEN OTHERS THEN v := -1; END;
  RESET ROLE; PERFORM set_config('request.jwt.claim.role', '', true);
  RETURN v;
END $$;

\set SA    '''e0000000-0000-0000-0000-000000000001'''
\set ADM   '''e0000000-0000-0000-0000-000000000002'''
\set PM    '''e0000000-0000-0000-0000-000000000003'''
\set STORE '''e0000000-0000-0000-0000-000000000004'''
\set HEAD  '''e0000000-0000-0000-0000-000000000005'''
\set PRD   '''e0000000-0000-0000-0000-000000000006'''
\set DEPT  '''e0000000-0000-0000-0000-000000000007'''
\set OFF   '''e0000000-0000-0000-0000-000000000008'''
\set OVR   '''e0000000-0000-0000-0000-000000000009'''
INSERT INTO auth.users (id, email) VALUES (:SA,'sa@t'),(:ADM,'adm@t'),(:PM,'pm@t'),(:STORE,'st@t'),(:HEAD,'head@t'),(:PRD,'prd@t'),(:DEPT,'dept@t'),(:OFF,'off@t'),(:OVR,'ovr@t');
UPDATE public.users SET role_key='super_admin',      status='active',   departments='{}'           WHERE id=:SA;
UPDATE public.users SET role_key='Admin',            status='active',   departments='{}'           WHERE id=:ADM;
UPDATE public.users SET role_key='Purchase Manager', status='active',   departments='{}'           WHERE id=:PM;
UPDATE public.users SET role_key='Store Manager',    status='active',   departments='{}'           WHERE id=:STORE;
UPDATE public.users SET role_key='Production Head',  status='active',   departments='{}'           WHERE id=:HEAD;
UPDATE public.users SET role_key='Production',       status='active',   departments='{Mechanical}' WHERE id=:PRD;
UPDATE public.users SET role_key='dept_staff',       status='active',   departments='{Mechanical}' WHERE id=:DEPT;
UPDATE public.users SET role_key='Admin',            status='disabled', departments='{}'           WHERE id=:OFF;
UPDATE public.users SET role_key='dept_staff',       status='active',   departments='{Mechanical}',
       overrides='{"pages":{"pending":true}}'::jsonb                                                WHERE id=:OVR;

-- Role pages as in the Trial DB on 2026-12-05 (read-only check of public.roles).
SELECT pg_temp.chk('seed: Production pages = machines only', (SELECT pages = '["machines"]'::jsonb FROM public.roles WHERE key='Production'));
SELECT pg_temp.chk('seed: dept_staff pages = machines only', (SELECT pages = '["machines"]'::jsonb FROM public.roles WHERE key='dept_staff'));

INSERT INTO public.items (code, name, category, unit, stock, min_stock) VALUES ('IT-1','Bolt','Hardware','pcs',10,2);
INSERT INTO public.vendors (name) VALUES ('Acme'),('Bolt Co'),('Cast Ltd');
INSERT INTO public.purchase_orders (id, vendor, status, amount, line_items) VALUES
  ('PO-1','Acme','pending',  1000,'[{"code":"IT-1","qty":1,"rate":1000}]'),
  ('PO-2','Acme','ordered',  2000,'[{"code":"IT-1","qty":2,"rate":1000}]'),
  ('PO-3','Bolt Co','received',300,'[{"code":"IT-1","qty":3,"rate":100}]'),
  ('PO-4','Cast Ltd','pending',400,'[{"code":"IT-1","qty":4,"rate":100}]');

-- ── policy shape ────────────────────────────────────────────────────────────
SELECT pg_temp.chk('pos_select no longer plain is_active_user()',
  (SELECT qual <> 'is_active_user()' AND qual ~ 'can_view_page' FROM pg_policies WHERE tablename='purchase_orders' AND policyname='pos_select'));
SELECT pg_temp.chk('vendors_select no longer plain is_active_user()',
  (SELECT qual <> 'is_active_user()' AND qual ~ 'can_view_page' FROM pg_policies WHERE tablename='vendors' AND policyname='vendors_select'));
SELECT pg_temp.chk('write policies untouched (insert/update/delete on both tables still 006 text)',
  (SELECT count(*) = 6 FROM pg_policies WHERE schemaname='public' AND (
     (tablename='purchase_orders' AND policyname='pos_insert' AND with_check = 'has_permission(''pipeline''::text, ''create''::text)')
  OR (tablename='purchase_orders' AND policyname='pos_update' AND qual ~ '^\(has_permission\(''pipeline''::text, ''approve''::text\) OR')
  OR (tablename='purchase_orders' AND policyname='pos_delete' AND qual = '(is_super_admin() OR has_permission(''pipeline''::text, ''delete''::text))')
  OR (tablename='vendors' AND policyname='vendors_insert' AND with_check = 'has_permission(''vendors''::text, ''add''::text)')
  OR (tablename='vendors' AND policyname='vendors_update' AND qual = 'has_permission(''vendors''::text, ''edit''::text)')
  OR (tablename='vendors' AND policyname='vendors_delete' AND qual = 'has_permission(''vendors''::text, ''delete''::text)'))));

-- ── who loses read access ───────────────────────────────────────────────────
SELECT pg_temp.chk('dept_staff (Mechanical) sees 0 POs',      pg_temp.n_as(:DEPT, 'SELECT count(*) FROM public.purchase_orders') = 0);
SELECT pg_temp.chk('dept_staff (Mechanical) sees 0 vendors',  pg_temp.n_as(:DEPT, 'SELECT count(*) FROM public.vendors') = 0);
SELECT pg_temp.chk('Production sees 0 POs',                   pg_temp.n_as(:PRD,  'SELECT count(*) FROM public.purchase_orders') = 0);
SELECT pg_temp.chk('Production sees 0 vendors',               pg_temp.n_as(:PRD,  'SELECT count(*) FROM public.vendors') = 0);
SELECT pg_temp.chk('dept_staff: rate lookup by id returns nothing (no error)',
  pg_temp.n_as(:DEPT, $q$SELECT count(*) FROM public.purchase_orders WHERE id='PO-1'$q$) = 0);
SELECT pg_temp.chk('disabled Admin sees 0 POs',               pg_temp.n_as(:OFF,  'SELECT count(*) FROM public.purchase_orders') = 0);
SELECT pg_temp.chk('disabled Admin sees 0 vendors',           pg_temp.n_as(:OFF,  'SELECT count(*) FROM public.vendors') = 0);
SELECT pg_temp.chk('anon sees 0 POs (or is refused)',         pg_temp.n_as('',    'SELECT count(*) FROM public.purchase_orders') IN (0,-1));
SELECT pg_temp.chk('anon sees 0 vendors (or is refused)',     pg_temp.n_as('',    'SELECT count(*) FROM public.vendors') IN (0,-1));

-- ── who keeps read access ───────────────────────────────────────────────────
SELECT pg_temp.chk('super_admin sees all 4 POs',              pg_temp.n_as(:SA,   'SELECT count(*) FROM public.purchase_orders') = 4);
SELECT pg_temp.chk('super_admin sees all 3 vendors',          pg_temp.n_as(:SA,   'SELECT count(*) FROM public.vendors') = 3);
SELECT pg_temp.chk('Admin sees all 4 POs',                    pg_temp.n_as(:ADM,  'SELECT count(*) FROM public.purchase_orders') = 4);
SELECT pg_temp.chk('Admin sees all 3 vendors',                pg_temp.n_as(:ADM,  'SELECT count(*) FROM public.vendors') = 3);
SELECT pg_temp.chk('Purchase Manager sees all 4 POs',         pg_temp.n_as(:PM,   'SELECT count(*) FROM public.purchase_orders') = 4);
SELECT pg_temp.chk('Purchase Manager sees all 3 vendors',     pg_temp.n_as(:PM,   'SELECT count(*) FROM public.vendors') = 3);
SELECT pg_temp.chk('Store Manager sees all 4 POs (pending chip, BOM cost, item master)',
                                                              pg_temp.n_as(:STORE,'SELECT count(*) FROM public.purchase_orders') = 4);
SELECT pg_temp.chk('Store Manager sees all 3 vendors (inward vendor picker)',
                                                              pg_temp.n_as(:STORE,'SELECT count(*) FROM public.vendors') = 3);
SELECT pg_temp.chk('Production Head sees POs (dashboard + history pages)',
                                                              pg_temp.n_as(:HEAD, 'SELECT count(*) FROM public.purchase_orders') = 4);
SELECT pg_temp.chk('service role sees all POs',               pg_temp.n_service('SELECT count(*) FROM public.purchase_orders') = 4);
SELECT pg_temp.chk('service role sees all vendors',           pg_temp.n_service('SELECT count(*) FROM public.vendors') = 3);
SELECT pg_temp.chk('dept_staff with per-user pages override {pending:true} sees POs (overrides honoured)',
                                                              pg_temp.n_as(:OVR,  'SELECT count(*) FROM public.purchase_orders') = 4);
SELECT pg_temp.chk('... but not vendors (pending page does not need vendors)',
                                                              pg_temp.n_as(:OVR,  'SELECT count(*) FROM public.vendors') = 0);

-- ── writes unchanged ────────────────────────────────────────────────────────
SELECT pg_temp.chk('Purchase Manager can still create a PO (insert … returning)',
  pg_temp.n_as(:PM, $q$WITH x AS (INSERT INTO public.purchase_orders (id, vendor, status) VALUES ('PO-9','Acme','pending') RETURNING 1) SELECT count(*) FROM x$q$) = 1);
SELECT pg_temp.chk('Purchase Manager can still approve a PO (update … returning)',
  pg_temp.n_as(:PM, $q$WITH x AS (UPDATE public.purchase_orders SET status='approved' WHERE id='PO-1' RETURNING 1) SELECT count(*) FROM x$q$) = 1);
SELECT pg_temp.chk('Admin can still add + edit a vendor',
  pg_temp.n_as(:ADM, $q$WITH x AS (INSERT INTO public.vendors (name) VALUES ('New Vendor') RETURNING 1) SELECT count(*) FROM x$q$) = 1
  AND pg_temp.n_as(:ADM, $q$WITH x AS (UPDATE public.vendors SET name='New Vendor 2' WHERE name='New Vendor' RETURNING 1) SELECT count(*) FROM x$q$) = 1);
SELECT pg_temp.chk('super_admin can still delete a PO',
  pg_temp.n_as(:SA, $q$WITH x AS (DELETE FROM public.purchase_orders WHERE id='PO-9' RETURNING 1) SELECT count(*) FROM x$q$) = 1);
SELECT pg_temp.chk('dept_staff still cannot insert a PO',
  pg_temp.as_user(:DEPT, $q$INSERT INTO public.purchase_orders (id, vendor, status) VALUES ('PO-X','Acme','pending')$q$) LIKE '42501%');
SELECT pg_temp.chk('dept_staff still cannot insert a vendor',
  pg_temp.as_user(:DEPT, $q$INSERT INTO public.vendors (name) VALUES ('Evil')$q$) LIKE '42501%');
SELECT pg_temp.chk('Store Manager update of a PO still changes 0 rows (no pipeline permission)',
  pg_temp.n_as(:STORE, $q$WITH x AS (UPDATE public.purchase_orders SET status='rejected' WHERE id='PO-4' RETURNING 1) SELECT count(*) FROM x$q$) = 0
  AND (SELECT status FROM public.purchase_orders WHERE id='PO-4') = 'pending');
SELECT pg_temp.chk('receive_po (SECURITY DEFINER) still works for Purchase Manager',
  pg_temp.as_user(:PM, $q$SELECT public.receive_po('PO-2')$q$) !~ '^42501');

-- ── rollback restores old behaviour ─────────────────────────────────────────
\i supabase/migrations/076_lock_po_vendor_read_rollback.sql
SELECT pg_temp.chk('after rollback: dept_staff sees POs again (old 006 rule)',
  pg_temp.n_as(:DEPT, 'SELECT count(*) FROM public.purchase_orders') > 0);
\i supabase/migrations/076_lock_po_vendor_read.sql
SELECT pg_temp.chk('076 re-applies cleanly after rollback (idempotent guard)',
  pg_temp.n_as(:DEPT, 'SELECT count(*) FROM public.purchase_orders') = 0);

SELECT CASE WHEN count(*) FILTER (WHERE NOT ok) = 0 THEN 'PASSED ' ELSE 'FAILED ' END || count(*) FILTER (WHERE ok) || '/' || count(*) FROM t_results;
