-- Tests for migration 102 (roles audit 2026-12-11 #1 #3 #7 #9):
--   A. stock movement sign by type   B. Pending Stock whole-row delete
--   C. item-media overwrite / delete D. item_history direct inserts
-- Run against erp_test built with 001..102:
--   bash tests/db/build_local_db.sh 102
--   su postgres -c "psql -q -d erp_test -f tests/db/102_db_guards_tests.sql" 2>&1 | grep -E 'FAIL|PASSED|FAILED'
-- Against a 101 build the "REFUSED" checks FAIL (the holes are open).
-- Users: super admin, Admin, Store Manager, Purchase Manager, Production (Mechanical),
-- dept_staff (Mechanical), Production Head, a disabled Admin, anon, service role.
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
-- rows touched by a DML statement run as the user (-1 = error). A count(*) in the
-- same SELECT sees the statement's start snapshot, so row counts get their own check.
CREATE OR REPLACE FUNCTION pg_temp.n_user(p_uid text, p_sql text) RETURNS int LANGUAGE plpgsql AS $$
DECLARE v int;
BEGIN
  PERFORM set_config('request.jwt.claim.sub', p_uid, true);
  PERFORM set_config('request.jwt.claim.role', CASE WHEN p_uid = '' THEN 'anon' ELSE 'authenticated' END, true);
  IF p_uid = '' THEN SET LOCAL ROLE anon; ELSE SET LOCAL ROLE authenticated; END IF;
  BEGIN EXECUTE p_sql; GET DIAGNOSTICS v = ROW_COUNT; EXCEPTION WHEN OTHERS THEN v := -1; END;
  RESET ROLE; PERFORM set_config('request.jwt.claim.sub', '', true); PERFORM set_config('request.jwt.claim.role', '', true);
  RETURN v;
END $$;
CREATE OR REPLACE FUNCTION pg_temp.stock(p_code text) RETURNS numeric LANGUAGE sql AS $$ SELECT stock FROM public.items WHERE code = p_code $$;
CREATE OR REPLACE FUNCTION pg_temp.mv(p_uid text, p_code text, p_type text, p_qty numeric) RETURNS text LANGUAGE sql AS $$
  SELECT pg_temp.as_user(p_uid, format('SELECT public.record_stock_movement(%L,%L,%s)', p_code, p_type, p_qty)) $$;
CREATE OR REPLACE FUNCTION pg_temp.pend(p_qty numeric) RETURNS bigint LANGUAGE sql AS $$
  INSERT INTO public.pending_log (code, name, bom_key, pending_qty) VALUES ('IT-1', 'Bolt', 'M-1', p_qty) RETURNING id $$;
CREATE OR REPLACE FUNCTION pg_temp.obj(p_name text) RETURNS void LANGUAGE sql AS $$
  INSERT INTO storage.objects (bucket_id, name) VALUES ('item-media', p_name) $$;
CREATE OR REPLACE FUNCTION pg_temp.has_obj(p_name text) RETURNS boolean LANGUAGE sql AS $$
  SELECT EXISTS (SELECT 1 FROM storage.objects WHERE bucket_id = 'item-media' AND name = p_name) $$;
CREATE OR REPLACE FUNCTION pg_temp.hist(p_ev text) RETURNS text LANGUAGE sql AS $$
  SELECT format('INSERT INTO public.item_history (item_code, event_type, quantity_change) VALUES (%L, %L, 0)', 'IT-1', p_ev) $$;

\set SA    '''e1020000-0000-0000-0000-000000000001'''
\set ADM   '''e1020000-0000-0000-0000-000000000002'''
\set STORE '''e1020000-0000-0000-0000-000000000003'''
\set PM    '''e1020000-0000-0000-0000-000000000004'''
\set PRD   '''e1020000-0000-0000-0000-000000000005'''
\set DEPT  '''e1020000-0000-0000-0000-000000000006'''
\set PH    '''e1020000-0000-0000-0000-000000000008'''
\set OFF   '''e1020000-0000-0000-0000-000000000010'''
INSERT INTO auth.users (id, email) VALUES (:SA,'sa@t'),(:ADM,'adm@t'),(:STORE,'st@t'),(:PM,'pm@t'),(:PRD,'prd@t'),
  (:DEPT,'dept@t'),(:PH,'ph@t'),(:OFF,'off@t');
UPDATE public.users SET role_key='super_admin',      status='active',   full_name='Super Boss', departments='{}'           WHERE id=:SA;
UPDATE public.users SET role_key='Admin',            status='active',   full_name='Ada Admin',  departments='{}'           WHERE id=:ADM;
UPDATE public.users SET role_key='Store Manager',    status='active',   full_name='Sam Store',  departments='{}'           WHERE id=:STORE;
UPDATE public.users SET role_key='Purchase Manager', status='active',   full_name='Pia Buyer',  departments='{}'           WHERE id=:PM;
UPDATE public.users SET role_key='Production',       status='active',   full_name='Pro Mech',   departments='{Mechanical}' WHERE id=:PRD;
UPDATE public.users SET role_key='dept_staff',       status='active',   full_name='Dee Staff',  departments='{Mechanical}' WHERE id=:DEPT;
UPDATE public.users SET role_key='Production Head',  status='active',   full_name='Hal Head',   departments='{Mechanical}' WHERE id=:PH;
UPDATE public.users SET role_key='Admin',            status='disabled', full_name='Old Admin',  departments='{}'           WHERE id=:OFF;

INSERT INTO public.items (code, name, category, unit, stock, min_stock) VALUES
  ('IT-1', 'Bolt', 'Hardware', 'pcs', 100, 2), ('IT-2', 'Nut', 'Hardware', 'pcs', 100, 2);

-- ── 0. shape ────────────────────────────────────────────────────────────────
SELECT pg_temp.chk('stock_movement_allowed is SECURITY DEFINER with pinned search_path, anon cannot call it',
  (SELECT prosecdef AND array_to_string(proconfig, ',') LIKE 'search_path=public%' FROM pg_proc
    WHERE oid = 'public.stock_movement_allowed(text,numeric)'::regprocedure)
  AND NOT has_function_privilege('anon', 'public.stock_movement_allowed(text,numeric)', 'EXECUTE'));
SELECT pg_temp.chk('policies rewritten in place (same names, no new permissive policy)',
  (SELECT count(*) FROM pg_policies WHERE tablename = 'pending_log' AND cmd = 'DELETE') = 1
  AND (SELECT count(*) FROM pg_policies WHERE tablename = 'item_history' AND cmd = 'INSERT') = 1
  AND (SELECT count(*) FROM pg_policies WHERE schemaname = 'storage' AND policyname LIKE 'item_media%') = 4);

-- ── A. #1 sign by movement type ─────────────────────────────────────────────
SELECT pg_temp.chk('Purchase Manager purchase_in -50 REFUSED (drain via a negative purchase)',
  pg_temp.mv(:PM, 'IT-1', 'purchase_in', -50) LIKE '42501%' AND pg_temp.stock('IT-1') = 100);
SELECT pg_temp.chk('Production return_in -50 REFUSED (drain via a negative return)',
  pg_temp.mv(:PRD, 'IT-1', 'return_in', -50) LIKE '42501%' AND pg_temp.stock('IT-1') = 100);
SELECT pg_temp.chk('dept_staff return_in -1 / purchase_in -1 REFUSED',
  pg_temp.mv(:DEPT, 'IT-1', 'return_in', -1) LIKE '42501%' AND pg_temp.mv(:DEPT, 'IT-1', 'purchase_in', -1) LIKE '42501%'
  AND pg_temp.stock('IT-1') = 100);
SELECT pg_temp.chk('Production sales_out / return_out +5 REFUSED',
  pg_temp.mv(:PRD, 'IT-1', 'sales_out', 5) LIKE '42501%' AND pg_temp.mv(:PRD, 'IT-1', 'return_out', 5) LIKE '42501%');
SELECT pg_temp.chk('dept_staff production_issue +1000 still REFUSED (087)',
  pg_temp.mv(:DEPT, 'IT-1', 'production_issue', 1000) LIKE '42501%' AND pg_temp.stock('IT-1') = 100);
SELECT pg_temp.chk('anon / disabled Admin / Production Head refused',
  pg_temp.mv('', 'IT-1', 'production_issue', -1) LIKE '42501%' AND pg_temp.mv(:OFF, 'IT-1', 'production_issue', -1) LIKE '42501%'
  AND pg_temp.mv(:PH, 'IT-1', 'production_issue', -1) LIKE '42501%' AND pg_temp.stock('IT-1') = 100);
-- normal flows still work
SELECT pg_temp.chk('Inward: Purchase Manager purchase_in +10 works',
  pg_temp.mv(:PM, 'IT-1', 'purchase_in', 10) = '00000' AND pg_temp.stock('IT-1') = 110);
SELECT pg_temp.chk('BOM issue: Production production_issue -4 then "BOM rollback" +4 works',
  pg_temp.mv(:PRD, 'IT-2', 'production_issue', -4) = '00000' AND pg_temp.mv(:PRD, 'IT-2', 'production_issue', 4) = '00000'
  AND pg_temp.stock('IT-2') = 100);
SELECT pg_temp.chk('Pending fulfil: dept_staff production_issue -2 then "Fulfill undone" +2 works',
  pg_temp.mv(:DEPT, 'IT-1', 'production_issue', -2) = '00000' AND pg_temp.mv(:DEPT, 'IT-1', 'production_issue', 2) = '00000'
  AND pg_temp.stock('IT-1') = 110);
SELECT pg_temp.chk('"Issue now" -3 then "— undo" return_in +3 works (Production)',
  pg_temp.mv(:PRD, 'IT-2', 'production_issue', -3) = '00000' AND pg_temp.mv(:PRD, 'IT-2', 'return_in', 3) = '00000'
  AND pg_temp.stock('IT-2') = 100);
SELECT pg_temp.chk('Stock adjust: Store Manager (inventory.adjust) +5 / -5 / purchase_in -1 works',
  pg_temp.mv(:STORE, 'IT-1', 'purchase_in', 5) = '00000' AND pg_temp.mv(:STORE, 'IT-1', 'production_issue', -5) = '00000'
  AND pg_temp.mv(:STORE, 'IT-1', 'purchase_in', -1) = '00000' AND pg_temp.stock('IT-1') = 109);
SELECT pg_temp.chk('Super Admin manual_adjustment +1 and return_in -1 work',
  pg_temp.mv(:SA, 'IT-1', 'manual_adjustment', 1) = '00000' AND pg_temp.mv(:SA, 'IT-1', 'return_in', -1) = '00000'
  AND pg_temp.stock('IT-1') = 109);
SELECT pg_temp.chk('service role (no JWT) return_in -1 works',
  (SELECT (public.record_stock_movement('IT-1', 'return_in', -1) ->> 'after_stock')::numeric) = 108);

-- ── B. #3 Pending Stock delete ──────────────────────────────────────────────
SELECT pg_temp.pend(5) \gset p1_
SELECT pg_temp.pend(7) \gset p2_
SELECT pg_temp.chk('dept_staff whole-list DELETE (clearAllPending) REFUSED — 0 rows',
  pg_temp.n_user(:DEPT, 'DELETE FROM public.pending_log WHERE id IS NOT NULL') = 0
  AND (SELECT count(*) FROM public.pending_log) = 2);
SELECT pg_temp.chk('Production DELETE of an open row (qty 5) REFUSED — 0 rows',
  pg_temp.n_user(:PRD, format('DELETE FROM public.pending_log WHERE id = %s', :p1_pend)) = 0);
SELECT pg_temp.chk('Production Head / Purchase Manager / disabled / anon delete nothing',
  pg_temp.n_user(:PH, 'DELETE FROM public.pending_log') = 0 AND pg_temp.n_user(:PM, 'DELETE FROM public.pending_log') = 0
  AND pg_temp.n_user(:OFF, 'DELETE FROM public.pending_log') <= 0 AND pg_temp.n_user('', 'DELETE FROM public.pending_log') <= 0
  AND (SELECT count(*) FROM public.pending_log) = 2);
SELECT pg_temp.chk('fulfil path: dept_staff sets the row to 0 (CAS on 5) then deletes it',
  pg_temp.n_user(:DEPT, format('UPDATE public.pending_log SET pending_qty = 0 WHERE id = %s AND pending_qty >= 4.99995 AND pending_qty <= 5.00005', :p1_pend)) = 1
  AND pg_temp.n_user(:DEPT, format('DELETE FROM public.pending_log WHERE id = %s AND pending_qty <= 0.00005', :p1_pend)) = 1);
SELECT pg_temp.chk('…and the other row is still there', (SELECT count(*) FROM public.pending_log) = 1);
SELECT pg_temp.chk('Store Manager (pending.clear) deletes an open row directly',
  pg_temp.n_user(:STORE, format('DELETE FROM public.pending_log WHERE id = %s', :p2_pend)) = 1);
SELECT pg_temp.pend(3) \gset p3_
SELECT pg_temp.pend(4) \gset p4_
SELECT pg_temp.chk('Admin and Super Admin "Clear All" still work',
  pg_temp.n_user(:ADM, format('DELETE FROM public.pending_log WHERE id = %s', :p3_pend)) = 1
  AND pg_temp.n_user(:SA, 'DELETE FROM public.pending_log WHERE id IS NOT NULL') = 1);
SELECT pg_temp.chk('…Pending Stock is now empty', (SELECT count(*) FROM public.pending_log) = 0);

-- ── C. #7 item-media overwrite / delete ─────────────────────────────────────
SELECT pg_temp.obj('photos/a.png'), pg_temp.obj('photos/b.png'), pg_temp.obj('bom-photos/m.png'), pg_temp.obj('bom-photos/n.png');
SELECT pg_temp.chk('dept_staff / Production / Store Manager / Purchase Manager cannot DELETE an item photo',
  pg_temp.n_user(:DEPT,  'DELETE FROM storage.objects WHERE bucket_id = ''item-media''') = 0
  AND pg_temp.n_user(:PRD,   'DELETE FROM storage.objects WHERE bucket_id = ''item-media''') = 0
  AND pg_temp.n_user(:STORE, 'DELETE FROM storage.objects WHERE bucket_id = ''item-media''') = 0
  AND pg_temp.n_user(:PM,    'DELETE FROM storage.objects WHERE bucket_id = ''item-media''') = 0
  AND pg_temp.has_obj('photos/a.png') AND pg_temp.has_obj('bom-photos/m.png'));
SELECT pg_temp.chk('dept_staff cannot overwrite (UPDATE) an item photo',
  pg_temp.n_user(:DEPT, 'UPDATE storage.objects SET metadata = ''{"x":1}'' WHERE bucket_id = ''item-media''') = 0);
SELECT pg_temp.chk('disabled Admin / anon cannot delete',
  pg_temp.n_user(:OFF, 'DELETE FROM storage.objects WHERE bucket_id = ''item-media''') <= 0
  AND pg_temp.n_user('', 'DELETE FROM storage.objects WHERE bucket_id = ''item-media''') <= 0
  AND pg_temp.has_obj('photos/b.png'));
SELECT pg_temp.chk('dept_staff can still UPLOAD (insert unchanged)',
  pg_temp.n_user(:DEPT, 'INSERT INTO storage.objects (bucket_id, name) VALUES (''item-media'', ''photos/up.png'')') = 1);
SELECT pg_temp.chk('Admin (inventory.edit) can overwrite and delete a photo',
  pg_temp.n_user(:ADM, 'UPDATE storage.objects SET metadata = ''{"x":1}'' WHERE name = ''photos/a.png''') = 1
  AND pg_temp.n_user(:ADM, 'DELETE FROM storage.objects WHERE name = ''photos/a.png''') = 1
  AND NOT pg_temp.has_obj('photos/a.png'));
SELECT pg_temp.chk('Super Admin can delete a BOM photo',
  pg_temp.n_user(:SA, 'DELETE FROM storage.objects WHERE name = ''bom-photos/m.png''') = 1);

-- ── D. #9 item_history direct inserts ───────────────────────────────────────
SELECT pg_temp.chk('dept_staff / Production / Production Head / Purchase Manager fake history line REFUSED',
  pg_temp.as_user(:DEPT, pg_temp.hist('Fake')) LIKE '42501%' AND pg_temp.as_user(:PRD, pg_temp.hist('Fake')) LIKE '42501%'
  AND pg_temp.as_user(:PH, pg_temp.hist('Fake')) LIKE '42501%' AND pg_temp.as_user(:PM, pg_temp.hist('Fake')) LIKE '42501%');
SELECT pg_temp.chk('disabled Admin / anon REFUSED',
  pg_temp.as_user(:OFF, pg_temp.hist('Fake')) <> '00000' AND pg_temp.as_user('', pg_temp.hist('Fake')) <> '00000');
SELECT pg_temp.chk('Admin (create / archive item) and Store Manager (adjust) still insert history',
  pg_temp.as_user(:ADM, pg_temp.hist('Created')) = '00000' AND pg_temp.as_user(:STORE, pg_temp.hist('Reactivated')) = '00000');
SELECT pg_temp.chk('record_stock_movement still writes item_history for dept_staff (SECURITY DEFINER)',
  (SELECT count(*) FROM public.item_history WHERE created_by = :DEPT) >= 2);

SELECT CASE WHEN bool_and(ok) THEN 'ALL ' || count(*) || ' PASSED' ELSE count(*) FILTER (WHERE NOT ok) || ' FAILED of ' || count(*) END FROM t_results;
