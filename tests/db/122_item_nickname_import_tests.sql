-- Tests for migration 122: item nickname + admin import (stage / commit / undo), owner 2027-01-01 15:16–15:37.
--   ERP_TEST_DB=erp_test bash tests/db/build_local_db.sh 122
--   su postgres -c "psql -q -d erp_test -f tests/db/122_item_nickname_import_tests.sql" 2>&1 | grep -E "FAIL|PASSED|FAILED"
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

\set SA   '''f0000000-0000-0000-0000-000000000001'''
\set AD   '''f0000000-0000-0000-0000-000000000002'''
\set STO  '''f0000000-0000-0000-0000-000000000003'''
\set PUR  '''f0000000-0000-0000-0000-000000000004'''
\set OFF  '''f0000000-0000-0000-0000-000000000005'''
INSERT INTO auth.users (id, email) VALUES (:SA,'sa@t'),(:AD,'ad@t'),(:STO,'sto@t'),(:PUR,'pur@t'),(:OFF,'off@t');
UPDATE public.users SET role_key='super_admin',      status='active'   WHERE id=:SA;
UPDATE public.users SET role_key='Admin',            status='active'   WHERE id=:AD;
UPDATE public.users SET role_key='Store Manager',    status='active'   WHERE id=:STO;
UPDATE public.users SET role_key='Purchase Manager', status='active'   WHERE id=:PUR;
UPDATE public.users SET role_key='Admin',            status='disabled' WHERE id=:OFF;

INSERT INTO public.items (code, name, category, unit, stock, min_stock, status) VALUES
  ('OLD-1', 'Old bolt', 'Mechanical', 'Nos', 10, 5, 'safe'),
  ('OLD-2', 'Old nut',  'Mechanical', NULL,  0,  0, 'critical');
-- OLD-1 already had a stock movement (so a stock change is a correction); OLD-2 never had one (opening stock)
INSERT INTO public.stock_movements (item_id, item_code, item_name, movement_type, qty, before_stock, after_stock)
  SELECT id, code, name, 'manual_adjustment', -1, 11, 10 FROM public.items WHERE code='OLD-1';

SELECT pg_temp.chk('nickname column exists and is nullable (old rows keep NULL)',
  (SELECT is_nullable='YES' FROM information_schema.columns WHERE table_name='items' AND column_name='nickname'));
SELECT pg_temp.chk('normalised nickname: case / spaces', public.item_nickname_norm('  SS   Bolt 10 ') = 'ss bolt 10');
UPDATE public.items SET nickname='Bolt A' WHERE code='OLD-1';
DO $$ BEGIN
  BEGIN UPDATE public.items SET nickname='  bolt   a ' WHERE code='OLD-2';
        PERFORM pg_temp.chk('unique nickname (case/space-insensitive) refused', false);
  EXCEPTION WHEN unique_violation THEN PERFORM pg_temp.chk('unique nickname (case/space-insensitive) refused', true); END;
END $$;

-- permissions
SELECT pg_temp.chk('is_admin: super admin', pg_temp.q_user(:SA, 'SELECT public.item_import_is_admin()::text') = 'true');
SELECT pg_temp.chk('is_admin: Admin',       pg_temp.q_user(:AD, 'SELECT public.item_import_is_admin()::text') = 'true');
SELECT pg_temp.chk('is_admin: store false', pg_temp.q_user(:STO,'SELECT public.item_import_is_admin()::text') = 'false');
SELECT pg_temp.chk('is_admin: disabled Admin false', pg_temp.q_user(:OFF,'SELECT public.item_import_is_admin()::text') = 'false');
SELECT pg_temp.chk('stage refused for Purchase Manager',
  pg_temp.q_user(:PUR, $q$SELECT public.item_import_stage('aaaaaaaa-0000-0000-0000-000000000009', '{}', '[]')::text$q$) LIKE 'ERR 42501%');
SELECT pg_temp.chk('stage refused for store',
  pg_temp.q_user(:STO, $q$SELECT public.item_import_stage('aaaaaaaa-0000-0000-0000-000000000009', '{}', '[]')::text$q$) LIKE 'ERR 42501%');
SELECT pg_temp.chk('stage refused for disabled Admin',
  pg_temp.q_user(:OFF, $q$SELECT public.item_import_stage('aaaaaaaa-0000-0000-0000-000000000009', '{}', '[]')::text$q$) LIKE 'ERR 42501%');
SELECT pg_temp.chk('anon cannot execute stage',
  NOT has_function_privilege('anon', 'public.item_import_stage(uuid,jsonb,jsonb)', 'EXECUTE'));
SELECT pg_temp.chk('authenticated cannot insert batches directly',
  pg_temp.q_user(:AD, $q$INSERT INTO public.item_import_batches (id) VALUES ('aaaaaaaa-0000-0000-0000-000000000008') RETURNING 'x'$q$) LIKE 'ERR%');

-- stage (retry-safe) + commit
\set B1 '''aaaaaaaa-0000-0000-0000-000000000001'''
SELECT pg_temp.chk('stage 3 rows',
  pg_temp.q_user(:AD, format($q$SELECT public.item_import_stage(%L, '{"file_name":"t.xlsx"}', %L)->>'staged'$q$, :B1,
    (SELECT jsonb_build_array(
      jsonb_build_object('row_no',1,'action','update','item_id',(SELECT id FROM items WHERE code='OLD-1'),'changes','{"min_stock":7,"stock":12}'::jsonb,'expected_stock',10),
      jsonb_build_object('row_no',2,'action','update','item_id',(SELECT id FROM items WHERE code='OLD-2'),'changes','{"nickname":"Nut B","stock":4}'::jsonb,'expected_stock',0),
      jsonb_build_object('row_no',3,'action','create','changes','{"nickname":"New C","stock":0}'::jsonb))::text))) = '3');
SELECT pg_temp.chk('stage again (retry) adds nothing',
  pg_temp.q_user(:AD, format($q$SELECT public.item_import_stage(%L, '{}', %L)->>'staged'$q$, :B1,
    '[{"row_no":1,"action":"update","changes":{}}]')) = '0');
SELECT pg_temp.chk('another admin cannot apply my staged batch',
  pg_temp.q_user(:SA, format($q$SELECT public.item_import_commit(%L)::text$q$, :B1)) LIKE 'ERR 42501%');
SELECT pg_temp.chk('commit ok',
  pg_temp.q_user(:AD, format($q$SELECT (public.item_import_commit(%L)->>'created') || '/' || (public.item_import_commit(%L)->>'updated')$q$, :B1, :B1)) IN ('1/2'));
SELECT pg_temp.chk('only mapped fields changed (OLD-1 min 7 stock 12, unit kept)',
  (SELECT min_stock=7 AND stock=12 AND unit='Nos' AND name='Old bolt' AND nickname='Bolt A' FROM items WHERE code='OLD-1'));
SELECT pg_temp.chk('OLD-2 nickname + stock 4, unit still NULL',
  (SELECT nickname='Nut B' AND stock=4 AND unit IS NULL FROM items WHERE code='OLD-2'));
-- since 126 (owner 2027-01-02 16:36): no code in the file → a "No code yet" placeholder, never the nickname
SELECT pg_temp.chk('new item: placeholder code (not the nickname), stock 0, unit NULL, name = nickname, Uncategorised',
  (SELECT stock=0 AND unit IS NULL AND code ~ '^NC-[0-9A-Z]{10}$' AND category='Uncategorised' FROM items WHERE name='New C'));
SELECT pg_temp.chk('history label: correction for OLD-1',
  EXISTS (SELECT 1 FROM item_history WHERE item_code='OLD-1' AND event_type='Stock correction (import)' AND quantity_change=2));
SELECT pg_temp.chk('history label: opening stock for OLD-2',
  EXISTS (SELECT 1 FROM item_history WHERE item_code='OLD-2' AND event_type='Opening stock' AND quantity_change=4));
SELECT pg_temp.chk('stock movements written (2)',
  (SELECT count(*) FROM stock_movements WHERE reference_type='item_import') = 2);
SELECT pg_temp.chk('audit: 2 stock_import_correction + 1 item_import_applied',
  (SELECT count(*) FROM audit_log WHERE type='stock_import_correction') = 2
  AND (SELECT count(*) FROM audit_log WHERE type='item_import_applied') = 1);
SELECT pg_temp.chk('commit again is idempotent (already)',
  pg_temp.q_user(:AD, format($q$SELECT public.item_import_commit(%L)->>'already'$q$, :B1)) = 'true');
SELECT pg_temp.chk('batch readable by admin',
  pg_temp.q_user(:SA, 'SELECT count(*)::text FROM public.item_import_batches') = '1');
SELECT pg_temp.chk('batch NOT readable by store',
  pg_temp.q_user(:STO, 'SELECT count(*)::text FROM public.item_import_batches') = '0');

-- stale guard: the stock moved after the preview → nothing applied
\set B2 '''aaaaaaaa-0000-0000-0000-000000000002'''
SELECT pg_temp.q_user(:AD, format($q$SELECT public.item_import_stage(%L, '{}', %L)::text$q$, :B2,
    (SELECT jsonb_build_array(
      jsonb_build_object('row_no',1,'action','update','item_id',(SELECT id FROM items WHERE code='OLD-2'),'changes','{"min_stock":3}'::jsonb,'expected_stock',4),
      jsonb_build_object('row_no',2,'action','update','item_id',(SELECT id FROM items WHERE code='OLD-1'),'changes','{"stock":20}'::jsonb,'expected_stock',11))::text)));
SELECT pg_temp.chk('stale stock refuses the whole batch',
  pg_temp.q_user(:AD, format($q$SELECT public.item_import_commit(%L)::text$q$, :B2)) LIKE 'ERR 40001%STALE%');
SELECT pg_temp.chk('stale: nothing half-applied (OLD-2 min still 0)', (SELECT min_stock=0 FROM items WHERE code='OLD-2'));

-- duplicate nickname in a create → whole batch refused
\set B3 '''aaaaaaaa-0000-0000-0000-000000000003'''
SELECT pg_temp.q_user(:AD, format($q$SELECT public.item_import_stage(%L, '{}', %L)::text$q$, :B3,
    (SELECT jsonb_build_array(
      jsonb_build_object('row_no',1,'action','update','item_id',(SELECT id FROM items WHERE code='OLD-2'),'changes','{"min_stock":9}'::jsonb),
      jsonb_build_object('row_no',2,'action','create','changes','{"nickname":"bolt  a","stock":1}'::jsonb))::text)));
SELECT pg_temp.chk('duplicate nickname refuses all',
  pg_temp.q_user(:AD, format($q$SELECT public.item_import_commit(%L)::text$q$, :B3)) LIKE 'ERR 23505%');
SELECT pg_temp.chk('duplicate: OLD-2 min unchanged', (SELECT min_stock=0 FROM items WHERE code='OLD-2'));
-- code on an update refused
\set B4 '''aaaaaaaa-0000-0000-0000-000000000004'''
SELECT pg_temp.q_user(:AD, format($q$SELECT public.item_import_stage(%L, '{}', %L)::text$q$, :B4,
    (SELECT jsonb_build_array(jsonb_build_object('row_no',1,'action','update','item_id',(SELECT id FROM items WHERE code='OLD-2'),'changes','{"code":"X"}'::jsonb))::text)));
SELECT pg_temp.chk('code change on existing item refused',
  pg_temp.q_user(:AD, format($q$SELECT public.item_import_commit(%L)::text$q$, :B4)) LIKE 'ERR 22023%');
\set B5 '''aaaaaaaa-0000-0000-0000-000000000005'''
SELECT pg_temp.q_user(:AD, format($q$SELECT public.item_import_stage(%L, '{}', %L)::text$q$, :B5,
    (SELECT jsonb_build_array(jsonb_build_object('row_no',1,'action','update','item_id',(SELECT id FROM items WHERE code='OLD-2'),'changes','{"stock":-3}'::jsonb))::text)));
SELECT pg_temp.chk('negative stock refused',
  pg_temp.q_user(:AD, format($q$SELECT public.item_import_commit(%L)::text$q$, :B5)) LIKE 'ERR 22023%');

-- undo
SELECT pg_temp.chk('store cannot undo',
  pg_temp.q_user(:STO, format($q$SELECT public.item_import_undo(%L)::text$q$, :B1)) LIKE 'ERR 42501%');
SELECT pg_temp.chk('undo ok (another admin may undo)',
  pg_temp.q_user(:SA, format($q$SELECT public.item_import_undo(%L)->>'restored'$q$, :B1)) = '2');
SELECT pg_temp.chk('undo restored OLD-1 exactly (min 5, stock 10)',
  (SELECT min_stock=5 AND stock=10 AND status='safe' FROM items WHERE code='OLD-1'));
SELECT pg_temp.chk('undo restored OLD-2 (nickname NULL, stock 0)',
  (SELECT nickname IS NULL AND stock=0 FROM items WHERE code='OLD-2'));
SELECT pg_temp.chk('undo archived (not deleted) the new item, nickname cleared',
  (SELECT is_active=false AND nickname IS NULL FROM items WHERE name='New C'));
SELECT pg_temp.chk('undo wrote reverse stock movements (2)',
  (SELECT count(*) FROM stock_movements WHERE reference_type='item_import_undo') = 2);
SELECT pg_temp.chk('audit item_import_undone', EXISTS (SELECT 1 FROM audit_log WHERE type='item_import_undone'));
SELECT pg_temp.chk('undo again: already',
  pg_temp.q_user(:AD, format($q$SELECT public.item_import_undo(%L)->>'already'$q$, :B1)) = 'true');

-- undo refused when the item changed after the import
\set B6 '''aaaaaaaa-0000-0000-0000-000000000006'''
SELECT pg_temp.q_user(:AD, format($q$SELECT public.item_import_stage(%L, '{}', %L)::text$q$, :B6,
    (SELECT jsonb_build_array(jsonb_build_object('row_no',1,'action','update','item_id',(SELECT id FROM items WHERE code='OLD-1'),'changes','{"min_stock":8}'::jsonb))::text)));
SELECT pg_temp.q_user(:AD, format($q$SELECT public.item_import_commit(%L)::text$q$, :B6));
UPDATE public.items SET min_stock = 9 WHERE code='OLD-1';
SELECT pg_temp.chk('undo refused when changed afterwards (nothing undone)',
  pg_temp.q_user(:AD, format($q$SELECT public.item_import_undo(%L)::text$q$, :B6)) LIKE 'ERR 40001%CHANGED%'
  AND (SELECT min_stock=9 FROM items WHERE code='OLD-1'));
-- 24-hour window
UPDATE public.item_import_batches SET applied_at = now() - interval '25 hours' WHERE id=:B6;
UPDATE public.items SET min_stock = 8 WHERE code='OLD-1';
SELECT pg_temp.chk('undo refused after 24 hours',
  pg_temp.q_user(:AD, format($q$SELECT public.item_import_undo(%L)::text$q$, :B6)) LIKE 'ERR 22023%24 hours%');

-- review-council #768: stricter commit checks, trend, undo of a created item with stock
\set B7 '''aaaaaaaa-0000-0000-0000-000000000007'''
SELECT pg_temp.q_user(:AD, format($q$SELECT public.item_import_stage(%L, '{}', %L)::text$q$, :B7,
    (SELECT jsonb_build_array(jsonb_build_object('row_no',1,'action','update','item_id',(SELECT id FROM items WHERE code='OLD-2'),'changes','{"stock":5}'::jsonb))::text)));
SELECT pg_temp.chk('stock change without expected_stock refused',
  pg_temp.q_user(:AD, format($q$SELECT public.item_import_commit(%L)::text$q$, :B7)) LIKE 'ERR 22023%preview stock%');
\set B8 '''aaaaaaaa-0000-0000-0000-000000000008'''
SELECT pg_temp.q_user(:AD, format($q$SELECT public.item_import_stage(%L, '{}', %L)::text$q$, :B8,
    (SELECT jsonb_build_array(jsonb_build_object('row_no',1,'action','create','changes','{"nickname":"  ","stock":1}'::jsonb))::text)));
SELECT pg_temp.chk('create without nickname refused',
  pg_temp.q_user(:AD, format($q$SELECT public.item_import_commit(%L)::text$q$, :B8)) LIKE 'ERR 22023%no nickname%');
\set B9 '''aaaaaaaa-0000-0000-0000-000000000009'''
SELECT pg_temp.q_user(:AD, format($q$SELECT public.item_import_stage(%L, '{}', %L)::text$q$, :B9,
    (SELECT jsonb_build_array(jsonb_build_object('row_no',1,'action','update','item_id',(SELECT id FROM items WHERE code='OLD-2'),'changes','{"min_stock":"abc"}'::jsonb))::text)));
SELECT pg_temp.chk('text number refused (any JSON type)',
  pg_temp.q_user(:AD, format($q$SELECT public.item_import_commit(%L)::text$q$, :B9)) LIKE 'ERR 22023%not a number%');
\set B10 '''aaaaaaaa-0000-0000-0000-000000000010'''
SELECT pg_temp.q_user(:AD, format($q$SELECT public.item_import_stage(%L, '{}', %L)::text$q$, :B10,
    (SELECT jsonb_build_array(jsonb_build_object('row_no',1,'action','update','item_id',(SELECT id FROM items WHERE code='OLD-2'),'changes','{"gst_rate":150}'::jsonb))::text)));
SELECT pg_temp.chk('GST over 100 refused',
  pg_temp.q_user(:AD, format($q$SELECT public.item_import_commit(%L)::text$q$, :B10)) LIKE 'ERR 22023%');
\set B11 '''aaaaaaaa-0000-0000-0000-000000000011'''
SELECT pg_temp.q_user(:AD, format($q$SELECT public.item_import_stage(%L, '{}', %L)::text$q$, :B11,
    (SELECT jsonb_build_array(
      jsonb_build_object('row_no',1,'action','update','item_id',(SELECT id FROM items WHERE code='OLD-2'),'changes','{"stock":7}'::jsonb,'expected_stock',0),
      jsonb_build_object('row_no',2,'action','create','changes','{"nickname":"New E","stock":6}'::jsonb))::text)));
SELECT pg_temp.chk('commit B11 ok', pg_temp.q_user(:AD, format($q$SELECT public.item_import_commit(%L)->>'stock'$q$, :B11)) = '2');
SELECT pg_temp.chk('trend follows the imported stock (last value 7, at most 5 values)',
  (SELECT (trend->>(jsonb_array_length(trend)-1))::numeric = 7 AND jsonb_array_length(trend) <= 5 FROM items WHERE code='OLD-2'));
SELECT pg_temp.chk('undo B11 ok', pg_temp.q_user(:AD, format($q$SELECT public.item_import_undo(%L)->>'archived'$q$, :B11)) = '1');
SELECT pg_temp.chk('undo: OLD-2 stock back to 0 and trend ends with 0',
  (SELECT stock = 0 AND (trend->>(jsonb_array_length(trend)-1))::numeric = 0 FROM items WHERE code='OLD-2'));
SELECT pg_temp.chk('undo: created item archived with stock 0 and a reversing movement + history row',
  (SELECT stock = 0 AND is_active = false FROM items WHERE name='New E')
  AND EXISTS (SELECT 1 FROM stock_movements WHERE item_code=(SELECT code FROM items WHERE name='New E') AND qty = -6 AND after_stock = 0)
  AND EXISTS (SELECT 1 FROM item_history WHERE item_code=(SELECT code FROM items WHERE name='New E') AND event_type='Import undone (item archived)' AND quantity_change = -6));

SELECT 'PASSED ' || count(*) FILTER (WHERE ok) FROM t_results;
SELECT 'FAILED ' || count(*) FILTER (WHERE NOT ok) FROM t_results;
