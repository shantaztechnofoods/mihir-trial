-- ════════════════════════════════════════════════════════════════════════════
-- 126 — Item import: no guessed fields; "No code yet" placeholder code; later import fills the real code
-- ════════════════════════════════════════════════════════════════════════════
-- Owner, chat 2027-01-02 16:27 / 16:36 ("अरे कोड अभी कंपलसरी नहीं है, ऐसा कर दो यार, क्योंकि कोड मैं बाद में बना लूंगा
-- या इंपोर्ट भी कर लूंगा मेरी मर्जी हुई तो"): a file with only Nickname + Stock must not turn every nickname into the
-- item code, the name and category "Mechanical". Code is not compulsory; nickname and code are different things;
-- never guess a field.
--
-- items.code stays NOT NULL UNIQUE (stock_movements.item_code, BOM, PO lines … key on it) — no column change.
-- A new item imported without a code gets an internal placeholder 'NC-' + 10 characters (0-9 A-Z), which the app
-- shows as "No code yet" and exports as an empty Code cell. Placeholder pattern: ^NC-[0-9A-Z]{10}$.
--
-- CREATE OR REPLACE of two functions of 122 (nothing else changes; no table, policy, trigger or row is changed):
-- 1. item_import_commit — new items: code = file code else a placeholder (never the nickname); category = file
--    category else 'Uncategorised' (never 'Mechanical'); name = file name else the nickname (NOT NULL column).
--    Existing items: 'code' is accepted ONLY when the item's current code is a placeholder (a real code is still
--    never changed by an import) and never empty; unique clash → the whole import is refused (unique_violation).
--    The previous / applied values include 'code', so undo and the "changed after import" check cover it.
--    Like an Item Master code edit today, only items.code changes; rows already written (stock_movements,
--    item_history, audit) keep the code they were written with.
-- 2. item_import_undo — also restores 'code' from previous (a filled placeholder goes back to the placeholder).
-- The app (itemSheetIO.js toRpcRows) already sends the placeholder, 'Uncategorised' and the name for new items,
-- so creating works with 122 alone; filling a code later on an existing item needs this file.
-- Rollback (documentation only, never run): 126_item_import_no_guess_rollback.sql (re-create the 122 versions).
-- Tests: tests/db/126_item_import_no_guess_tests.sql, tests/itemSheetIO.test.mjs
-- ════════════════════════════════════════════════════════════════════════════
BEGIN;

-- ── commit ───────────────────────────────────────────────────────────────────
CREATE OR REPLACE FUNCTION public.item_import_commit(p_batch_id uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $fn$
DECLARE
  v_uid   uuid := auth.uid();
  v_name  text;
  v_b     public.item_import_batches%ROWTYPE;
  v_bad   text;
  v_new   int := 0;
  v_upd   int := 0;
  v_stock int := 0;
  v_ref   text := 'IMPORT-' || left(p_batch_id::text, 8);
  v_fields constant text[] := ARRAY['nickname','name','code','unit','category','min_stock','reorder_level','max_stock',
                                    'location','is_critical','last_purchase_rate','default_purchase_rate','gst_rate','stock'];
BEGIN
  IF NOT public.item_import_is_admin() THEN
    RAISE EXCEPTION 'Only Super Admin or Admin can import items' USING ERRCODE = '42501';
  END IF;
  SELECT * INTO v_b FROM public.item_import_batches WHERE id = p_batch_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Import batch not found' USING ERRCODE = 'no_data_found'; END IF;
  IF v_b.status = 'applied' THEN
    RETURN jsonb_build_object('success', true, 'already', true, 'created', v_b.created_count, 'updated', v_b.updated_count, 'stock', v_b.stock_count);
  END IF;
  IF v_b.status <> 'staged' OR v_b.created_by IS DISTINCT FROM v_uid THEN
    RAISE EXCEPTION 'This import batch cannot be applied' USING ERRCODE = '42501';
  END IF;
  SELECT coalesce(nullif(btrim(full_name), ''), username::text) INTO v_name FROM public.users WHERE id = v_uid;

  -- Only known fields; stock / numbers never negative. Code: on a new item, or (126) on an existing item whose code
  -- is still the "No code yet" placeholder — a real code never changes through an import. An empty code is refused.
  SELECT string_agg(DISTINCT k, ', ') INTO v_bad
    FROM public.item_import_batch_rows r, jsonb_object_keys(r.changes) k
   WHERE r.batch_id = p_batch_id
     AND (NOT (k = ANY (v_fields))
          OR (k = 'code' AND btrim(coalesce(r.changes->>'code', '')) = '')
          OR (k = 'code' AND r.action = 'update'
              AND NOT EXISTS (SELECT 1 FROM public.items i WHERE i.id = r.item_id AND i.code ~ '^NC-[0-9A-Z]{10}$')));
  IF v_bad IS NOT NULL THEN RAISE EXCEPTION 'Import refused: field(s) not allowed: %', v_bad USING ERRCODE = '22023'; END IF;
  -- numbers: any JSON type (number or text) must read as a number >= 0; GST 0–100 (the items check allows 0/5/12/18/28)
  IF EXISTS (SELECT 1 FROM public.item_import_batch_rows r, jsonb_each(r.changes) e
              WHERE r.batch_id = p_batch_id
                AND e.key IN ('stock','min_stock','reorder_level','max_stock','last_purchase_rate','default_purchase_rate','gst_rate')
                AND jsonb_typeof(e.value) <> 'null'
                AND CASE WHEN (e.value #>> '{}') ~ '^\s*-?[0-9]+(\.[0-9]+)?\s*$'
                         THEN (e.value #>> '{}')::numeric < 0 OR (e.key = 'gst_rate' AND (e.value #>> '{}')::numeric > 100)
                         ELSE true END) THEN
    RAISE EXCEPTION 'Import refused: a stock or number is not a number of 0 or more (GST 0-100)' USING ERRCODE = '22023';
  END IF;
  IF EXISTS (SELECT 1 FROM public.item_import_batch_rows WHERE batch_id = p_batch_id AND action = 'update'
              AND changes ? 'stock' AND expected_stock IS NULL) THEN
    RAISE EXCEPTION 'Import refused: a stock change has no preview stock to check against' USING ERRCODE = '22023';
  END IF;
  IF EXISTS (SELECT 1 FROM public.item_import_batch_rows WHERE batch_id = p_batch_id AND action = 'create'
              AND public.item_nickname_norm(changes->>'nickname') IS NULL) THEN
    RAISE EXCEPTION 'Import refused: a new item has no nickname' USING ERRCODE = '22023';
  END IF;
  IF EXISTS (SELECT 1 FROM public.item_import_batch_rows WHERE batch_id = p_batch_id AND action = 'update'
              GROUP BY item_id HAVING count(*) > 1 OR item_id IS NULL) THEN
    RAISE EXCEPTION 'Import refused: the same item appears twice' USING ERRCODE = '22023';
  END IF;

  -- Lock every item the batch updates, then the stale guard (compare-and-set on stock).
  PERFORM 1 FROM public.items i JOIN public.item_import_batch_rows r ON r.item_id = i.id
   WHERE r.batch_id = p_batch_id AND r.action = 'update' ORDER BY i.id FOR UPDATE OF i;
  IF EXISTS (SELECT 1 FROM public.item_import_batch_rows r WHERE r.batch_id = p_batch_id AND r.action = 'update'
              AND NOT EXISTS (SELECT 1 FROM public.items i WHERE i.id = r.item_id)) THEN
    RAISE EXCEPTION 'Import refused: an item in the file no longer exists — read the file again' USING ERRCODE = 'no_data_found';
  END IF;
  SELECT string_agg(coalesce(i.nickname, i.name) || ' (' || r.expected_stock || ' → now ' || i.stock || ')', '; ') INTO v_bad
    FROM public.item_import_batch_rows r JOIN public.items i ON i.id = r.item_id
   WHERE r.batch_id = p_batch_id AND r.action = 'update' AND r.changes ? 'stock'
     AND r.expected_stock IS NOT NULL AND i.stock IS DISTINCT FROM r.expected_stock;
  IF v_bad IS NOT NULL THEN
    RAISE EXCEPTION 'STALE: stock changed in the ERP after the preview — nothing was applied: %', left(v_bad, 800) USING ERRCODE = '40001';
  END IF;

  -- previous values + the stock label, before anything changes
  UPDATE public.item_import_batch_rows r
     SET previous = (SELECT jsonb_object_agg(k, to_jsonb(i) -> k) FROM jsonb_object_keys(r.changes) k),
         stock_label = CASE WHEN r.changes ? 'stock' THEN
                         CASE WHEN EXISTS (SELECT 1 FROM public.stock_movements sm WHERE sm.item_code = i.code)
                              THEN 'Stock correction (import)' ELSE 'Opening stock' END END
    FROM public.items i
   WHERE r.batch_id = p_batch_id AND r.action = 'update' AND i.id = r.item_id;

  PERFORM set_config('app.stock_rpc', 'on', true);
  PERFORM set_config('app.stock_rpc_caller', 'on', true);

  UPDATE public.items i SET
    nickname  = CASE WHEN r.changes ? 'nickname' THEN nullif(btrim(r.changes->>'nickname'), '') ELSE i.nickname END,
    code      = CASE WHEN r.changes ? 'code' AND i.code ~ '^NC-[0-9A-Z]{10}$' THEN btrim(r.changes->>'code') ELSE i.code END,
    name      = CASE WHEN r.changes ? 'name' AND btrim(coalesce(r.changes->>'name','')) <> '' THEN btrim(r.changes->>'name') ELSE i.name END,
    unit      = CASE WHEN r.changes ? 'unit' THEN nullif(btrim(r.changes->>'unit'), '') ELSE i.unit END,
    category  = CASE WHEN r.changes ? 'category' AND btrim(coalesce(r.changes->>'category','')) <> '' THEN btrim(r.changes->>'category') ELSE i.category END,
    min_stock = CASE WHEN r.changes ? 'min_stock' THEN (r.changes->>'min_stock')::numeric ELSE i.min_stock END,
    reorder_level = CASE WHEN r.changes ? 'reorder_level' THEN (r.changes->>'reorder_level')::numeric ELSE i.reorder_level END,
    max_stock = CASE WHEN r.changes ? 'max_stock' THEN (r.changes->>'max_stock')::numeric ELSE i.max_stock END,
    location  = CASE WHEN r.changes ? 'location' THEN r.changes->>'location' ELSE i.location END,
    is_critical = CASE WHEN r.changes ? 'is_critical' THEN (r.changes->>'is_critical')::boolean ELSE i.is_critical END,
    last_purchase_rate = CASE WHEN r.changes ? 'last_purchase_rate' THEN (r.changes->>'last_purchase_rate')::numeric ELSE i.last_purchase_rate END,
    default_purchase_rate = CASE WHEN r.changes ? 'default_purchase_rate' THEN (r.changes->>'default_purchase_rate')::numeric ELSE i.default_purchase_rate END,
    gst_rate  = CASE WHEN r.changes ? 'gst_rate' THEN (r.changes->>'gst_rate')::numeric ELSE i.gst_rate END,
    stock     = CASE WHEN r.changes ? 'stock' THEN (r.changes->>'stock')::numeric ELSE i.stock END,
    trend     = CASE WHEN r.changes ? 'stock' THEN
                  (SELECT coalesce(jsonb_agg(v ORDER BY o), '[]'::jsonb) FROM (
                     SELECT v, o FROM jsonb_array_elements(coalesce(i.trend, '[]'::jsonb) || jsonb_build_array((r.changes->>'stock')::numeric))
                       WITH ORDINALITY t(v, o) ORDER BY o DESC LIMIT 5) last5)
                ELSE i.trend END,
    status    = CASE WHEN r.changes ? 'stock' OR r.changes ? 'min_stock' THEN
                  (SELECT CASE WHEN s <= 0 THEN 'critical' WHEN s <= m AND s / GREATEST(1, m) < 0.15 THEN 'critical'
                               WHEN s <= m THEN 'warning' ELSE 'safe' END
                     FROM (SELECT CASE WHEN r.changes ? 'stock' THEN (r.changes->>'stock')::numeric ELSE i.stock END AS s,
                                  coalesce(CASE WHEN r.changes ? 'min_stock' THEN (r.changes->>'min_stock')::numeric ELSE i.min_stock END, 0) AS m) x)
                ELSE i.status END
    FROM public.item_import_batch_rows r
   WHERE r.batch_id = p_batch_id AND r.action = 'update' AND i.id = r.item_id;
  GET DIAGNOSTICS v_upd = ROW_COUNT;

  -- new items (126, owner 2027-01-02 16:36): code = the file's code, else a "No code yet" placeholder NC-<10>
  -- (never the nickname); category = the file's category, else 'Uncategorised' (never a guessed 'Mechanical');
  -- name = the file's name, else the nickname (items.name is NOT NULL; a later import with a Name column replaces it).
  WITH ins AS (
    INSERT INTO public.items (code, nickname, name, category, unit, stock, min_stock, reorder_level, max_stock, location,
                              is_critical, last_purchase_rate, default_purchase_rate, gst_rate, status, trend, vendor_links)
    SELECT coalesce(nullif(btrim(r.changes->>'code'), ''), 'NC-' || upper(left(md5(gen_random_uuid()::text || r.row_no::text), 10))),
           nullif(btrim(r.changes->>'nickname'), ''),
           coalesce(nullif(btrim(r.changes->>'name'), ''), btrim(r.changes->>'nickname')),
           coalesce(nullif(btrim(r.changes->>'category'), ''), 'Uncategorised'),
           nullif(btrim(coalesce(r.changes->>'unit', '')), ''),
           coalesce((r.changes->>'stock')::numeric, 0),
           coalesce((r.changes->>'min_stock')::numeric, 0),
           coalesce((r.changes->>'reorder_level')::numeric, 0),
           (r.changes->>'max_stock')::numeric,
           coalesce(r.changes->>'location', ''),
           coalesce((r.changes->>'is_critical')::boolean, false),
           coalesce((r.changes->>'last_purchase_rate')::numeric, 0),
           (r.changes->>'default_purchase_rate')::numeric,
           (r.changes->>'gst_rate')::numeric,
           (SELECT CASE WHEN s <= 0 THEN 'critical' WHEN s <= m AND s / GREATEST(1, m) < 0.15 THEN 'critical'
                        WHEN s <= m THEN 'warning' ELSE 'safe' END
              FROM (SELECT coalesce((r.changes->>'stock')::numeric, 0) s, coalesce((r.changes->>'min_stock')::numeric, 0) m) x),
           jsonb_build_array(coalesce((r.changes->>'stock')::numeric, 0)),
           '[]'::jsonb
      FROM public.item_import_batch_rows r
     WHERE r.batch_id = p_batch_id AND r.action = 'create'
     ORDER BY r.row_no
    RETURNING id, code, nickname
  )
  UPDATE public.item_import_batch_rows r SET item_id = ins.id, item_code = ins.code,
         previous = jsonb_build_object('_created', true),
         stock_label = CASE WHEN coalesce((r.changes->>'stock')::numeric, 0) <> 0 THEN 'Opening stock' END
    FROM ins
   WHERE r.batch_id = p_batch_id AND r.action = 'create'
     AND public.item_nickname_norm(r.changes->>'nickname') = public.item_nickname_norm(ins.nickname);
  GET DIAGNOSTICS v_new = ROW_COUNT;

  -- values as written (undo compares against these)
  UPDATE public.item_import_batch_rows r
     SET applied = (SELECT jsonb_object_agg(k, to_jsonb(i) -> k) FROM unnest(v_fields) k
                     WHERE r.changes ? k OR (r.action = 'create' AND k IN ('stock', 'nickname'))),
         item_code = i.code
    FROM public.items i
   WHERE r.batch_id = p_batch_id AND i.id = r.item_id;

  -- stock history: movement + item_history + audit row per stock change
  CREATE TEMP TABLE IF NOT EXISTS t_item_import_stock (item_id uuid, code text, name text, nickname text, category text,
                                                      before numeric, after numeric, label text) ON COMMIT DROP;
  TRUNCATE t_item_import_stock;
  INSERT INTO t_item_import_stock
  SELECT i.id, i.code, i.name, i.nickname, i.category,
         CASE WHEN r.action = 'create' THEN 0 ELSE (r.previous->>'stock')::numeric END, i.stock, r.stock_label
    FROM public.item_import_batch_rows r JOIN public.items i ON i.id = r.item_id
   WHERE r.batch_id = p_batch_id AND r.stock_label IS NOT NULL
     AND i.stock IS DISTINCT FROM CASE WHEN r.action = 'create' THEN 0 ELSE (r.previous->>'stock')::numeric END;
  GET DIAGNOSTICS v_stock = ROW_COUNT;

  INSERT INTO public.stock_movements (item_id, item_code, item_name, movement_type, qty, before_stock, after_stock,
                                      reference_type, reference_id, notes, created_by, created_by_name)
  SELECT item_id, code, name, 'manual_adjustment', after - before, before, after, 'item_import', v_ref, label, v_uid, v_name
    FROM t_item_import_stock;
  INSERT INTO public.item_history (item_id, item_code, item_name, category, event_type, quantity_change,
                                   stock_before, stock_after, reference_number, notes, created_by, created_by_name)
  SELECT item_id, code, name, category, label, after - before, before, after, v_ref, label || ' — ' || coalesce(v_b.file_name, ''), v_uid, v_name
    FROM t_item_import_stock;
  INSERT INTO public.audit_log (ts, user_id, user_name, type, module, action, ref, item_code, item_name, qty, old_value, new_value, details)
  SELECT now(), v_uid, coalesce(v_name, 'Unknown user'), 'stock_import_correction', 'Inventory',
         label || ': ' || coalesce(nickname, name) || ' ' || before || ' → ' || after,
         v_ref, code, name, after - before, jsonb_build_object('stock', before), jsonb_build_object('stock', after),
         jsonb_build_object('batchId', p_batch_id, 'label', label, 'nickname', nickname)
    FROM t_item_import_stock;

  UPDATE public.item_import_batches SET status = 'applied', applied_at = now(),
         created_count = v_new, updated_count = v_upd, stock_count = v_stock
   WHERE id = p_batch_id;
  INSERT INTO public.audit_log (ts, user_id, user_name, type, module, action, ref, qty, details)
  VALUES (now(), v_uid, coalesce(v_name, 'Unknown user'), 'item_import_applied', 'Inventory',
          'Item import applied: ' || v_new || ' new · ' || v_upd || ' updated · ' || v_stock || ' stock changes'
            || CASE WHEN coalesce(v_b.file_name, '') <> '' THEN ' (' || v_b.file_name || ')' ELSE '' END,
          v_ref, v_new + v_upd,
          jsonb_build_object('batchId', p_batch_id, 'created', v_new, 'updated', v_upd, 'stockChanges', v_stock,
                             'fileName', v_b.file_name, 'matchKey', v_b.match_key));
  RETURN jsonb_build_object('success', true, 'created', v_new, 'updated', v_upd, 'stock', v_stock, 'ref', v_ref);
EXCEPTION WHEN unique_violation THEN
  RAISE EXCEPTION 'Import refused — nothing was applied: a nickname or code is already used by another item (%)', SQLERRM USING ERRCODE = '23505';
END $fn$;
REVOKE ALL ON FUNCTION public.item_import_commit(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.item_import_commit(uuid) TO authenticated, service_role;

-- ── undo ─────────────────────────────────────────────────────────────────────
CREATE OR REPLACE FUNCTION public.item_import_undo(p_batch_id uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $fn$
DECLARE
  v_uid   uuid := auth.uid();
  v_name  text;
  v_b     public.item_import_batches%ROWTYPE;
  v_bad   text;
  v_ref   text := 'IMPORT-UNDO-' || left(p_batch_id::text, 8);
  v_upd   int := 0;
  v_arch  int := 0;
  v_stock int := 0;
BEGIN
  IF NOT public.item_import_is_admin() THEN
    RAISE EXCEPTION 'Only Super Admin or Admin can undo an import' USING ERRCODE = '42501';
  END IF;
  SELECT * INTO v_b FROM public.item_import_batches WHERE id = p_batch_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Import batch not found' USING ERRCODE = 'no_data_found'; END IF;
  IF v_b.status = 'undone' THEN RETURN jsonb_build_object('success', true, 'already', true); END IF;
  IF v_b.status <> 'applied' THEN RAISE EXCEPTION 'Only an applied import can be undone' USING ERRCODE = '22023'; END IF;
  IF v_b.applied_at < now() - interval '24 hours' THEN
    RAISE EXCEPTION 'Undo is possible only within 24 hours of the import' USING ERRCODE = '22023';
  END IF;
  SELECT coalesce(nullif(btrim(full_name), ''), username::text) INTO v_name FROM public.users WHERE id = v_uid;

  PERFORM 1 FROM public.items i JOIN public.item_import_batch_rows r ON r.item_id = i.id
   WHERE r.batch_id = p_batch_id ORDER BY i.id FOR UPDATE OF i;

  -- refuse when anything the import wrote was changed afterwards
  SELECT string_agg(DISTINCT coalesce(i.nickname, i.name) || ' [' || k || ']', ', ') INTO v_bad
    FROM public.item_import_batch_rows r JOIN public.items i ON i.id = r.item_id, jsonb_object_keys(coalesce(r.applied, '{}'::jsonb)) k
   WHERE r.batch_id = p_batch_id AND (to_jsonb(i) -> k) IS DISTINCT FROM (r.applied -> k);
  IF v_bad IS NOT NULL THEN
    RAISE EXCEPTION 'CHANGED: these items changed after the import, so nothing was undone: %', left(v_bad, 800) USING ERRCODE = '40001';
  END IF;

  CREATE TEMP TABLE IF NOT EXISTS t_item_import_undo (item_id uuid, code text, name text, nickname text, category text,
                                                     before numeric, after numeric) ON COMMIT DROP;
  TRUNCATE t_item_import_undo;
  INSERT INTO t_item_import_undo
  SELECT i.id, i.code, i.name, i.nickname, i.category, i.stock, (r.previous->>'stock')::numeric
    FROM public.item_import_batch_rows r JOIN public.items i ON i.id = r.item_id
   WHERE r.batch_id = p_batch_id AND r.action = 'update' AND r.previous ? 'stock'
     AND i.stock IS DISTINCT FROM (r.previous->>'stock')::numeric;
  GET DIAGNOSTICS v_stock = ROW_COUNT;

  PERFORM set_config('app.stock_rpc', 'on', true);
  PERFORM set_config('app.stock_rpc_caller', 'on', true);

  UPDATE public.items i SET
    nickname  = CASE WHEN r.previous ? 'nickname' THEN r.previous->>'nickname' ELSE i.nickname END,
    code      = CASE WHEN r.previous ? 'code' THEN r.previous->>'code' ELSE i.code END,
    name      = CASE WHEN r.previous ? 'name' THEN r.previous->>'name' ELSE i.name END,
    unit      = CASE WHEN r.previous ? 'unit' THEN r.previous->>'unit' ELSE i.unit END,
    category  = CASE WHEN r.previous ? 'category' THEN r.previous->>'category' ELSE i.category END,
    min_stock = CASE WHEN r.previous ? 'min_stock' THEN (r.previous->>'min_stock')::numeric ELSE i.min_stock END,
    reorder_level = CASE WHEN r.previous ? 'reorder_level' THEN (r.previous->>'reorder_level')::numeric ELSE i.reorder_level END,
    max_stock = CASE WHEN r.previous ? 'max_stock' THEN (r.previous->>'max_stock')::numeric ELSE i.max_stock END,
    location  = CASE WHEN r.previous ? 'location' THEN r.previous->>'location' ELSE i.location END,
    is_critical = CASE WHEN r.previous ? 'is_critical' THEN (r.previous->>'is_critical')::boolean ELSE i.is_critical END,
    last_purchase_rate = CASE WHEN r.previous ? 'last_purchase_rate' THEN (r.previous->>'last_purchase_rate')::numeric ELSE i.last_purchase_rate END,
    default_purchase_rate = CASE WHEN r.previous ? 'default_purchase_rate' THEN (r.previous->>'default_purchase_rate')::numeric ELSE i.default_purchase_rate END,
    gst_rate  = CASE WHEN r.previous ? 'gst_rate' THEN (r.previous->>'gst_rate')::numeric ELSE i.gst_rate END,
    stock     = CASE WHEN r.previous ? 'stock' THEN (r.previous->>'stock')::numeric ELSE i.stock END,
    trend     = CASE WHEN r.previous ? 'stock' AND i.stock IS DISTINCT FROM (r.previous->>'stock')::numeric THEN
                  (SELECT coalesce(jsonb_agg(v ORDER BY o), '[]'::jsonb) FROM (
                     SELECT v, o FROM jsonb_array_elements(coalesce(i.trend, '[]'::jsonb) || jsonb_build_array((r.previous->>'stock')::numeric))
                       WITH ORDINALITY t(v, o) ORDER BY o DESC LIMIT 5) last5)
                ELSE i.trend END,
    status    = CASE WHEN r.previous ? 'stock' OR r.previous ? 'min_stock' THEN
                  (SELECT CASE WHEN s <= 0 THEN 'critical' WHEN s <= m AND s / GREATEST(1, m) < 0.15 THEN 'critical'
                               WHEN s <= m THEN 'warning' ELSE 'safe' END
                     FROM (SELECT CASE WHEN r.previous ? 'stock' THEN (r.previous->>'stock')::numeric ELSE i.stock END AS s,
                                  coalesce(CASE WHEN r.previous ? 'min_stock' THEN (r.previous->>'min_stock')::numeric ELSE i.min_stock END, 0) AS m) x)
                ELSE i.status END
    FROM public.item_import_batch_rows r
   WHERE r.batch_id = p_batch_id AND r.action = 'update' AND i.id = r.item_id;
  GET DIAGNOSTICS v_upd = ROW_COUNT;

  -- created items: archived (restorable), nickname cleared so it can be used again; never deleted. Their stock goes
  -- back to 0 through a reversing movement + history row, so totals and history agree.
  CREATE TEMP TABLE IF NOT EXISTS t_item_import_undo_new (item_id uuid, code text, name text, category text, before numeric) ON COMMIT DROP;
  TRUNCATE t_item_import_undo_new;
  INSERT INTO t_item_import_undo_new
  SELECT i.id, i.code, i.name, i.category, coalesce(i.stock, 0)
    FROM public.item_import_batch_rows r JOIN public.items i ON i.id = r.item_id
   WHERE r.batch_id = p_batch_id AND r.action = 'create';
  UPDATE public.items i SET is_active = false, deactivated_at = now(), deactivated_by = v_uid, nickname = NULL,
         stock = 0, status = 'critical',
         trend = CASE WHEN coalesce(i.stock, 0) <> 0 THEN
                   (SELECT coalesce(jsonb_agg(v ORDER BY o), '[]'::jsonb) FROM (
                      SELECT v, o FROM jsonb_array_elements(coalesce(i.trend, '[]'::jsonb) || jsonb_build_array(0))
                        WITH ORDINALITY t(v, o) ORDER BY o DESC LIMIT 5) last5)
                 ELSE i.trend END
    FROM public.item_import_batch_rows r
   WHERE r.batch_id = p_batch_id AND r.action = 'create' AND i.id = r.item_id;
  GET DIAGNOSTICS v_arch = ROW_COUNT;
  INSERT INTO public.stock_movements (item_id, item_code, item_name, movement_type, qty, before_stock, after_stock,
                                      reference_type, reference_id, notes, created_by, created_by_name)
  SELECT item_id, code, name, 'manual_adjustment', -before, before, 0, 'item_import_undo', v_ref, 'Import undone (item archived)', v_uid, v_name
    FROM t_item_import_undo_new WHERE before <> 0;
  v_stock := v_stock + (SELECT count(*) FROM t_item_import_undo_new WHERE before <> 0);

  INSERT INTO public.stock_movements (item_id, item_code, item_name, movement_type, qty, before_stock, after_stock,
                                      reference_type, reference_id, notes, created_by, created_by_name)
  SELECT item_id, code, name, 'manual_adjustment', after - before, before, after, 'item_import_undo', v_ref, 'Import undone', v_uid, v_name
    FROM t_item_import_undo;
  INSERT INTO public.item_history (item_id, item_code, item_name, category, event_type, quantity_change,
                                   stock_before, stock_after, reference_number, notes, created_by, created_by_name)
  SELECT item_id, code, name, category, 'Import undone', after - before, before, after, v_ref, 'Import undone', v_uid, v_name
    FROM t_item_import_undo;
  INSERT INTO public.item_history (item_id, item_code, item_name, category, event_type, quantity_change,
                                   stock_before, stock_after, reference_number, notes, created_by, created_by_name)
  SELECT item_id, code, name, category, 'Import undone (item archived)', -before, before, 0, v_ref, 'Import undone', v_uid, v_name
    FROM t_item_import_undo_new;

  UPDATE public.item_import_batches SET status = 'undone', undone_at = now(), undone_by = v_uid WHERE id = p_batch_id;
  INSERT INTO public.audit_log (ts, user_id, user_name, type, module, action, ref, qty, details)
  VALUES (now(), v_uid, coalesce(v_name, 'Unknown user'), 'item_import_undone', 'Inventory',
          'Item import undone: ' || v_upd || ' items restored · ' || v_arch || ' new items archived · ' || v_stock || ' stock changes reversed',
          v_ref, v_upd + v_arch,
          jsonb_build_object('batchId', p_batch_id, 'restored', v_upd, 'archived', v_arch, 'stockReversed', v_stock));
  RETURN jsonb_build_object('success', true, 'restored', v_upd, 'archived', v_arch, 'stock', v_stock);
END $fn$;
REVOKE ALL ON FUNCTION public.item_import_undo(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.item_import_undo(uuid) TO authenticated, service_role;

COMMIT;
