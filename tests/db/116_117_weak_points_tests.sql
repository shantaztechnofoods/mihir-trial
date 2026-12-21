-- Tests for migrations 116 (atomic Inward / BOM issue / Pending fulfil with a retry key)
-- and 117 (audit_log stamp + permission helpers closed to anon); plus the 102 item-media
-- rule (only Item Master edit may overwrite / delete a photo), re-checked here.
-- Run against a database built with 001..117:
--   ERP_TEST_DB=erp_test bash tests/db/build_local_db.sh 117
--   su postgres -c "psql -q -d erp_test -f tests/db/116_117_weak_points_tests.sql" 2>&1 | grep -E 'FAIL|PASSED|FAILED'
-- Against a 115 build the 116/117 checks FAIL (functions missing, ts / anon holes open).
-- Users: super admin, Admin, Store Manager, Purchase Manager, Production (Mechanical),
-- dept_staff (Mechanical), Production Head, a disabled Admin, anon, service role / owner.
\set ON_ERROR_STOP off
\pset format unaligned
\pset tuples_only on
CREATE TEMP TABLE t_results (name text, ok boolean);
GRANT ALL ON t_results TO PUBLIC;
CREATE OR REPLACE FUNCTION pg_temp.chk(p_name text, p_ok boolean) RETURNS void LANGUAGE plpgsql AS $$
BEGIN INSERT INTO t_results VALUES (p_name, coalesce(p_ok,false));
      RAISE NOTICE '%  %', CASE WHEN coalesce(p_ok,false) THEN 'PASS' ELSE 'FAIL' END, p_name; END $$;
-- Runs p_sql (returning one jsonb) as the user ('' = anon); returns the jsonb or {"err": "<sqlstate> <message>"}.
CREATE OR REPLACE FUNCTION pg_temp.as_user_j(p_uid text, p_sql text) RETURNS jsonb LANGUAGE plpgsql AS $$
DECLARE v jsonb;
BEGIN
  PERFORM set_config('request.jwt.claim.sub', p_uid, true);
  PERFORM set_config('request.jwt.claim.role', CASE WHEN p_uid = '' THEN 'anon' ELSE 'authenticated' END, true);
  IF p_uid = '' THEN SET LOCAL ROLE anon; ELSE SET LOCAL ROLE authenticated; END IF;
  BEGIN EXECUTE p_sql INTO v; EXCEPTION WHEN OTHERS THEN v := jsonb_build_object('err', SQLSTATE || ' ' || SQLERRM); END;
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
CREATE OR REPLACE FUNCTION pg_temp.moves(p_code text) RETURNS bigint LANGUAGE sql AS $$ SELECT count(*) FROM public.stock_movements WHERE item_code = p_code $$;
CREATE OR REPLACE FUNCTION pg_temp.hist(p_code text) RETURNS bigint LANGUAGE sql AS $$ SELECT count(*) FROM public.item_history WHERE item_code = p_code $$;
CREATE OR REPLACE FUNCTION pg_temp.inwards(p_code text) RETURNS bigint LANGUAGE sql AS $$ SELECT count(*) FROM public.inward_log WHERE item_code = p_code $$;
CREATE OR REPLACE FUNCTION pg_temp.outwards(p_ref text) RETURNS bigint LANGUAGE sql AS $$ SELECT count(*) FROM public.outward_log WHERE ref = p_ref $$;
CREATE OR REPLACE FUNCTION pg_temp.pend_rows(p_key text) RETURNS bigint LANGUAGE sql AS $$ SELECT count(*) FROM public.pending_log WHERE bom_key = p_key $$;
CREATE OR REPLACE FUNCTION pg_temp.keys() RETURNS bigint LANGUAGE sql AS $$ SELECT count(*) FROM public.stock_save_requests $$;
CREATE OR REPLACE FUNCTION pg_temp.inw(p_key text, p_code text, p_qty numeric) RETURNS text LANGUAGE sql AS $$
  SELECT format($f$SELECT public.inward_save_atomic(%L, %L, %s, %L::jsonb)$f$, p_key, p_code, p_qty,
    jsonb_build_object('event_date', '2026-12-21', 'vendor', 'Acme', 'item_code', p_code, 'item_name', 'Bolt', 'unit', 'pcs', 'qty', p_qty, 'notes', 'test')::text) $$;
CREATE OR REPLACE FUNCTION pg_temp.bom(p_key text, p_moves jsonb, p_ref text, p_pending jsonb DEFAULT '[]') RETURNS text LANGUAGE sql AS $$
  SELECT format($f$SELECT public.bom_issue_atomic(%L, %L::jsonb, %L::jsonb, %L::jsonb)$f$, p_key, p_moves::text,
    jsonb_build_object('event_date', '2026-12-21', 'type', 'bom', 'ref', p_ref, 'label', 'Kettle', 'units', 1, 'serial_no', 'SN-1', 'issue_id', 1766300000000,
      'items', jsonb_build_array(jsonb_build_object('code', 'IT-1', 'issueQty', 3)), 'note', '—')::text, p_pending::text) $$;
CREATE OR REPLACE FUNCTION pg_temp.ful(p_key text, p_id bigint, p_qty numeric, p_expected numeric) RETURNS text LANGUAGE sql AS $$
  SELECT format($f$SELECT public.pending_fulfil_atomic(%L, %s, %s, %s, 'Fulfill: M-1')$f$, p_key, p_id, p_qty, COALESCE(p_expected::text, 'NULL')) $$;
CREATE OR REPLACE FUNCTION pg_temp.obj(p_name text) RETURNS void LANGUAGE sql AS $$
  INSERT INTO storage.objects (bucket_id, name) VALUES ('item-media', p_name) $$;
CREATE OR REPLACE FUNCTION pg_temp.has_obj(p_name text) RETURNS boolean LANGUAGE sql AS $$
  SELECT EXISTS (SELECT 1 FROM storage.objects WHERE bucket_id = 'item-media' AND name = p_name) $$;

\set SA    '''e1160000-0000-0000-0000-000000000001'''
\set ADM   '''e1160000-0000-0000-0000-000000000002'''
\set STORE '''e1160000-0000-0000-0000-000000000003'''
\set PM    '''e1160000-0000-0000-0000-000000000004'''
\set PRD   '''e1160000-0000-0000-0000-000000000005'''
\set DEPT  '''e1160000-0000-0000-0000-000000000006'''
\set PH    '''e1160000-0000-0000-0000-000000000008'''
\set OFF   '''e1160000-0000-0000-0000-000000000010'''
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
  ('IT-1', 'Bolt', 'Hardware', 'pcs', 100, 2), ('IT-2', 'Nut', 'Hardware', 'pcs', 10, 2), ('IT-3', 'Washer', 'Hardware', 'pcs', 50, 2);

-- ══ 0. shape ═══════════════════════════════════════════════════════════════
SELECT pg_temp.chk('0 the three atomic functions exist, SECURITY DEFINER, search_path pinned',
  (SELECT count(*) = 3 AND bool_and(prosecdef) AND bool_and(array_to_string(proconfig, ',') LIKE 'search_path=public%')
     FROM pg_proc WHERE oid IN (to_regprocedure('public.inward_save_atomic(text,text,numeric,jsonb)'),
                                to_regprocedure('public.bom_issue_atomic(text,jsonb,jsonb,jsonb)'),
                                to_regprocedure('public.pending_fulfil_atomic(text,bigint,numeric,numeric,text)'))));
SELECT pg_temp.chk('0 anon cannot execute them; authenticated can',
  NOT has_function_privilege('anon', 'public.inward_save_atomic(text,text,numeric,jsonb)', 'EXECUTE')
  AND NOT has_function_privilege('anon', 'public.bom_issue_atomic(text,jsonb,jsonb,jsonb)', 'EXECUTE')
  AND NOT has_function_privilege('anon', 'public.pending_fulfil_atomic(text,bigint,numeric,numeric,text)', 'EXECUTE')
  AND has_function_privilege('authenticated', 'public.inward_save_atomic(text,text,numeric,jsonb)', 'EXECUTE')
  AND has_function_privilege('authenticated', 'public.bom_issue_atomic(text,jsonb,jsonb,jsonb)', 'EXECUTE')
  AND has_function_privilege('authenticated', 'public.pending_fulfil_atomic(text,bigint,numeric,numeric,text)', 'EXECUTE'));
SELECT pg_temp.chk('0 the key helpers cannot be called from the API (anon / authenticated)',
  NOT has_function_privilege('authenticated', 'public.stock_save_claim(text,text)', 'EXECUTE')
  AND NOT has_function_privilege('authenticated', 'public.stock_save_finish(text,jsonb)', 'EXECUTE')
  AND NOT has_function_privilege('anon', 'public.stock_save_claim(text,text)', 'EXECUTE'));
SELECT pg_temp.chk('0 the key table is closed: RLS on, no grants to anon / authenticated',
  (SELECT relrowsecurity FROM pg_class WHERE oid = 'public.stock_save_requests'::regclass)
  AND NOT has_table_privilege('authenticated', 'public.stock_save_requests', 'SELECT')
  AND NOT has_table_privilege('authenticated', 'public.stock_save_requests', 'INSERT')
  AND NOT has_table_privilege('anon', 'public.stock_save_requests', 'SELECT'));

-- ══ 1. Inward: stock + register row in one save; a retry moves nothing ═════
SELECT pg_temp.as_user_j(:STORE, pg_temp.inw('inw-key-0000-0001', 'IT-1', 5)) AS i1 \gset
SELECT pg_temp.chk('1 Store Manager inward: success, not duplicate, stock 100 -> 105, one inward row, one movement, one history row',
  (:'i1'::jsonb ->> 'success') = 'true' AND (:'i1'::jsonb ->> 'duplicate') = 'false'
  AND pg_temp.stock('IT-1') = 105 AND pg_temp.inwards('IT-1') = 1 AND pg_temp.moves('IT-1') = 1 AND pg_temp.hist('IT-1') = 1);
SELECT pg_temp.chk('1 the answer carries before / after stock and the saved row (id, vendor, notes, qty)',
  (:'i1'::jsonb ->> 'before_stock')::numeric = 100 AND (:'i1'::jsonb ->> 'after_stock')::numeric = 105
  AND (:'i1'::jsonb -> 'row' ->> 'id') IS NOT NULL AND (:'i1'::jsonb -> 'row' ->> 'vendor') = 'Acme'
  AND (:'i1'::jsonb -> 'row' ->> 'notes') = 'test' AND (:'i1'::jsonb -> 'row' ->> 'qty')::numeric = 5);
SELECT pg_temp.chk('1 the ledger row is the same one the old path wrote: purchase_in +5, reference Inward, notes Inward, by Sam Store',
  (SELECT movement_type = 'purchase_in' AND qty = 5 AND reference_type = 'Inward' AND notes = 'Inward' AND created_by_name = 'Sam Store'
     FROM public.stock_movements WHERE item_code = 'IT-1'));
SELECT pg_temp.as_user_j(:STORE, pg_temp.inw('inw-key-0000-0001', 'IT-1', 5)) AS i2 \gset
SELECT pg_temp.chk('1 retry with the same key: duplicate = true, the SAME row id, stock still 105, still one row / movement',
  (:'i2'::jsonb ->> 'duplicate') = 'true' AND (:'i2'::jsonb -> 'row' ->> 'id') = (:'i1'::jsonb -> 'row' ->> 'id')
  AND pg_temp.stock('IT-1') = 105 AND pg_temp.inwards('IT-1') = 1 AND pg_temp.moves('IT-1') = 1);
SELECT pg_temp.chk('1 a new key is a new inward (nothing blocked by mistake): 105 -> 107',
  (pg_temp.as_user_j(:ADM, pg_temp.inw('inw-key-0000-0002', 'IT-1', 2)) ->> 'success') = 'true'
  AND pg_temp.stock('IT-1') = 107 AND pg_temp.inwards('IT-1') = 2);
SELECT pg_temp.chk('1 Purchase Manager (inward.submit) may save an inward',
  (pg_temp.as_user_j(:PM, pg_temp.inw('inw-key-0000-0003', 'IT-3', 1)) ->> 'success') = 'true' AND pg_temp.stock('IT-3') = 51);
SELECT pg_temp.chk('1 the same key by ANOTHER user is refused (22023), nothing moves',
  (pg_temp.as_user_j(:ADM, pg_temp.inw('inw-key-0000-0001', 'IT-1', 5)) ->> 'err') LIKE '22023%' AND pg_temp.stock('IT-1') = 107);
SELECT pg_temp.chk('1 Production (no inward.submit) refused 42501, nothing saved',
  (pg_temp.as_user_j(:PRD, pg_temp.inw('inw-key-prd-00001', 'IT-1', 5)) ->> 'err') LIKE '42501%'
  AND pg_temp.stock('IT-1') = 107 AND pg_temp.inwards('IT-1') = 2);
SELECT pg_temp.chk('1 dept_staff refused 42501',
  (pg_temp.as_user_j(:DEPT, pg_temp.inw('inw-key-dept-0001', 'IT-1', 5)) ->> 'err') LIKE '42501%');
SELECT pg_temp.chk('1 Production Head refused 42501',
  (pg_temp.as_user_j(:PH, pg_temp.inw('inw-key-ph-000001', 'IT-1', 5)) ->> 'err') LIKE '42501%');
SELECT pg_temp.chk('1 disabled Admin refused 42501',
  (pg_temp.as_user_j(:OFF, pg_temp.inw('inw-key-off-00001', 'IT-1', 5)) ->> 'err') LIKE '42501%');
SELECT pg_temp.chk('1 anon refused (no EXECUTE), nothing saved',
  (pg_temp.as_user_j('', pg_temp.inw('inw-key-anon-0001', 'IT-1', 5)) ->> 'err') LIKE '42501%' AND pg_temp.stock('IT-1') = 107);
SELECT pg_temp.chk('1 a key shorter than 8 characters is refused (22023)',
  (pg_temp.as_user_j(:STORE, pg_temp.inw('short', 'IT-1', 5)) ->> 'err') LIKE '22023%' AND pg_temp.stock('IT-1') = 107);
SELECT pg_temp.chk('1 qty 0 / negative refused (22023)',
  (pg_temp.as_user_j(:STORE, pg_temp.inw('inw-key-zero-0001', 'IT-1', 0)) ->> 'err') LIKE '22023%'
  AND (pg_temp.as_user_j(:STORE, pg_temp.inw('inw-key-neg-00001', 'IT-1', -5)) ->> 'err') LIKE '22023%' AND pg_temp.stock('IT-1') = 107);
SELECT pg_temp.chk('1 an unknown item rolls back everything: no inward row, no key row kept',
  (pg_temp.as_user_j(:STORE, pg_temp.inw('inw-key-none-0001', 'NOPE', 5)) ->> 'err') IS NOT NULL
  AND pg_temp.inwards('NOPE') = 0);
SELECT pg_temp.chk('1 ... and its key was not kept (rolled back with the save)',
  NOT EXISTS (SELECT 1 FROM public.stock_save_requests WHERE client_ref = 'inw-key-none-0001'));

-- ══ 2. BOM issue: all lines + outward row + shortfall rows, all or nothing ══
SELECT pg_temp.as_user_j(:PRD, pg_temp.bom('bom-key-0000-0001', '[{"code":"IT-1","qty":3},{"code":"IT-2","qty":4}]', 'M-1',
  jsonb_build_array(jsonb_build_object('issue_id', 1766300000000, 'bom_key', 'M-1', 'bom_label', 'Kettle', 'code', 'IT-3', 'name', 'Washer', 'pending_qty', 2, 'issue_qty', 0, 'serial_no', 'SN-1')))) AS b1 \gset
SELECT pg_temp.chk('2 Production BOM issue: success; IT-1 107 -> 104, IT-2 10 -> 6; one outward row; one pending row',
  (:'b1'::jsonb ->> 'success') = 'true' AND (:'b1'::jsonb ->> 'duplicate') = 'false'
  AND pg_temp.stock('IT-1') = 104 AND pg_temp.stock('IT-2') = 6 AND pg_temp.outwards('M-1') = 1 AND pg_temp.pend_rows('M-1') = 1);
SELECT pg_temp.chk('2 the answer carries the outward row (issue_id, items) and the pending row id',
  (:'b1'::jsonb -> 'outward' ->> 'issue_id') = '1766300000000' AND jsonb_array_length(:'b1'::jsonb -> 'outward' -> 'items') = 1
  AND (:'b1'::jsonb -> 'pending' -> 0 ->> 'id') IS NOT NULL AND jsonb_array_length(:'b1'::jsonb -> 'moves') = 2);
SELECT pg_temp.chk('2 ledger rows match the old path: production_issue, reference BOM, notes "BOM: M-1"',
  (SELECT count(*) = 2 FROM public.stock_movements WHERE movement_type = 'production_issue' AND reference_type = 'BOM' AND notes = 'BOM: M-1'));
SELECT pg_temp.as_user_j(:PRD, pg_temp.bom('bom-key-0000-0001', '[{"code":"IT-1","qty":3},{"code":"IT-2","qty":4}]', 'M-1')) AS b2 \gset
SELECT pg_temp.chk('2 retry with the same key: duplicate, same outward id, stock unchanged, no second outward / pending row',
  (:'b2'::jsonb ->> 'duplicate') = 'true' AND (:'b2'::jsonb -> 'outward' ->> 'id') = (:'b1'::jsonb -> 'outward' ->> 'id')
  AND pg_temp.stock('IT-1') = 104 AND pg_temp.stock('IT-2') = 6 AND pg_temp.outwards('M-1') = 1 AND pg_temp.pend_rows('M-1') = 1);
SELECT pg_temp.moves('IT-1') AS mv_it1 \gset
SELECT pg_temp.chk('2 one line short (IT-2 has 6, asks 7): the WHOLE issue is refused, IT-1 not touched, no outward row, no key',
  (pg_temp.as_user_j(:PRD, pg_temp.bom('bom-key-0000-0002', '[{"code":"IT-1","qty":3},{"code":"IT-2","qty":7}]', 'M-2')) ->> 'err') LIKE '23514%'
  AND pg_temp.stock('IT-1') = 104 AND pg_temp.stock('IT-2') = 6 AND pg_temp.moves('IT-1') = :mv_it1
  AND pg_temp.outwards('M-2') = 0);
SELECT pg_temp.chk('2 ... and the refused issue left no key (a retry after topping up stock really runs)',
  NOT EXISTS (SELECT 1 FROM public.stock_save_requests WHERE client_ref = 'bom-key-0000-0002'));
SELECT pg_temp.chk('2 Store Manager (outward.bom) may issue; zero moves (all lines Not Issued) still saves the outward row',
  (pg_temp.as_user_j(:STORE, pg_temp.bom('bom-key-0000-0003', '[]', 'M-3')) ->> 'success') = 'true' AND pg_temp.outwards('M-3') = 1);
SELECT pg_temp.chk('2 Purchase Manager (no outward.bom) refused 42501, nothing saved',
  (pg_temp.as_user_j(:PM, pg_temp.bom('bom-key-pm-000001', '[{"code":"IT-1","qty":1}]', 'M-4')) ->> 'err') LIKE '42501%'
  AND pg_temp.stock('IT-1') = 104 AND pg_temp.outwards('M-4') = 0);
SELECT pg_temp.chk('2 dept_staff / Production Head / disabled / anon refused',
  (pg_temp.as_user_j(:DEPT, pg_temp.bom('bom-key-dept-0001', '[{"code":"IT-1","qty":1}]', 'M-4')) ->> 'err') LIKE '42501%'
  AND (pg_temp.as_user_j(:PH, pg_temp.bom('bom-key-ph-000001', '[{"code":"IT-1","qty":1}]', 'M-4')) ->> 'err') LIKE '42501%'
  AND (pg_temp.as_user_j(:OFF, pg_temp.bom('bom-key-off-00001', '[{"code":"IT-1","qty":1}]', 'M-4')) ->> 'err') LIKE '42501%'
  AND (pg_temp.as_user_j('', pg_temp.bom('bom-key-anon-0001', '[{"code":"IT-1","qty":1}]', 'M-4')) ->> 'err') LIKE '42501%'
  AND pg_temp.stock('IT-1') = 104 AND pg_temp.outwards('M-4') = 0);
SELECT pg_temp.chk('2 a line with qty 0 or no code is refused (22023), nothing saved',
  (pg_temp.as_user_j(:PRD, pg_temp.bom('bom-key-bad-00001', '[{"code":"IT-1","qty":0}]', 'M-5')) ->> 'err') LIKE '22023%'
  AND (pg_temp.as_user_j(:PRD, pg_temp.bom('bom-key-bad-00002', '[{"qty":1}]', 'M-5')) ->> 'err') LIKE '22023%'
  AND pg_temp.outwards('M-5') = 0);
SELECT pg_temp.chk('2 an inward key cannot be replayed as a BOM issue (22023)',
  (pg_temp.as_user_j(:STORE, pg_temp.bom('inw-key-0000-0001', '[{"code":"IT-1","qty":1}]', 'M-6')) ->> 'err') LIKE '22023%'
  AND pg_temp.stock('IT-1') = 104);

-- ══ 3. Pending fulfil: stock out + pending row in one save ═════════════════
INSERT INTO public.pending_log (code, name, bom_key, pending_qty, issue_qty) VALUES ('IT-3', 'Washer', 'M-9', 10, 0) RETURNING id AS pid \gset
SELECT pg_temp.as_user_j(:DEPT, pg_temp.ful('ful-key-0000-0001', :pid, 4, 10)) AS f1 \gset
SELECT pg_temp.chk('3 dept_staff gives 4 of 10: stock 51 -> 47, row 10 -> 6, issue_qty 4, remaining 6',
  (:'f1'::jsonb ->> 'success') = 'true' AND pg_temp.stock('IT-3') = 47
  AND (SELECT pending_qty = 6 AND issue_qty = 4 FROM public.pending_log WHERE id = :pid) AND (:'f1'::jsonb ->> 'remaining')::numeric = 6);
SELECT pg_temp.chk('3 ledger row matches the old path: production_issue -4, reference Fulfill, notes "Fulfill: M-1"',
  (SELECT movement_type = 'production_issue' AND qty = -4 AND reference_type = 'Fulfill' AND notes = 'Fulfill: M-1'
     FROM public.stock_movements WHERE item_code = 'IT-3' ORDER BY id DESC LIMIT 1));
SELECT pg_temp.chk('3 retry with the same key: duplicate, stock still 47, row still 6',
  (pg_temp.as_user_j(:DEPT, pg_temp.ful('ful-key-0000-0001', :pid, 4, 10)) ->> 'duplicate') = 'true'
  AND pg_temp.stock('IT-3') = 47 AND (SELECT pending_qty FROM public.pending_log WHERE id = :pid) = 6);
SELECT pg_temp.chk('3 another device with a stale screen (expects 10, row is 6): PT409, nothing moves',
  (pg_temp.as_user_j(:PRD, pg_temp.ful('ful-key-0000-0002', :pid, 6, 10)) ->> 'err') LIKE 'PT409%'
  AND pg_temp.stock('IT-3') = 47 AND (SELECT pending_qty FROM public.pending_log WHERE id = :pid) = 6);
SELECT pg_temp.chk('3 more than is pending refused (22023)',
  (pg_temp.as_user_j(:PRD, pg_temp.ful('ful-key-0000-0003', :pid, 7, 6)) ->> 'err') LIKE '22023%' AND pg_temp.stock('IT-3') = 47);
SELECT pg_temp.chk('3 Purchase Manager / Production Head / disabled / anon refused',
  (pg_temp.as_user_j(:PM,  pg_temp.ful('ful-key-pm-000001', :pid, 1, 6)) ->> 'err') LIKE '42501%'
  AND (pg_temp.as_user_j(:PH,  pg_temp.ful('ful-key-ph-000001', :pid, 1, 6)) ->> 'err') LIKE '42501%'
  AND (pg_temp.as_user_j(:OFF, pg_temp.ful('ful-key-off-00001', :pid, 1, 6)) ->> 'err') LIKE '42501%'
  AND (pg_temp.as_user_j('',   pg_temp.ful('ful-key-anon-0001', :pid, 1, 6)) ->> 'err') LIKE '42501%'
  AND pg_temp.stock('IT-3') = 47);
-- (a SELECT that runs the call sees its own start snapshot: row checks go in the next statement)
SELECT pg_temp.chk('3 Production gives the last 6: answer says deleted',
  (pg_temp.as_user_j(:PRD, pg_temp.ful('ful-key-0000-0004', :pid, 6, 6)) ->> 'deleted') = 'true');
SELECT pg_temp.chk('3 ... the row is gone and stock 47 -> 41',
  NOT EXISTS (SELECT 1 FROM public.pending_log WHERE id = :pid) AND pg_temp.stock('IT-3') = 41);
SELECT pg_temp.chk('3 a gone row: PT409 ("Already given on another device"), nothing moves',
  (pg_temp.as_user_j(:PRD, pg_temp.ful('ful-key-0000-0005', :pid, 1, NULL)) ->> 'err') LIKE 'PT409%Already given%' AND pg_temp.stock('IT-3') = 41);
INSERT INTO public.pending_log (code, name, bom_key, pending_qty, issue_qty) VALUES ('IT-2', 'Nut', 'M-9', 50, 0) RETURNING id AS pid2 \gset
SELECT pg_temp.chk('3 not enough stock (IT-2 has 6, give 8): refused, pending row unchanged',
  (pg_temp.as_user_j(:PRD, pg_temp.ful('ful-key-0000-0006', :pid2, 8, 50)) ->> 'err') LIKE '23514%'
  AND pg_temp.stock('IT-2') = 6 AND (SELECT pending_qty FROM public.pending_log WHERE id = :pid2) = 50);
SELECT pg_temp.chk('3 super admin may give (expected NULL = no compare)',
  (pg_temp.as_user_j(:SA, pg_temp.ful('ful-key-0000-0007', :pid2, 1, NULL)) ->> 'success') = 'true' AND pg_temp.stock('IT-2') = 5);

-- ══ 4. audit_log: who and when are set by the database ═════════════════════
SELECT pg_temp.chk('4 Production can still write its audit row (insert allowed)',
  pg_temp.as_user(:PRD, $q$INSERT INTO public.audit_log (ts, user_id, user_name, user_role, type, module, action)
     VALUES ('2020-01-01T00:00:00Z', 'e1160000-0000-0000-0000-000000000001', 'Forged Boss', 'super_admin', 'forge_test', 'Test', 'back-dated')$q$) = '00000');
SELECT pg_temp.chk('4 the forged row carries the REAL caller: user_id, name "Pro Mech", role Production',
  (SELECT user_id = :PRD::uuid AND user_name = 'Pro Mech' AND user_role = 'Production' FROM public.audit_log WHERE type = 'forge_test'));
SELECT pg_temp.chk('4 and the server time, not 2020 (ts within the last minute)',
  (SELECT ts > now() - interval '1 minute' AND ts < now() + interval '1 minute' FROM public.audit_log WHERE type = 'forge_test'));
SELECT pg_temp.chk('4 a forward-dated insert is accepted',
  pg_temp.as_user(:ADM, $q$INSERT INTO public.audit_log (ts, type, module, action) VALUES ('2099-01-01T00:00:00Z', 'forge_future', 'Test', 'x')$q$) = '00000');
SELECT pg_temp.chk('4 ... and its ts is replaced by the server time (and the real name)',
  (SELECT ts < now() + interval '1 minute' AND user_name = 'Ada Admin' FROM public.audit_log WHERE type = 'forge_future'));
SELECT pg_temp.chk('4 the app''s normal insert (no ts sent) still works',
  pg_temp.as_user(:STORE, $q$INSERT INTO public.audit_log (user_name, type, module, action) VALUES ('Sam Store', 'inward_manual', 'Inward', 'Manual Inward: Bolt × 5')$q$) = '00000');
SELECT pg_temp.chk('4 ... and gets now()',
  (SELECT ts > now() - interval '1 minute' FROM public.audit_log WHERE type = 'inward_manual'));
INSERT INTO public.audit_log (ts, user_name, type, module, action) VALUES ('2025-05-05T05:05:05Z', 'Restored Row', 'restore_test', 'Test', 'from backup');
SELECT pg_temp.chk('4 without a user JWT (service role / restore tool / SQL editor) the given ts and name are kept',
  (SELECT ts = '2025-05-05T05:05:05Z'::timestamptz AND user_name = 'Restored Row' FROM public.audit_log WHERE type = 'restore_test'));
SELECT pg_temp.chk('4 anon cannot write an audit row',
  pg_temp.as_user('', $q$INSERT INTO public.audit_log (type, module, action) VALUES ('anon_forge', 'Test', 'x')$q$) LIKE '42501%');
SELECT pg_temp.chk('4 ... and no anon row exists', NOT EXISTS (SELECT 1 FROM public.audit_log WHERE type = 'anon_forge'));
SELECT pg_temp.chk('4 audit rows stay immutable (UPDATE refused)',
  pg_temp.n_user(:SA, $q$UPDATE public.audit_log SET ts = '2020-01-01' WHERE type = 'forge_test'$q$) <= 0);
SELECT pg_temp.chk('4 ... ts unchanged after the refused UPDATE',
  (SELECT ts > now() - interval '1 minute' FROM public.audit_log WHERE type = 'forge_test'));
SELECT pg_temp.chk('4 the atomic saves did not write audit rows themselves (the app keeps writing them as before)',
  NOT EXISTS (SELECT 1 FROM public.audit_log WHERE type IN ('inward_manual_atomic', 'outward_bom_atomic')));

-- ══ 5. permission helpers closed to anon ══════════════════════════════════
SELECT pg_temp.chk('5 anon has no EXECUTE on has_permission / is_active_user / is_super_admin / can_view_page',
  NOT has_function_privilege('anon', 'public.has_permission(text,text)', 'EXECUTE')
  AND NOT has_function_privilege('anon', 'public.is_active_user()', 'EXECUTE')
  AND NOT has_function_privilege('anon', 'public.is_super_admin()', 'EXECUTE')
  AND NOT has_function_privilege('anon', 'public.can_view_page(text)', 'EXECUTE'));
SELECT pg_temp.chk('5 authenticated and service_role keep EXECUTE on all four',
  has_function_privilege('authenticated', 'public.has_permission(text,text)', 'EXECUTE')
  AND has_function_privilege('authenticated', 'public.is_active_user()', 'EXECUTE')
  AND has_function_privilege('authenticated', 'public.is_super_admin()', 'EXECUTE')
  AND has_function_privilege('authenticated', 'public.can_view_page(text)', 'EXECUTE')
  AND has_function_privilege('service_role', 'public.has_permission(text,text)', 'EXECUTE'));
SELECT pg_temp.chk('5 anon calling has_permission directly is refused (42501)',
  pg_temp.as_user('', $q$SELECT public.has_permission('inventory','adjust')$q$) LIKE '42501%');
SELECT pg_temp.chk('5 signed-in users still read through the policies that use them (items, pending_log, roles)',
  pg_temp.n_user(:PRD, 'SELECT * FROM public.items') = 3 AND pg_temp.n_user(:DEPT, 'SELECT * FROM public.roles') > 0
  AND pg_temp.n_user(:STORE, 'SELECT * FROM public.pending_log') >= 1);
SELECT pg_temp.chk('5 anon still sees NO item rows (refused instead of an empty list)',
  pg_temp.n_user('', 'SELECT * FROM public.items') <= 0);
SELECT pg_temp.chk('5 a disabled user still sees no items',
  pg_temp.n_user(:OFF, 'SELECT * FROM public.items') = 0);
SELECT pg_temp.chk('5 the key-checked Sheet functions stay callable by anon (they check their own key)',
  has_function_privilege('anon', 'public.mt_sheet_version(text)', 'EXECUTE')
  AND has_function_privilege('anon', 'public.mt_sheet_export(text,text[])', 'EXECUTE'));
SELECT pg_temp.chk('5 is_service_caller stays executable by anon (used inside triggers)',
  has_function_privilege('anon', 'public.is_service_caller()', 'EXECUTE'));
SELECT pg_temp.chk('5 the old record_stock_movement path still works for a signed-in user (Store Manager inward +1)',
  (pg_temp.as_user_j(:STORE, $q$SELECT public.record_stock_movement('IT-1','purchase_in',1)$q$) ->> 'success') = 'true' AND pg_temp.stock('IT-1') = 105);

-- ══ 6. item-media (102 C, re-checked): only Item Master edit overwrites / deletes ═
INSERT INTO storage.buckets (id, name, public) VALUES ('item-media', 'item-media', true) ON CONFLICT DO NOTHING;
SELECT pg_temp.obj('items/IT-1/a.jpg'); SELECT pg_temp.obj('items/IT-1/b.jpg'); SELECT pg_temp.obj('bom-photos/M-1/c.jpg');
SELECT pg_temp.chk('6 Production cannot delete or overwrite an item photo (0 rows)',
  pg_temp.n_user(:PRD, $q$DELETE FROM storage.objects WHERE bucket_id='item-media' AND name='items/IT-1/a.jpg'$q$) <= 0
  AND pg_temp.n_user(:PRD, $q$UPDATE storage.objects SET name='items/IT-1/x.jpg' WHERE bucket_id='item-media' AND name='items/IT-1/a.jpg'$q$) <= 0
  AND pg_temp.has_obj('items/IT-1/a.jpg'));
SELECT pg_temp.chk('6 Store Manager / Purchase Manager / dept_staff cannot delete an item photo',
  pg_temp.n_user(:STORE, $q$DELETE FROM storage.objects WHERE bucket_id='item-media' AND name='items/IT-1/a.jpg'$q$) <= 0
  AND pg_temp.n_user(:PM, $q$DELETE FROM storage.objects WHERE bucket_id='item-media' AND name='items/IT-1/a.jpg'$q$) <= 0
  AND pg_temp.n_user(:DEPT, $q$DELETE FROM storage.objects WHERE bucket_id='item-media' AND name='items/IT-1/a.jpg'$q$) <= 0
  AND pg_temp.has_obj('items/IT-1/a.jpg'));
SELECT pg_temp.chk('6 anon cannot delete a photo',
  pg_temp.n_user('', $q$DELETE FROM storage.objects WHERE bucket_id='item-media' AND name='items/IT-1/a.jpg'$q$) <= 0 AND pg_temp.has_obj('items/IT-1/a.jpg'));
SELECT pg_temp.chk('6 every active user still READS item photos (images keep showing)',
  pg_temp.n_user(:PRD, $q$SELECT * FROM storage.objects WHERE bucket_id='item-media'$q$) = 3
  AND pg_temp.n_user(:DEPT, $q$SELECT * FROM storage.objects WHERE bucket_id='item-media'$q$) = 3);
SELECT pg_temp.chk('6 an active user can still UPLOAD (insert) a new photo',
  pg_temp.n_user(:PRD, $q$INSERT INTO storage.objects (bucket_id, name) VALUES ('item-media', 'items/IT-2/new.jpg')$q$) = 1);
SELECT pg_temp.chk('6 Admin (inventory.edit) may delete an item photo',
  pg_temp.n_user(:ADM, $q$DELETE FROM storage.objects WHERE bucket_id='item-media' AND name='items/IT-1/b.jpg'$q$) = 1);

-- ══ summary ═══════════════════════════════════════════════════════════════
SELECT CASE WHEN count(*) FILTER (WHERE NOT ok) = 0 THEN 'PASSED ' ELSE 'FAILED ' END
       || count(*) FILTER (WHERE ok) || ' of ' || count(*) FROM t_results;
SELECT name FROM t_results WHERE NOT ok;
