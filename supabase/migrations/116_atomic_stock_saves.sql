-- ════════════════════════════════════════════════════════════════════════════
-- 116 — atomic stock saves with a retry key (weak point 1, 21 Dec 2026)
-- ════════════════════════════════════════════════════════════════════════════
-- Owner approval: 2026-12-21 18:36 "सब आप कर दो ... जो भी करना पड़े यार प्लीज"
-- (asked 18:34: database changes for weak points 1, 3 and 4; we stay on Free plan).
--
-- The problem: three flows moved the stock in one request and wrote their
-- register row in a SECOND request:
--   * Inward            record_stock_movement(+qty)       → inward_log row
--   * BOM issue         record_stock_movement(-qty) × N   → outward_log row (+ pending_log shortfall rows)
--   * Pending fulfil    record_stock_movement(-qty)       → pending_log update / delete
-- When the network dropped between the two, the stock had moved but the
-- register did not say why (the app then had to retry / undo by hand). And a
-- stock movement had no retry key: a "Save" pressed again after a lost answer
-- moved the stock a second time.
--
-- The fix (additive only — every existing function, table and policy is
-- unchanged; an app without these functions keeps the old path):
--   * public.stock_save_requests — one row per client key (8–120 chars).
--     Only the functions below read / write it (RLS on, no grants).
--   * inward_save_atomic(p_client_ref, p_item_code, p_qty, p_row)
--   * bom_issue_atomic(p_client_ref, p_moves, p_outward, p_pending)
--   * pending_fulfil_atomic(p_client_ref, p_pending_id, p_qty, p_expected_pending_qty, p_label)
--   Each one runs in ONE transaction: stock movement(s) through the unchanged
--   record_stock_movement() (so its permission check, the 087 increase guard,
--   the 102 sign rule, item_history and the ledger all apply exactly as
--   before) plus the register row(s). Either everything is saved or nothing.
--   The same key again returns the FIRST answer with "duplicate": true and
--   moves nothing. Two tries at the same moment: the second waits on the key
--   row, then returns the first answer (or runs, if the first rolled back).
--   A key belongs to one user and one kind of save; reuse by another user or
--   for another kind is refused (22023).
--   RLS on inward_log / outward_log / pending_log does not apply inside a
--   SECURITY DEFINER function, so each function checks the same permission the
--   insert / update policy checks (has_permission), plus an active account.
--
-- Rollback (documentation only, never run): 116_atomic_stock_saves_rollback.sql
-- Tests: tests/db/116_117_weak_points_tests.sql, tests/atomicStockSaves.test.mjs
-- ════════════════════════════════════════════════════════════════════════════
BEGIN;

CREATE TABLE IF NOT EXISTS public.stock_save_requests (
  client_ref  text        PRIMARY KEY CHECK (length(btrim(client_ref)) BETWEEN 8 AND 120),
  kind        text        NOT NULL CHECK (kind IN ('inward', 'bom_issue', 'pending_fulfil')),
  created_by  uuid        NOT NULL,
  created_at  timestamptz NOT NULL DEFAULT now(),
  result      jsonb       NOT NULL DEFAULT '{}'::jsonb
);
CREATE INDEX IF NOT EXISTS stock_save_requests_created_idx ON public.stock_save_requests (created_at);
COMMENT ON TABLE public.stock_save_requests IS
  '116 — one row per client save key (Inward / BOM issue / Pending fulfil); a retried save returns the first answer instead of moving stock twice. Written only by the *_atomic functions.';
ALTER TABLE public.stock_save_requests ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.stock_save_requests FROM PUBLIC, anon, authenticated;

-- Claim a key. Returns NULL when this call owns the key (go on and save), or
-- the first answer when the key was already saved by this user for this kind.
-- The INSERT waits on a concurrent try with the same key (unique index), so a
-- double tap can never run twice.
CREATE OR REPLACE FUNCTION public.stock_save_claim(p_client_ref text, p_kind text)
RETURNS jsonb
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = public, pg_temp AS $fn$
DECLARE
  v_uid uuid := auth.uid();
  v_ref text := NULLIF(btrim(COALESCE(p_client_ref, '')), '');
  v_req public.stock_save_requests%ROWTYPE;
BEGIN
  IF v_ref IS NULL OR length(v_ref) < 8 OR length(v_ref) > 120 THEN
    RAISE EXCEPTION 'A save key (8-120 characters) is required' USING ERRCODE = '22023';
  END IF;
  INSERT INTO public.stock_save_requests (client_ref, kind, created_by)
  VALUES (v_ref, p_kind, v_uid)
  ON CONFLICT (client_ref) DO NOTHING;
  IF FOUND THEN
    RETURN NULL;
  END IF;
  SELECT * INTO v_req FROM public.stock_save_requests WHERE client_ref = v_ref;
  IF v_req.created_by <> v_uid OR v_req.kind <> p_kind THEN
    RAISE EXCEPTION 'This save key belongs to another save' USING ERRCODE = '22023';
  END IF;
  RETURN v_req.result || jsonb_build_object('duplicate', true);
END $fn$;
REVOKE ALL ON FUNCTION public.stock_save_claim(text, text) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.stock_save_finish(p_client_ref text, p_result jsonb)
RETURNS jsonb
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = public, pg_temp AS $fn$
BEGIN
  UPDATE public.stock_save_requests SET result = p_result WHERE client_ref = btrim(p_client_ref);
  RETURN p_result || jsonb_build_object('duplicate', false);
END $fn$;
REVOKE ALL ON FUNCTION public.stock_save_finish(text, jsonb) FROM PUBLIC, anon, authenticated;

-- ── Inward: stock + inward_log row ─────────────────────────────────────────
-- Same movement the Inward page sent before (purchase_in, reference 'Inward',
-- notes 'Inward'); p_row is the inward_log row the app used to insert
-- (inwardStore toRow shape). item_code and qty always come from the arguments.
CREATE OR REPLACE FUNCTION public.inward_save_atomic(p_client_ref text, p_item_code text, p_qty numeric, p_row jsonb)
RETURNS jsonb
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = public, pg_temp AS $fn$
DECLARE
  v_uid   uuid := auth.uid();
  v_name  text;
  v_prior jsonb;
  v_mv    jsonb;
  v_row   public.inward_log%ROWTYPE;
  v_item  public.items%ROWTYPE;
BEGIN
  IF v_uid IS NULL OR NOT public.is_active_user() THEN
    RAISE EXCEPTION 'Not allowed to save an inward' USING ERRCODE = '42501';
  END IF;
  -- Same rule as the inward_log insert policy.
  IF NOT (public.has_permission('inward', 'submit') OR public.has_permission('pipeline', 'receive')) THEN
    RAISE EXCEPTION 'You do not have permission to save an inward' USING ERRCODE = '42501';
  END IF;
  IF p_qty IS NULL OR p_qty <= 0 THEN
    RAISE EXCEPTION 'Inward quantity must be more than 0' USING ERRCODE = '22023';
  END IF;
  v_prior := public.stock_save_claim(p_client_ref, 'inward');
  IF v_prior IS NOT NULL THEN
    RETURN v_prior;
  END IF;
  SELECT COALESCE(full_name, username) INTO v_name FROM public.users WHERE id = v_uid;
  SELECT * INTO v_item FROM public.items WHERE code = p_item_code;
  v_mv := public.record_stock_movement(p_item_code, 'purchase_in', p_qty, 'Inward', NULL, 'Inward', v_uid, v_name);
  INSERT INTO public.inward_log (event_date, vendor, item_code, item_name, unit, qty, from_po, notes, created_by)
  VALUES (
    COALESCE(NULLIF(p_row ->> 'event_date', '')::date, current_date),
    NULLIF(p_row ->> 'vendor', ''),
    p_item_code,
    COALESCE(NULLIF(p_row ->> 'item_name', ''), v_item.name, p_item_code),
    NULLIF(p_row ->> 'unit', ''),
    p_qty,
    NULLIF(p_row ->> 'from_po', ''),
    NULLIF(p_row ->> 'notes', ''),
    v_uid)
  RETURNING * INTO v_row;
  RETURN public.stock_save_finish(p_client_ref, jsonb_build_object(
    'success', true, 'kind', 'inward', 'item_code', p_item_code, 'qty', p_qty,
    'before_stock', v_mv -> 'before_stock', 'after_stock', v_mv -> 'after_stock',
    'status', v_mv -> 'status', 'available_stock', v_mv -> 'available_stock',
    'row', to_jsonb(v_row)));
END $fn$;
REVOKE ALL ON FUNCTION public.inward_save_atomic(text, text, numeric, jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.inward_save_atomic(text, text, numeric, jsonb) TO authenticated, service_role;

-- ── BOM issue: N stock moves + outward_log row + pending_log shortfall rows ─
-- p_moves:   [{ "code": text, "qty": number > 0 }]  (each a production_issue,
--            reference 'BOM', notes 'BOM: <ref>' — the same text as before)
-- p_outward: the outward_log row (outwardStore toRow shape)
-- p_pending: [pending_log rows] (pendingStore toRow shape), may be []
-- Items are locked in code order (two issues at once cannot deadlock). Any
-- refused movement (e.g. not enough stock) rolls back the whole issue.
CREATE OR REPLACE FUNCTION public.bom_issue_atomic(p_client_ref text, p_moves jsonb, p_outward jsonb, p_pending jsonb DEFAULT '[]'::jsonb)
RETURNS jsonb
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = public, pg_temp AS $fn$
DECLARE
  v_uid     uuid := auth.uid();
  v_name    text;
  v_prior   jsonb;
  v_ref     text := COALESCE(NULLIF(p_outward ->> 'ref', ''), '');
  m         jsonb;
  p         jsonb;
  v_qty     numeric;
  v_mv      jsonb;
  v_moved   jsonb := '[]'::jsonb;
  v_out     public.outward_log%ROWTYPE;
  v_pend    public.pending_log%ROWTYPE;
  v_prows   jsonb := '[]'::jsonb;
BEGIN
  IF v_uid IS NULL OR NOT public.is_active_user() THEN
    RAISE EXCEPTION 'Not allowed to issue a BOM' USING ERRCODE = '42501';
  END IF;
  IF NOT public.has_permission('outward', 'bom') THEN
    RAISE EXCEPTION 'You do not have permission to issue a BOM' USING ERRCODE = '42501';
  END IF;
  IF p_moves IS NULL OR jsonb_typeof(p_moves) <> 'array' THEN
    RAISE EXCEPTION 'p_moves must be a list' USING ERRCODE = '22023';
  END IF;
  IF p_outward IS NULL OR jsonb_typeof(p_outward) <> 'object' OR v_ref = '' THEN
    RAISE EXCEPTION 'The outward record is missing' USING ERRCODE = '22023';
  END IF;
  IF p_pending IS NOT NULL AND jsonb_typeof(p_pending) <> 'array' THEN
    RAISE EXCEPTION 'p_pending must be a list' USING ERRCODE = '22023';
  END IF;
  IF EXISTS (SELECT 1 FROM jsonb_array_elements(p_moves) e
              WHERE COALESCE(e ->> 'code', '') = ''
                 OR COALESCE(NULLIF(e ->> 'qty', '')::numeric, 0) <= 0) THEN
    RAISE EXCEPTION 'Every BOM line to issue needs an item code and a quantity above 0' USING ERRCODE = '22023';
  END IF;
  v_prior := public.stock_save_claim(p_client_ref, 'bom_issue');
  IF v_prior IS NOT NULL THEN
    RETURN v_prior;
  END IF;
  SELECT COALESCE(full_name, username) INTO v_name FROM public.users WHERE id = v_uid;

  FOR m IN SELECT e FROM jsonb_array_elements(p_moves) e ORDER BY e ->> 'code' LOOP
    v_qty := (m ->> 'qty')::numeric;
    v_mv := public.record_stock_movement(m ->> 'code', 'production_issue', -v_qty, 'BOM', NULL, 'BOM: ' || v_ref, v_uid, v_name);
    v_moved := v_moved || jsonb_build_object('code', m ->> 'code', 'qty', v_qty,
      'before_stock', v_mv -> 'before_stock', 'after_stock', v_mv -> 'after_stock', 'status', v_mv -> 'status');
  END LOOP;

  INSERT INTO public.outward_log (event_date, type, ref, label, units, dept, serial_no, issue_id, items, note, created_by)
  VALUES (
    COALESCE(NULLIF(p_outward ->> 'event_date', '')::date, current_date),
    COALESCE(NULLIF(p_outward ->> 'type', ''), 'bom'),
    v_ref,
    NULLIF(p_outward ->> 'label', ''),
    NULLIF(p_outward ->> 'units', '')::numeric::integer,
    NULLIF(p_outward ->> 'dept', ''),
    NULLIF(p_outward ->> 'serial_no', ''),
    NULLIF(p_outward ->> 'issue_id', '')::bigint,
    COALESCE(p_outward -> 'items', '[]'::jsonb),
    NULLIF(p_outward ->> 'note', ''),
    v_uid)
  RETURNING * INTO v_out;

  FOR p IN SELECT e FROM jsonb_array_elements(COALESCE(p_pending, '[]'::jsonb)) WITH ORDINALITY AS t(e, ord) ORDER BY ord LOOP
    INSERT INTO public.pending_log (issue_id, bom_key, bom_label, code, name, category, unit, pending_qty, issue_qty, serial_no, event_date)
    VALUES (
      NULLIF(p ->> 'issue_id', '')::bigint,
      NULLIF(p ->> 'bom_key', ''),
      NULLIF(p ->> 'bom_label', ''),
      p ->> 'code',
      NULLIF(p ->> 'name', ''),
      NULLIF(p ->> 'category', ''),
      NULLIF(p ->> 'unit', ''),
      COALESCE(NULLIF(p ->> 'pending_qty', '')::numeric, 0),
      COALESCE(NULLIF(p ->> 'issue_qty', '')::numeric, 0),
      NULLIF(p ->> 'serial_no', ''),
      COALESCE(NULLIF(p ->> 'event_date', '')::date, current_date))
    RETURNING * INTO v_pend;
    v_prows := v_prows || to_jsonb(v_pend);
  END LOOP;

  RETURN public.stock_save_finish(p_client_ref, jsonb_build_object(
    'success', true, 'kind', 'bom_issue', 'moves', v_moved,
    'outward', to_jsonb(v_out), 'pending', v_prows));
END $fn$;
REVOKE ALL ON FUNCTION public.bom_issue_atomic(text, jsonb, jsonb, jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.bom_issue_atomic(text, jsonb, jsonb, jsonb) TO authenticated, service_role;

-- ── Pending fulfil: stock out + pending_log update / delete ────────────────
-- p_expected_pending_qty: the qty the screen read (compare-and-set, the same
-- rule as the client's whereExpected). A different value means another device
-- already gave against this line → SQLSTATE PT409 (HTTP 409), nothing moves.
CREATE OR REPLACE FUNCTION public.pending_fulfil_atomic(p_client_ref text, p_pending_id bigint, p_qty numeric,
                                                        p_expected_pending_qty numeric DEFAULT NULL, p_label text DEFAULT NULL)
RETURNS jsonb
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = public, pg_temp AS $fn$
DECLARE
  v_uid   uuid := auth.uid();
  v_name  text;
  v_prior jsonb;
  v_row   public.pending_log%ROWTYPE;
  v_rem   numeric;
  v_mv    jsonb;
BEGIN
  IF v_uid IS NULL OR NOT public.is_active_user() THEN
    RAISE EXCEPTION 'Not allowed to give material' USING ERRCODE = '42501';
  END IF;
  IF NOT public.has_permission('pending', 'fulfill') THEN
    RAISE EXCEPTION 'You do not have permission to give material' USING ERRCODE = '42501';
  END IF;
  IF p_qty IS NULL OR p_qty <= 0 THEN
    RAISE EXCEPTION 'Quantity must be more than 0' USING ERRCODE = '22023';
  END IF;
  v_prior := public.stock_save_claim(p_client_ref, 'pending_fulfil');
  IF v_prior IS NOT NULL THEN
    RETURN v_prior;
  END IF;
  SELECT * INTO v_row FROM public.pending_log WHERE id = p_pending_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Already given on another device — this pending line no longer exists' USING ERRCODE = 'PT409';
  END IF;
  IF p_expected_pending_qty IS NOT NULL AND v_row.pending_qty IS DISTINCT FROM p_expected_pending_qty THEN
    RAISE EXCEPTION 'Already given on another device — % still pending, the screen showed %', v_row.pending_qty, p_expected_pending_qty
      USING ERRCODE = 'PT409';
  END IF;
  IF p_qty > v_row.pending_qty THEN
    RAISE EXCEPTION 'Only % still pending on this line', v_row.pending_qty USING ERRCODE = '22023';
  END IF;
  SELECT COALESCE(full_name, username) INTO v_name FROM public.users WHERE id = v_uid;
  v_mv := public.record_stock_movement(v_row.code, 'production_issue', -p_qty, 'Fulfill', NULL,
                                       COALESCE(NULLIF(p_label, ''), 'Fulfill: ' || COALESCE(v_row.bom_key, '')), v_uid, v_name);
  v_rem := v_row.pending_qty - p_qty;
  IF v_rem > 0 THEN
    UPDATE public.pending_log SET pending_qty = v_rem, issue_qty = COALESCE(v_row.issue_qty, 0) + p_qty WHERE id = p_pending_id;
  ELSE
    DELETE FROM public.pending_log WHERE id = p_pending_id;
  END IF;
  RETURN public.stock_save_finish(p_client_ref, jsonb_build_object(
    'success', true, 'kind', 'pending_fulfil', 'pending_id', p_pending_id, 'item_code', v_row.code, 'qty', p_qty,
    'remaining', GREATEST(v_rem, 0), 'deleted', v_rem <= 0,
    'before_stock', v_mv -> 'before_stock', 'after_stock', v_mv -> 'after_stock', 'status', v_mv -> 'status'));
END $fn$;
REVOKE ALL ON FUNCTION public.pending_fulfil_atomic(text, bigint, numeric, numeric, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.pending_fulfil_atomic(text, bigint, numeric, numeric, text) TO authenticated, service_role;

COMMIT;
