-- Tests for migration 090 (receive_pending_part_once: a retried "Part received"
-- adds stock exactly once). Run against erp_test built through 090 or later:
--   bash tests/db/build_local_db.sh 090
--   su postgres -c "psql -q -d erp_test -f tests/db/090_pending_receipt_once_tests.sql" | grep -E 'FAIL|PASSED|FAILED'
-- Without 090 (build through 089) the function does not exist and the checks FAIL.
-- Users: Production (Mechanical), dept_staff (Mechanical), a second Production
-- user, a disabled user, anon.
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
CREATE OR REPLACE FUNCTION pg_temp.stock(p_code text) RETURNS numeric LANGUAGE sql AS $$ SELECT stock FROM public.items WHERE code = p_code $$;
CREATE OR REPLACE FUNCTION pg_temp.receipts(p_item bigint) RETURNS bigint LANGUAGE sql AS $$
  SELECT count(*) FROM public.pending_item_receipts WHERE pending_item_id = p_item $$;
CREATE OR REPLACE FUNCTION pg_temp.moves(p_code text) RETURNS bigint LANGUAGE sql AS $$
  SELECT count(*) FROM public.stock_movements WHERE item_code = p_code $$;

\set PRD  '''e0900000-0000-0000-0000-000000000001'''
\set DEPT '''e0900000-0000-0000-0000-000000000002'''
\set PRD2 '''e0900000-0000-0000-0000-000000000003'''
\set OFF  '''e0900000-0000-0000-0000-000000000004'''
INSERT INTO auth.users (id, email) VALUES (:PRD,'prd@t'),(:DEPT,'dept@t'),(:PRD2,'prd2@t'),(:OFF,'off@t');
UPDATE public.users SET role_key='Production', status='active',   full_name='Pro Mech',  departments='{Mechanical}' WHERE id=:PRD;
UPDATE public.users SET role_key='dept_staff', status='active',   full_name='Dee Staff', departments='{Mechanical}' WHERE id=:DEPT;
UPDATE public.users SET role_key='Production', status='active',   full_name='Pat Mech',  departments='{Mechanical}' WHERE id=:PRD2;
UPDATE public.users SET role_key='Production', status='disabled', full_name='Old Mech',  departments='{Mechanical}' WHERE id=:OFF;

INSERT INTO public.items (code, name, category, unit, stock, min_stock) VALUES
  ('RC-1', 'Gear', 'Mech', 'pcs', 5, 1), ('RC-2', 'Shaft', 'Mech', 'pcs', 0, 0);
INSERT INTO public.machine_log (id,bom_key,bom_label,serial_no,stage,status,created_date,history,current_department)
  VALUES (9090,'M-90','K','SN-9090','Mechanical','active',current_date,'[]','Mechanical');
INSERT INTO public.pending_handover_items (id,machine_id,description,kind,status,assigned_department,raised_in_department,raised_by,qty,item_name,item_code)
  VALUES (90901,9090,'Gear', 'owed','open','Mechanical','Assembly',:PRD,10,'Gear', 'RC-1'),
         (90902,9090,'Shaft','owed','open','Mechanical','Assembly',:PRD,10,'Shaft','RC-2');

-- ── 0. shape ────────────────────────────────────────────────────────────────
SELECT pg_temp.chk('0 receive_pending_part_once exists, SECURITY DEFINER, search_path pinned',
  (SELECT prosecdef AND array_to_string(proconfig, ',') LIKE 'search_path=public%' FROM pg_proc
    WHERE oid = to_regprocedure('public.receive_pending_part_once(bigint,numeric,text,jsonb,text,text)')));
SELECT pg_temp.chk('0 anon cannot execute; authenticated can',
  NOT has_function_privilege('anon', 'public.receive_pending_part_once(bigint,numeric,text,jsonb,text,text)', 'EXECUTE')
  AND has_function_privilege('authenticated', 'public.receive_pending_part_once(bigint,numeric,text,jsonb,text,text)', 'EXECUTE'));
SELECT pg_temp.chk('0 the key table is closed to anon and authenticated (RLS on, no grants)',
  (SELECT relrowsecurity FROM pg_class WHERE oid = 'public.pending_receipt_requests'::regclass)
  AND NOT has_table_privilege('authenticated', 'public.pending_receipt_requests', 'SELECT')
  AND NOT has_table_privilege('anon', 'public.pending_receipt_requests', 'SELECT'));

-- ── 1. first save, then the retry with the same key ─────────────────────────
SELECT pg_temp.as_user_j(:PRD, $q$SELECT public.receive_pending_part_once(90901, 2, 'arrived', NULL, NULL, 'rcpt-key-aaaa-0001')$q$) AS r1 \gset
SELECT pg_temp.chk('1 first save: success, not a duplicate, stock 5 -> 7, one receipt',
  (:'r1'::jsonb ->> 'success') = 'true' AND (:'r1'::jsonb ->> 'duplicate') = 'false'
  AND pg_temp.stock('RC-1') = 7 AND pg_temp.receipts(90901) = 1);
SELECT pg_temp.moves('RC-1') AS moves1 \gset

SELECT pg_temp.as_user_j(:PRD, $q$SELECT public.receive_pending_part_once(90901, 2, 'arrived', NULL, NULL, 'rcpt-key-aaaa-0001')$q$) AS r2 \gset
SELECT pg_temp.chk('1 retry with the same key: duplicate = true and the first answer (same receipt id)',
  (:'r2'::jsonb ->> 'duplicate') = 'true' AND (:'r2'::jsonb ->> 'receipt_id') = (:'r1'::jsonb ->> 'receipt_id'));
SELECT pg_temp.chk('1 retry adds NO stock (still 7), NO receipt (still 1), NO stock movement',
  pg_temp.stock('RC-1') = 7 AND pg_temp.receipts(90901) = 1 AND pg_temp.moves('RC-1') = :moves1);

SELECT pg_temp.as_user_j(:PRD, $q$SELECT public.receive_pending_part_once(90901, 2, 'arrived', NULL, NULL, '  rcpt-key-aaaa-0001  ')$q$) AS r3 \gset
SELECT pg_temp.chk('1 a third retry (key with spaces) is still the same receipt: stock 7, one receipt',
  (:'r3'::jsonb ->> 'duplicate') = 'true' AND pg_temp.stock('RC-1') = 7 AND pg_temp.receipts(90901) = 1);
SELECT pg_temp.chk('1 exactly one key row is remembered',
  (SELECT count(*) FROM public.pending_receipt_requests WHERE client_ref = 'rcpt-key-aaaa-0001' AND created_by = :PRD::uuid) = 1);

-- ── 2. a key cannot be borrowed ─────────────────────────────────────────────
SELECT pg_temp.chk('2 another user with the same key is refused (22023), no stock',
  (pg_temp.as_user_j(:PRD2, $q$SELECT public.receive_pending_part_once(90901, 2, NULL, NULL, NULL, 'rcpt-key-aaaa-0001')$q$) ->> 'err') LIKE '22023%'
  AND pg_temp.stock('RC-1') = 7 AND pg_temp.receipts(90901) = 1);
SELECT pg_temp.chk('2 the same key on another job is refused (22023), no stock',
  (pg_temp.as_user_j(:PRD, $q$SELECT public.receive_pending_part_once(90902, 2, NULL, NULL, NULL, 'rcpt-key-aaaa-0001')$q$) ->> 'err') LIKE '22023%'
  AND pg_temp.stock('RC-2') = 0 AND pg_temp.receipts(90902) = 0);

-- ── 3. a NEW key is a new real receipt (nothing is blocked by mistake) ──────
SELECT pg_temp.chk('3 a new key from the same user records a second receipt: stock 7 -> 8',
  (pg_temp.as_user_j(:PRD, $q$SELECT public.receive_pending_part_once(90901, 1, NULL, NULL, NULL, 'rcpt-key-aaaa-0002')$q$) ->> 'duplicate') = 'false'
  AND pg_temp.stock('RC-1') = 8 AND pg_temp.receipts(90901) = 2);

-- ── 4. a department user: once as well ──────────────────────────────────────
SELECT pg_temp.as_user_j(:DEPT, $q$SELECT public.receive_pending_part_once(90902, 3, NULL, NULL, NULL, 'rcpt-key-dept-0001')$q$) AS d1 \gset
SELECT pg_temp.as_user_j(:DEPT, $q$SELECT public.receive_pending_part_once(90902, 3, NULL, NULL, NULL, 'rcpt-key-dept-0001')$q$) AS d2 \gset
SELECT pg_temp.chk('4 dept_staff save + retry: stock 0 -> 3 once, one receipt, retry is a duplicate',
  (:'d1'::jsonb ->> 'success') = 'true' AND (:'d2'::jsonb ->> 'duplicate') = 'true'
  AND pg_temp.stock('RC-2') = 3 AND pg_temp.receipts(90902) = 1);

-- ── 5. no key = the old path, unchanged ─────────────────────────────────────
SELECT pg_temp.chk('5 without a key it behaves like receive_pending_part (records, stock 8 -> 9)',
  (pg_temp.as_user_j(:PRD, $q$SELECT public.receive_pending_part_once(90901, 1)$q$) ->> 'success') = 'true'
  AND pg_temp.stock('RC-1') = 9 AND pg_temp.receipts(90901) = 3);

-- ── 6. refusals ─────────────────────────────────────────────────────────────
SELECT pg_temp.chk('6 anon is refused (42501), no stock',
  (pg_temp.as_user_j('', $q$SELECT public.receive_pending_part_once(90901, 1, NULL, NULL, NULL, 'rcpt-key-anon-0001')$q$) ->> 'err') LIKE '42501%'
  AND pg_temp.stock('RC-1') = 9);
SELECT pg_temp.chk('6 a disabled user is refused (42501), no stock',
  (pg_temp.as_user_j(:OFF, $q$SELECT public.receive_pending_part_once(90901, 1, NULL, NULL, NULL, 'rcpt-key-off-00001')$q$) ->> 'err') LIKE '42501%'
  AND pg_temp.stock('RC-1') = 9);

SELECT CASE WHEN count(*) FILTER (WHERE NOT ok) = 0 THEN 'PASSED ' ELSE 'FAILED ' END || count(*) FILTER (WHERE ok) || '/' || count(*) FROM t_results;
SELECT 'FAIL ' || name FROM t_results WHERE NOT ok;
