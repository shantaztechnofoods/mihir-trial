-- Tests for migration 126: no guessed fields on import; "No code yet" placeholder; later import fills the code
-- (owner 2027-01-02 16:27 / 16:36).
--   ERP_TEST_DB=erp_test bash tests/db/build_local_db.sh 126
--   su postgres -c "psql -q -d erp_test -f tests/db/126_item_import_no_guess_tests.sql" 2>&1 | grep -E "FAIL|PASSED|FAILED"
\set ON_ERROR_STOP off
\pset format unaligned
\pset tuples_only on
CREATE TEMP TABLE t_results (name text, ok boolean);
GRANT ALL ON t_results TO authenticated;
CREATE OR REPLACE FUNCTION pg_temp.chk(p_name text, p_ok boolean) RETURNS void LANGUAGE plpgsql AS $$
BEGIN INSERT INTO t_results VALUES (p_name, coalesce(p_ok,false));
      RAISE NOTICE '%  %', CASE WHEN coalesce(p_ok,false) THEN 'PASS' ELSE 'FAIL' END, p_name; END $$;
CREATE OR REPLACE FUNCTION pg_temp.q_user(p_uid text, p_sql text) RETURNS text LANGUAGE plpgsql AS $$
DECLARE v text;
BEGIN
  PERFORM set_config('request.jwt.claim.sub', p_uid, true);
  PERFORM set_config('request.jwt.claim.role', 'authenticated', true);
  SET LOCAL ROLE authenticated;
  BEGIN EXECUTE p_sql INTO v;
  EXCEPTION WHEN OTHERS THEN v := 'ERR ' || SQLSTATE || ' ' || SQLERRM; END;
  RESET ROLE; PERFORM set_config('request.jwt.claim.sub', '', true); PERFORM set_config('request.jwt.claim.role', '', true);
  RETURN v;
END $$;

\set AD   '''f0000000-0000-0000-0000-000000000002'''
INSERT INTO auth.users (id, email) VALUES (:AD,'ad@t');
UPDATE public.users SET role_key='Admin', status='active' WHERE id=:AD;
INSERT INTO public.items (code, name, category, unit, stock, min_stock, status, nickname) VALUES
  ('REAL-1', 'Real bolt', 'Fasteners', 'Nos', 5, 0, 'safe', 'Real Bolt');

-- 1. nickname + stock only: no code / name / category in the changes → placeholder, nickname as name, Uncategorised
\set B1 '''bbbbbbbb-0000-0000-0000-000000000001'''
SELECT pg_temp.q_user(:AD, format($q$SELECT public.item_import_stage(%L, '{}', %L)::text$q$, :B1,
  '[{"row_no":1,"action":"create","changes":{"nickname":"SS Bolt 10","stock":4}},
    {"row_no":2,"action":"create","changes":{"nickname":"Washer 8","stock":0}}]'));
SELECT pg_temp.chk('commit creates 2',
  pg_temp.q_user(:AD, format($q$SELECT public.item_import_commit(%L)->>'created'$q$, :B1)) = '2');
SELECT pg_temp.chk('new item code is a placeholder NC-<10>, never the nickname',
  (SELECT code ~ '^NC-[0-9A-Z]{10}$' AND code <> 'SS Bolt 10' FROM items WHERE nickname='SS Bolt 10'));
SELECT pg_temp.chk('two placeholders are different', (SELECT count(DISTINCT code) = 2 FROM items WHERE code ~ '^NC-'));
SELECT pg_temp.chk('category Uncategorised (never Mechanical)', (SELECT bool_and(category = 'Uncategorised') FROM items WHERE code ~ '^NC-'));
SELECT pg_temp.chk('name = nickname (NOT NULL column), unit NULL', (SELECT name = 'SS Bolt 10' AND unit IS NULL FROM items WHERE nickname='SS Bolt 10'));
SELECT pg_temp.chk('opening stock movement written with the placeholder code',
  EXISTS (SELECT 1 FROM stock_movements sm JOIN items i ON i.id = sm.item_id WHERE i.nickname='SS Bolt 10' AND sm.item_code = i.code AND sm.qty = 4));

-- 2. later import WITH Code / Name / Category matched by nickname (update by item_id) fills them
\set B2 '''bbbbbbbb-0000-0000-0000-000000000002'''
SELECT pg_temp.q_user(:AD, format($q$SELECT public.item_import_stage(%L, '{}', %L)::text$q$, :B2,
  (SELECT jsonb_build_array(jsonb_build_object('row_no',1,'action','update','item_id',id,
     'changes','{"code":"SSB-10","name":"SS Bolt 10 mm","category":"Fasteners"}'::jsonb)) FROM items WHERE nickname='SS Bolt 10')::text));
SELECT pg_temp.chk('fill commit ok',
  pg_temp.q_user(:AD, format($q$SELECT public.item_import_commit(%L)->>'updated'$q$, :B2)) = '1');
SELECT pg_temp.chk('placeholder replaced by the real code + name + category',
  (SELECT code='SSB-10' AND name='SS Bolt 10 mm' AND category='Fasteners' FROM items WHERE nickname='SS Bolt 10'));

-- 3. a real code never changes by import
\set B3 '''bbbbbbbb-0000-0000-0000-000000000003'''
SELECT pg_temp.q_user(:AD, format($q$SELECT public.item_import_stage(%L, '{}', %L)::text$q$, :B3,
  (SELECT jsonb_build_array(jsonb_build_object('row_no',1,'action','update','item_id',id,'changes','{"code":"XX-1"}'::jsonb)) FROM items WHERE code='REAL-1')::text));
SELECT pg_temp.chk('code change on a real code refused',
  pg_temp.q_user(:AD, format($q$SELECT public.item_import_commit(%L)::text$q$, :B3)) LIKE 'ERR 22023%code%');
SELECT pg_temp.chk('REAL-1 unchanged', EXISTS (SELECT 1 FROM items WHERE code='REAL-1'));

-- 4. an empty code and a duplicate code are refused, nothing applied
\set B4 '''bbbbbbbb-0000-0000-0000-000000000004'''
SELECT pg_temp.q_user(:AD, format($q$SELECT public.item_import_stage(%L, '{}', %L)::text$q$, :B4,
  (SELECT jsonb_build_array(jsonb_build_object('row_no',1,'action','update','item_id',id,'changes','{"code":"  "}'::jsonb)) FROM items WHERE nickname='Washer 8')::text));
SELECT pg_temp.chk('empty code refused', pg_temp.q_user(:AD, format($q$SELECT public.item_import_commit(%L)::text$q$, :B4)) LIKE 'ERR 22023%');
\set B5 '''bbbbbbbb-0000-0000-0000-000000000005'''
SELECT pg_temp.q_user(:AD, format($q$SELECT public.item_import_stage(%L, '{}', %L)::text$q$, :B5,
  (SELECT jsonb_build_array(jsonb_build_object('row_no',1,'action','update','item_id',id,'changes','{"code":"REAL-1"}'::jsonb)) FROM items WHERE nickname='Washer 8')::text));
SELECT pg_temp.chk('duplicate code refused (unique)', pg_temp.q_user(:AD, format($q$SELECT public.item_import_commit(%L)::text$q$, :B5)) LIKE 'ERR 23505%');
SELECT pg_temp.chk('Washer 8 still has its placeholder', (SELECT code ~ '^NC-' FROM items WHERE nickname='Washer 8'));

-- 5. undo of the fill puts the placeholder back (code restored from previous)
SELECT pg_temp.chk('undo fill ok', pg_temp.q_user(:AD, format($q$SELECT public.item_import_undo(%L)->>'success'$q$, :B2)) = 'true');
SELECT pg_temp.chk('undo restored placeholder code, nickname name and Uncategorised',
  (SELECT code ~ '^NC-[0-9A-Z]{10}$' AND name='SS Bolt 10' AND category='Uncategorised' FROM items WHERE nickname='SS Bolt 10'));

SELECT CASE WHEN bool_and(ok) THEN 'ALL PASSED (' || count(*) || ')' ELSE 'FAILED: ' || string_agg(name, ' | ') FILTER (WHERE NOT ok) END FROM t_results;
