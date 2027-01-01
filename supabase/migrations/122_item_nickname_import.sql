-- ════════════════════════════════════════════════════════════════════════════
-- 122 — Item Nickname + admin sheet import / export with preview, all-or-nothing apply and 24-hour undo
-- ════════════════════════════════════════════════════════════════════════════
-- Owner, chat 2027-01-01 15:16–15:37 ("अब Implementation शुरू करो। पहले सिर्फ TRIAL में पूरा सिस्टम बनाओ"):
--   A. every item gets a Nickname (the name the company uses); unique, case / space-insensitive.
--      items.id (uuid) stays the stable internal id — renaming a nickname never breaks history / BOM / PO
--      (those keep referring to items.code / items.id, which the import never changes on an existing item).
--   G. an import is applied all-or-nothing (one transaction) and can be undone within 24 hours.
--   H. Admin only (role super_admin or Admin), enforced HERE, not only by the buttons.
--
-- 1. items.nickname text NULL (old rows stay NULL) + UNIQUE index on the normalised nickname
--    (lower, trimmed, runs of spaces collapsed) WHERE it is set. Archived rows count too (like items.code).
-- 2. item_import_batches + item_import_batch_rows: one batch per import, one row per item touched, with
--    the values written (changes / applied) and the values before (previous) so undo restores them exactly.
--    RLS ON; SELECT for an active Super Admin / Admin only; NO insert / update / delete policy — every
--    write goes through the functions below.
-- 3. item_import_is_admin()              — true for an active super_admin / Admin caller.
-- 4. item_import_stage(batch, meta, rows) — stores up to 2000 rows per call for a batch the caller owns
--    (the app sends a 5000-row file in 3 calls). Retry-safe: (batch_id,row_no) is unique, a repeated call
--    inserts nothing twice. Nothing on any item changes.
-- 5. item_import_commit(batch)           — ONE transaction, set-based: re-checks the stale-stock guard
--    (the stock each row saw in the preview must still be the stock now, else nothing is applied),
--    locks every target item, captures previous values, updates ONLY the mapped fields, creates the new
--    items, writes stock_movements + item_history ('Opening stock' when the item never had a stock
--    movement, else 'Stock correction (import)') and audit_log rows (stock_import_correction per stock
--    change + one item_import_applied). Idempotent: a batch already applied returns {already:true}.
-- 6. item_import_undo(batch)             — Admin, within 24 hours of apply, ONE transaction: refuses (and
--    changes nothing) when any touched field or stock was changed after the import; otherwise restores
--    every previous value, reverses stock through stock_movements + item_history ('Import undone'), and
--    ARCHIVES (never deletes) the items the import created, clearing their nickname. audit item_import_undone.
-- Additive: one nullable column, one index, two new tables, four new functions. No existing table,
-- policy, trigger or function is changed; no existing row is changed by applying this file.
-- Re-apply note (2027-01-01 review-council #768): only item_import_commit and item_import_undo changed after the first
-- Trial apply (CREATE OR REPLACE — safe to run again): stricter number / GST / expected-stock / nickname checks,
-- items.trend kept like the stock engine, and undo zeroes an archived new item's stock with a movement + history row.
-- Rollback (documentation only, never run): 122_item_nickname_import_rollback.sql
-- Tests: tests/db/122_item_nickname_import_tests.sql, tests/itemSheetIO.test.mjs
-- ════════════════════════════════════════════════════════════════════════════
BEGIN;

ALTER TABLE public.items ADD COLUMN IF NOT EXISTS nickname text;

CREATE OR REPLACE FUNCTION public.item_nickname_norm(p text) RETURNS text
LANGUAGE sql IMMUTABLE PARALLEL SAFE SET search_path = public AS $$
  SELECT nullif(lower(regexp_replace(btrim(coalesce(p, '')), '\s+', ' ', 'g')), '');
$$;

CREATE UNIQUE INDEX IF NOT EXISTS items_nickname_norm_key
  ON public.items (public.item_nickname_norm(nickname))
  WHERE public.item_nickname_norm(nickname) IS NOT NULL;

CREATE TABLE IF NOT EXISTS public.item_import_batches (
  id             uuid PRIMARY KEY,
  created_by     uuid REFERENCES public.users(id) ON DELETE SET NULL,
  created_by_name text,
  created_at     timestamptz NOT NULL DEFAULT now(),
  file_name      text,
  match_key      text NOT NULL DEFAULT 'nickname' CHECK (match_key IN ('nickname', 'name', 'code')),
  status         text NOT NULL DEFAULT 'staged' CHECK (status IN ('staged', 'applied', 'undone')),
  row_count      int NOT NULL DEFAULT 0,
  created_count  int NOT NULL DEFAULT 0,
  updated_count  int NOT NULL DEFAULT 0,
  stock_count    int NOT NULL DEFAULT 0,
  applied_at     timestamptz,
  undone_at      timestamptz,
  undone_by      uuid REFERENCES public.users(id) ON DELETE SET NULL
);
CREATE INDEX IF NOT EXISTS item_import_batches_created_at_idx ON public.item_import_batches (created_at DESC);
CREATE INDEX IF NOT EXISTS item_import_batches_created_by_idx ON public.item_import_batches (created_by);
CREATE INDEX IF NOT EXISTS item_import_batches_undone_by_idx ON public.item_import_batches (undone_by);

CREATE TABLE IF NOT EXISTS public.item_import_batch_rows (
  id             bigserial PRIMARY KEY,
  batch_id       uuid NOT NULL REFERENCES public.item_import_batches(id) ON DELETE CASCADE,
  row_no         int NOT NULL,
  action         text NOT NULL CHECK (action IN ('create', 'update')),
  item_id        uuid,
  item_code      text,
  changes        jsonb NOT NULL DEFAULT '{}'::jsonb,
  expected_stock numeric,
  previous       jsonb,
  applied        jsonb,
  stock_label    text,
  UNIQUE (batch_id, row_no)
);
CREATE INDEX IF NOT EXISTS item_import_batch_rows_item_idx ON public.item_import_batch_rows (item_id);

ALTER TABLE public.item_import_batches    ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.item_import_batch_rows ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.item_import_batches, public.item_import_batch_rows FROM PUBLIC, anon;
REVOKE INSERT, UPDATE, DELETE, TRUNCATE ON public.item_import_batches, public.item_import_batch_rows FROM authenticated;
GRANT SELECT ON public.item_import_batches, public.item_import_batch_rows TO authenticated;
REVOKE ALL ON SEQUENCE public.item_import_batch_rows_id_seq FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.item_import_is_admin() RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT EXISTS (SELECT 1 FROM public.users u
                  WHERE u.id = auth.uid() AND u.status = 'active' AND u.role_key IN ('super_admin', 'Admin'));
$$;
REVOKE ALL ON FUNCTION public.item_import_is_admin() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.item_import_is_admin() TO authenticated, service_role;

DROP POLICY IF EXISTS item_import_batches_admin_read ON public.item_import_batches;
CREATE POLICY item_import_batches_admin_read ON public.item_import_batches
  FOR SELECT TO authenticated USING ((SELECT public.item_import_is_admin()));
DROP POLICY IF EXISTS item_import_batch_rows_admin_read ON public.item_import_batch_rows;
CREATE POLICY item_import_batch_rows_admin_read ON public.item_import_batch_rows
  FOR SELECT TO authenticated USING ((SELECT public.item_import_is_admin()));

-- ── stage ────────────────────────────────────────────────────────────────────
CREATE OR REPLACE FUNCTION public.item_import_stage(p_batch_id uuid, p_meta jsonb, p_rows jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $fn$
DECLARE
  v_uid uuid := auth.uid();
  v_b   public.item_import_batches%ROWTYPE;
  v_n   int;
  v_ins int;
BEGIN
  IF NOT public.item_import_is_admin() THEN
    RAISE EXCEPTION 'Only Super Admin or Admin can import items' USING ERRCODE = '42501';
  END IF;
  IF p_batch_id IS NULL OR p_rows IS NULL OR jsonb_typeof(p_rows) <> 'array' THEN
    RAISE EXCEPTION 'Bad import batch' USING ERRCODE = '22023';
  END IF;
  v_n := jsonb_array_length(p_rows);
  IF v_n > 2000 THEN RAISE EXCEPTION 'At most 2000 rows per call' USING ERRCODE = '22023'; END IF;

  IF EXISTS (SELECT 1 FROM jsonb_array_elements(p_rows) r
              WHERE jsonb_typeof(r) <> 'object' OR coalesce(r->>'action', '') NOT IN ('create', 'update')
                 OR jsonb_typeof(coalesce(r->'changes', '{}'::jsonb)) <> 'object' OR (r->>'row_no') IS NULL) THEN
    RAISE EXCEPTION 'Bad import row' USING ERRCODE = '22023';
  END IF;

  SELECT * INTO v_b FROM public.item_import_batches WHERE id = p_batch_id FOR UPDATE;
  IF NOT FOUND THEN
    INSERT INTO public.item_import_batches (id, created_by, created_by_name, file_name, match_key)
    VALUES (p_batch_id, v_uid,
            (SELECT coalesce(nullif(btrim(full_name), ''), username::text) FROM public.users WHERE id = v_uid),
            left(coalesce(p_meta->>'file_name', ''), 200),
            coalesce(nullif(p_meta->>'match_key', ''), 'nickname'))
    RETURNING * INTO v_b;
  ELSIF v_b.created_by IS DISTINCT FROM v_uid OR v_b.status <> 'staged' THEN
    RAISE EXCEPTION 'This import batch is not open for staging' USING ERRCODE = '42501';
  END IF;

  INSERT INTO public.item_import_batch_rows (batch_id, row_no, action, item_id, item_code, changes, expected_stock)
  SELECT p_batch_id, (r->>'row_no')::int, r->>'action', nullif(r->>'item_id', '')::uuid, nullif(r->>'item_code', ''),
         coalesce(r->'changes', '{}'::jsonb), nullif(r->>'expected_stock', '')::numeric
    FROM jsonb_array_elements(p_rows) r
  ON CONFLICT (batch_id, row_no) DO NOTHING;
  GET DIAGNOSTICS v_ins = ROW_COUNT;

  UPDATE public.item_import_batches SET row_count = (SELECT count(*) FROM public.item_import_batch_rows WHERE batch_id = p_batch_id)
   WHERE id = p_batch_id;
  IF (SELECT row_count FROM public.item_import_batches WHERE id = p_batch_id) > 20000 THEN
    RAISE EXCEPTION 'At most 20000 rows per import' USING ERRCODE = '22023';
  END IF;
  RETURN jsonb_build_object('success', true, 'staged', v_ins);
END $fn$;
REVOKE ALL ON FUNCTION public.item_import_stage(uuid, jsonb, jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.item_import_stage(uuid, jsonb, jsonb) TO authenticated, service_role;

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

  -- Only known fields; code only on a new item; stock / numbers never negative.
  SELECT string_agg(DISTINCT k, ', ') INTO v_bad
    FROM public.item_import_batch_rows r, jsonb_object_keys(r.changes) k
   WHERE r.batch_id = p_batch_id AND (NOT (k = ANY (v_fields)) OR (k = 'code' AND r.action = 'update'));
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

  -- new items (code = the file's code, else the nickname — the import never invents a code)
  WITH ins AS (
    INSERT INTO public.items (code, nickname, name, category, unit, stock, min_stock, reorder_level, max_stock, location,
                              is_critical, last_purchase_rate, default_purchase_rate, gst_rate, status, trend, vendor_links)
    SELECT coalesce(nullif(btrim(r.changes->>'code'), ''), btrim(r.changes->>'nickname')),
           nullif(btrim(r.changes->>'nickname'), ''),
           coalesce(nullif(btrim(r.changes->>'name'), ''), btrim(r.changes->>'nickname')),
           coalesce(nullif(btrim(r.changes->>'category'), ''), 'Mechanical'),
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
