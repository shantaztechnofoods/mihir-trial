-- ─────────────────────────────────────────────────────────────────────────────
-- 074_dev_audit_safety.sql — database fixes from the developer audit of
-- 2026-12-05 (dev-audit FINDINGS.md #1, #2, #4, #6, #7, #8 + advisor checks).
-- Owner: "आप सभी कर दो (WhatsApp छोड़ के)" (2026-12-05 12:10).
--
-- Additive and idempotent: CREATE OR REPLACE / IF NOT EXISTS / ALTER POLICY.
-- No table, column or row is dropped or deleted. Rollback:
-- 074_dev_audit_safety_rollback.sql.
--
--   A. (#1) record_stock_movement() checks the caller's permission per
--      movement type (has_permission), not just "signed in".
--   B. (#8) items: stock / status / trend / reserved_stock can only change
--      inside record_stock_movement() (transaction-local GUC app.stock_rpc).
--   C. (#2) receive_po(): status flip + stock + inward rows in ONE
--      transaction; a second receive raises "already received".
--   D. (#4) next_po_number(): PO numbers from a sequence (PO-N format kept,
--      continues after the highest existing PO-N).
--   E. (#6) fulfil_pending_on_inward(): inward auto-fulfil (stock out +
--      pending rows) in ONE transaction.
--   F. (#7) audit_log / item_history: BEFORE INSERT triggers stamp the real
--      caller; stock_movements no longer writable directly by API roles.
--   G. v_dept_roster becomes security_invoker (reads go through a narrow
--      SECURITY DEFINER function, so the worker picker still works).
--   H. RLS — 16 policies flagged auth_rls_initplan: same logic, auth.uid()
--      and constant-argument helpers wrapped in (SELECT …). Guarded: the
--      migration aborts if any of the 16 differs from the expected text.
--      >>> RLS CHANGE — needs the owner's review (listed in the PR). <<<
-- ─────────────────────────────────────────────────────────────────────────────
BEGIN;

-- ═════════════════════════════════════════════════════════════════════════════
-- A. Stock movement permissions (#1)
-- ═════════════════════════════════════════════════════════════════════════════
-- Which canDo() permissions legitimately produce each movement type today
-- (every rpc('record_stock_movement') caller goes through
-- itemsStore.updateStockAndHistory → stockMovementsStore.recordMovement; the
-- movement type comes from inferMovementType(eventType)):
--   purchase_in  (+)  Inward page            inward.submit
--                     PO receive             pipeline.receive   (now receive_po)
--                     Item Master +adjust    inventory.adjust   ("Restock")
--   production_issue  BOM issue / rollback   outward.bom
--                     Manual Out             outward.manual
--                     Pending fulfil         pending.fulfill
--                     Item Master −adjust    inventory.adjust   ("Usage")
--                     Inward auto-fulfil     inward.submit      (now fulfil_pending_on_inward)
--                     Pending part issue     outward.bom
--   return_in         Rack remove            outward.delete     (rack_remove_machine)
--                     undo of a part issue   outward.bom
--   manual_adjustment Correction / PO reverse — Super Admin only in the UI;
--                     allowed for inventory.adjust (Quick Adjust holders can
--                     already move stock both ways).
--   production_output / sales_out / return_out — no caller today → inventory.adjust.
-- A purchase_in with a NEGATIVE quantity is a consumption (an older client
-- maps any label containing "po" to purchase_in), so it is checked like
-- production_issue. Super Admin passes has_permission() always.
CREATE OR REPLACE FUNCTION public.stock_movement_allowed(p_movement_type text, p_qty numeric)
RETURNS boolean
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF p_movement_type = 'purchase_in' AND COALESCE(p_qty, 0) < 0 THEN
    p_movement_type := 'production_issue';
  END IF;
  RETURN CASE p_movement_type
    WHEN 'purchase_in' THEN
         public.has_permission('inward', 'submit')
      OR public.has_permission('pipeline', 'receive')
      OR public.has_permission('inventory', 'adjust')
    WHEN 'production_issue' THEN
         public.has_permission('outward', 'bom')
      OR public.has_permission('outward', 'manual')
      OR public.has_permission('outward', 'delete')
      OR public.has_permission('pending', 'fulfill')
      OR public.has_permission('inventory', 'adjust')
      OR public.has_permission('inward', 'submit')
    WHEN 'return_in' THEN
         public.has_permission('outward', 'bom')
      OR public.has_permission('outward', 'delete')
      OR public.has_permission('inventory', 'adjust')
    WHEN 'manual_adjustment' THEN
         public.has_permission('inventory', 'adjust')
    ELSE public.has_permission('inventory', 'adjust')
  END;
END $$;
REVOKE ALL ON FUNCTION public.stock_movement_allowed(text, numeric) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.stock_movement_allowed(text, numeric) TO authenticated, service_role;

-- Same signature, same body as 053 plus: (1) per-type permission check,
-- (2) the app.stock_rpc GUC around the items UPDATE (section B).
-- Callers that already checked their own permission inside the database:
--   * receive_po / fulfil_pending_on_inward (this file) set app.stock_rpc_caller;
--   * receive_pending_part (054/055/058) — department receivers hold
--     machines.finishTransfer, not inward.submit — recognised by the call stack.
CREATE OR REPLACE FUNCTION public.record_stock_movement(
  p_item_code      text,
  p_movement_type  text,
  p_qty            numeric,
  p_reference_type text DEFAULT NULL,
  p_reference_id   text DEFAULT NULL,
  p_notes          text DEFAULT NULL,
  p_user_id        uuid DEFAULT NULL,
  p_user_name      text DEFAULT NULL
) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $fn$
DECLARE
  v_item      public.items%ROWTYPE;
  v_before    numeric;
  v_after     numeric;
  v_min       numeric;
  v_status    text;
  v_trend     jsonb;
  v_uid       uuid := auth.uid();
  v_name      text;
  v_ctx       text;
BEGIN
  IF p_movement_type NOT IN (
    'purchase_in','production_issue','production_output',
    'manual_adjustment','sales_out','return_in','return_out'
  ) THEN
    RAISE EXCEPTION 'Invalid movement_type: %', p_movement_type USING ERRCODE = 'check_violation';
  END IF;

  IF NOT public.is_service_caller() THEN
    IF v_uid IS NULL OR NOT public.is_active_user() THEN
      RAISE EXCEPTION 'Not allowed to record stock movements' USING ERRCODE = '42501';
    END IF;
    -- 074: the caller must hold a permission that produces this movement type.
    IF COALESCE(current_setting('app.stock_rpc_caller', true), '') <> 'on' THEN
      GET DIAGNOSTICS v_ctx = PG_CONTEXT;
      IF v_ctx !~ 'function receive_pending_part\('
         AND NOT public.stock_movement_allowed(p_movement_type, p_qty) THEN
        RAISE EXCEPTION 'You do not have permission for this stock movement (%)', p_movement_type
          USING ERRCODE = '42501';
      END IF;
    END IF;
    SELECT COALESCE(full_name, username) INTO v_name FROM public.users WHERE id = v_uid;
    p_user_id   := v_uid;
    p_user_name := COALESCE(v_name, p_user_name);
  END IF;

  IF p_qty IS NULL OR p_qty = 0 THEN
    RAISE EXCEPTION 'Movement qty must be a non-zero number' USING ERRCODE = 'check_violation';
  END IF;

  SELECT * INTO v_item FROM public.items WHERE code = p_item_code FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Item not found: %', p_item_code USING ERRCODE = 'no_data_found';
  END IF;

  v_before := COALESCE(v_item.stock, 0);
  v_after  := v_before + p_qty;
  v_min    := COALESCE(v_item.min_stock, 0);
  IF v_after < 0 THEN
    RAISE EXCEPTION 'Insufficient stock for % — on hand %, requested change %, would result in %',
      p_item_code, v_before, p_qty, v_after USING ERRCODE = 'check_violation';
  END IF;

  v_status := CASE
    WHEN v_after <= 0 THEN 'critical'
    WHEN v_after <= v_min AND v_after / GREATEST(1, v_min) < 0.15 THEN 'critical'
    WHEN v_after <= v_min THEN 'warning'
    ELSE 'safe'
  END;

  v_trend := COALESCE(v_item.trend, '[]'::jsonb) || jsonb_build_array(v_after);
  IF jsonb_array_length(v_trend) > 5 THEN
    v_trend := (
      SELECT jsonb_agg(val ORDER BY ord)
      FROM jsonb_array_elements(v_trend) WITH ORDINALITY AS t(val, ord)
      WHERE ord > jsonb_array_length(v_trend) - 5
    );
  END IF;

  PERFORM set_config('app.stock_rpc', 'on', true);
  UPDATE public.items SET stock = v_after, status = v_status, trend = v_trend WHERE id = v_item.id;
  PERFORM set_config('app.stock_rpc', 'off', true);

  INSERT INTO public.stock_movements
    (item_id, item_code, item_name, movement_type, qty, before_stock, after_stock,
     reference_type, reference_id, notes, created_by, created_by_name)
  VALUES
    (v_item.id, v_item.code, v_item.name, p_movement_type, p_qty, v_before, v_after,
     p_reference_type, p_reference_id, p_notes, p_user_id, p_user_name);

  INSERT INTO public.item_history
    (item_id, item_code, item_name, category, event_type, quantity_change,
     stock_before, stock_after, reference_number, notes, created_by, created_by_name)
  VALUES
    (v_item.id, v_item.code, v_item.name, v_item.category, p_movement_type, p_qty,
     v_before, v_after, p_reference_id, p_notes, p_user_id, p_user_name);

  RETURN jsonb_build_object(
    'success', true, 'item_code', v_item.code, 'movement_type', p_movement_type,
    'before_stock', v_before, 'after_stock', v_after, 'status', v_status,
    'reserved_stock', COALESCE(v_item.reserved_stock, 0),
    'available_stock', v_after - COALESCE(v_item.reserved_stock, 0)
  );
END
$fn$;
REVOKE ALL ON FUNCTION public.record_stock_movement(text, text, numeric, text, text, text, uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.record_stock_movement(text, text, numeric, text, text, text, uuid, text) TO authenticated, service_role;

-- ═════════════════════════════════════════════════════════════════════════════
-- B. items: engine-managed columns only via the stock engine (#8)
-- ═════════════════════════════════════════════════════════════════════════════
-- The app's item edit (itemsStore.updateItem) never sends these columns; the
-- only database writer is record_stock_movement(), which sets app.stock_rpc.
-- The service role / SQL editor (no user JWT) is not blocked.
CREATE OR REPLACE FUNCTION public.items_stock_guard()
RETURNS trigger
LANGUAGE plpgsql SET search_path = public, pg_temp AS $$
BEGIN
  IF (NEW.stock          IS DISTINCT FROM OLD.stock
   OR NEW.status         IS DISTINCT FROM OLD.status
   OR NEW.trend          IS DISTINCT FROM OLD.trend
   OR NEW.reserved_stock IS DISTINCT FROM OLD.reserved_stock)
   AND COALESCE(current_setting('app.stock_rpc', true), '') <> 'on'
   AND NOT public.is_service_caller() THEN
    RAISE EXCEPTION 'Stock can only change through a stock movement (Inward, Outward, PO receive or Correction)'
      USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.items_stock_guard() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS items_stock_guard ON public.items;
CREATE TRIGGER items_stock_guard
  BEFORE UPDATE ON public.items
  FOR EACH ROW EXECUTE FUNCTION public.items_stock_guard();

-- ═════════════════════════════════════════════════════════════════════════════
-- C. receive_po(): one transaction, receive once (#2)
-- ═════════════════════════════════════════════════════════════════════════════
-- p_lines: [{ "code": "...", "qty": n }] — the stock to ADD per line, i.e. the
-- line quantity minus what the client auto-fulfils to pending shortfalls (the
-- pending fulfilment itself stays where it is today, in the client). Each
-- code must be on the PO, 0 <= qty <= that code's total on the PO. NULL =
-- add every line in full. Lines whose item is not in the Item Master are
-- skipped (reported in "skipped"); inward rows are written for every PO line
-- that has a code, with the full line quantity (as the client did).
CREATE OR REPLACE FUNCTION public.receive_po(
  p_po_id         text,
  p_lines         jsonb DEFAULT NULL,
  p_received_date date  DEFAULT NULL,
  p_activity_log  jsonb DEFAULT NULL
) RETURNS jsonb
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_uid       uuid := auth.uid();
  v_name      text;
  v_po        public.purchase_orders%ROWTYPE;
  v_date      date := COALESCE(p_received_date, (now() AT TIME ZONE 'Asia/Kolkata')::date);
  v_lines     jsonb;
  v_po_qty    jsonb := '{}'::jsonb;   -- code -> total qty on the PO
  v_req_qty   jsonb := '{}'::jsonb;   -- code -> total qty requested in p_lines
  li          jsonb;
  v_code      text;
  v_qty       numeric;
  v_res       jsonb;
  v_moves     jsonb := '[]'::jsonb;
  v_skipped   jsonb := '[]'::jsonb;
  v_inward    jsonb := '[]'::jsonb;
  v_iid       bigint;
BEGIN
  IF v_uid IS NULL OR NOT public.is_active_user() THEN
    RAISE EXCEPTION 'Not allowed to receive a purchase order' USING ERRCODE = '42501';
  END IF;
  IF NOT public.has_permission('pipeline', 'receive') THEN
    RAISE EXCEPTION 'You do not have permission to receive purchase orders (Order Pipeline → Receive)' USING ERRCODE = '42501';
  END IF;
  IF p_lines IS NOT NULL AND jsonb_typeof(p_lines) <> 'array' THEN
    RAISE EXCEPTION 'p_lines must be a JSON array' USING ERRCODE = '22023';
  END IF;
  SELECT COALESCE(full_name, username) INTO v_name FROM public.users WHERE id = v_uid;

  -- The single step that makes a second receive impossible: only one caller
  -- can move the row away from a non-received status.
  UPDATE public.purchase_orders
     SET status        = 'received',
         received_date = v_date,
         activity_log  = COALESCE(p_activity_log,
                           COALESCE(activity_log, '[]'::jsonb) || jsonb_build_array(jsonb_build_object(
                             'action', 'Received', 'date', to_char(v_date, 'DD Mon YYYY'),
                             'note', 'Stock updated automatically'))),
         updated_at    = now()
   WHERE id = p_po_id AND status <> 'received'
  RETURNING * INTO v_po;
  IF NOT FOUND THEN
    IF EXISTS (SELECT 1 FROM public.purchase_orders WHERE id = p_po_id) THEN
      RAISE EXCEPTION 'already received: % was already received — stock was not added again', p_po_id
        USING ERRCODE = 'P0001', HINT = 'already_received';
    END IF;
    RAISE EXCEPTION 'Purchase order % not found', p_po_id USING ERRCODE = 'P0002';
  END IF;

  -- Totals per code on the PO.
  FOR li IN SELECT value FROM jsonb_array_elements(COALESCE(v_po.line_items, '[]'::jsonb)) LOOP
    v_code := NULLIF(btrim(COALESCE(li ->> 'code', '')), '');
    CONTINUE WHEN v_code IS NULL;
    v_qty  := COALESCE(NULLIF(li ->> 'qty', '')::numeric, 0);
    v_po_qty := v_po_qty || jsonb_build_object(v_code, COALESCE((v_po_qty ->> v_code)::numeric, 0) + v_qty);
  END LOOP;

  v_lines := COALESCE(p_lines, (
    SELECT COALESCE(jsonb_agg(jsonb_build_object('code', key, 'qty', value)), '[]'::jsonb)
      FROM jsonb_each(v_po_qty)));

  -- Validate every requested line before moving any stock.
  FOR li IN SELECT value FROM jsonb_array_elements(v_lines) LOOP
    v_code := NULLIF(btrim(COALESCE(li ->> 'code', '')), '');
    v_qty  := COALESCE(NULLIF(li ->> 'qty', '')::numeric, 0);
    IF v_code IS NULL OR NOT (v_po_qty ? v_code) THEN
      RAISE EXCEPTION 'Item % is not on %', COALESCE(v_code, '(none)'), p_po_id USING ERRCODE = '22023';
    END IF;
    IF v_qty < 0 THEN
      RAISE EXCEPTION 'Received quantity for % cannot be negative', v_code USING ERRCODE = '22023';
    END IF;
    v_req_qty := v_req_qty || jsonb_build_object(v_code, COALESCE((v_req_qty ->> v_code)::numeric, 0) + v_qty);
    IF (v_req_qty ->> v_code)::numeric > (v_po_qty ->> v_code)::numeric THEN
      RAISE EXCEPTION 'More of % than ordered on % (% > %)', v_code, p_po_id,
        (v_req_qty ->> v_code), (v_po_qty ->> v_code) USING ERRCODE = '22023';
    END IF;
  END LOOP;

  -- Stock in. This function already checked pipeline.receive.
  PERFORM set_config('app.stock_rpc_caller', 'on', true);
  FOR li IN SELECT value FROM jsonb_array_elements(v_lines) LOOP
    v_code := btrim(li ->> 'code');
    v_qty  := COALESCE(NULLIF(li ->> 'qty', '')::numeric, 0);
    CONTINUE WHEN v_qty = 0;
    IF NOT EXISTS (SELECT 1 FROM public.items WHERE code = v_code) THEN
      v_skipped := v_skipped || jsonb_build_object('code', v_code, 'qty', v_qty, 'reason', 'not in the Item Master');
      CONTINUE;
    END IF;
    v_res := public.record_stock_movement(v_code, 'purchase_in', v_qty, 'PO', p_po_id, 'PO: ' || p_po_id, v_uid, v_name);
    v_moves := v_moves || jsonb_build_object('code', v_code, 'qty', v_qty,
                 'after_stock', v_res -> 'after_stock', 'status', v_res -> 'status');
  END LOOP;
  PERFORM set_config('app.stock_rpc_caller', 'off', true);

  -- Inward rows (what bulkCreateInward wrote from the client).
  FOR li IN SELECT value FROM jsonb_array_elements(COALESCE(v_po.line_items, '[]'::jsonb)) LOOP
    v_code := NULLIF(btrim(COALESCE(li ->> 'code', '')), '');
    CONTINUE WHEN v_code IS NULL;
    INSERT INTO public.inward_log (event_date, vendor, item_code, item_name, unit, qty, from_po, notes, created_by)
    VALUES (v_date, v_po.vendor, v_code, COALESCE(NULLIF(li ->> 'name', ''), v_code), NULLIF(li ->> 'unit', ''),
            COALESCE(NULLIF(li ->> 'qty', '')::numeric, 0), p_po_id, 'Auto-received via ' || p_po_id, v_uid)
    RETURNING id INTO v_iid;
    v_inward := v_inward || to_jsonb(v_iid);
  END LOOP;

  RETURN jsonb_build_object('success', true, 'po_id', p_po_id, 'received_date', v_date,
                            'movements', v_moves, 'skipped', v_skipped, 'inward_ids', v_inward);
END $$;
REVOKE ALL ON FUNCTION public.receive_po(text, jsonb, date, jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.receive_po(text, jsonb, date, jsonb) TO authenticated;

-- ═════════════════════════════════════════════════════════════════════════════
-- D. PO numbers from the database (#4)
-- ═════════════════════════════════════════════════════════════════════════════
CREATE SEQUENCE IF NOT EXISTS public.po_number_seq AS bigint MINVALUE 1 START 1;
REVOKE ALL ON SEQUENCE public.po_number_seq FROM PUBLIC, anon, authenticated;

-- Continue after the highest existing PO-<n>. Never moves the sequence back,
-- so re-running this file is safe.
DO $$
DECLARE
  v_max  bigint;
  v_last bigint;
  v_called boolean;
BEGIN
  SELECT max((substring(id FROM '^PO-(\d{1,18})$'))::bigint) INTO v_max FROM public.purchase_orders;
  SELECT last_value, is_called INTO v_last, v_called FROM public.po_number_seq;
  IF v_max IS NOT NULL AND (NOT v_called OR v_max > v_last) THEN
    PERFORM setval('public.po_number_seq', v_max, true);
  END IF;
END $$;

CREATE OR REPLACE FUNCTION public.next_po_number()
RETURNS text
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_n  bigint;
  v_id text;
BEGIN
  IF auth.uid() IS NULL OR NOT public.has_permission('pipeline', 'create') THEN
    RAISE EXCEPTION 'You do not have permission to create purchase orders' USING ERRCODE = '42501';
  END IF;
  -- Skip any number an older (cached) app tab already used with max+1.
  LOOP
    v_n  := nextval('public.po_number_seq');
    v_id := 'PO-' || v_n;
    EXIT WHEN NOT EXISTS (
      SELECT 1 FROM public.purchase_orders
       WHERE id = v_id
          OR (id ~ '^PO-\d{1,18}$' AND substring(id FROM '^PO-(\d{1,18})$')::bigint = v_n));
  END LOOP;
  RETURN v_id;
END $$;
REVOKE ALL ON FUNCTION public.next_po_number() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.next_po_number() TO authenticated;

-- ═════════════════════════════════════════════════════════════════════════════
-- E. Inward auto-fulfil in one transaction (#6)
-- ═════════════════════════════════════════════════════════════════════════════
-- p_fulfilments: [{ "id": <pending_log.id>, "qty": n }]. Locks each pending
-- row, checks code / quantity, takes the total out of stock ONCE
-- (production_issue, "Auto-fulfill pending") and updates / removes the
-- pending rows — all or nothing. Before 074 the stock left first and the
-- pending UPDATE/DELETE could then be refused by RLS (pending.fulfill /
-- pending.clear), leaving the shortfall open with the stock already gone.
CREATE OR REPLACE FUNCTION public.fulfil_pending_on_inward(p_item_code text, p_fulfilments jsonb)
RETURNS jsonb
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_uid    uuid := auth.uid();
  v_name   text;
  f        jsonb;
  v_id     bigint;
  v_qty    numeric;
  v_row    public.pending_log%ROWTYPE;
  v_total  numeric := 0;
  v_res    jsonb;
  v_rows   jsonb := '[]'::jsonb;
BEGIN
  IF v_uid IS NULL OR NOT public.is_active_user() THEN
    RAISE EXCEPTION 'Not allowed to fulfil pending stock' USING ERRCODE = '42501';
  END IF;
  IF NOT (public.has_permission('inward', 'submit') OR public.has_permission('pending', 'fulfill')
          OR public.has_permission('pipeline', 'receive')) THEN
    RAISE EXCEPTION 'You do not have permission to fulfil pending stock' USING ERRCODE = '42501';
  END IF;
  IF p_fulfilments IS NULL OR jsonb_typeof(p_fulfilments) <> 'array' OR jsonb_array_length(p_fulfilments) = 0 THEN
    RAISE EXCEPTION 'Nothing to fulfil' USING ERRCODE = '22023';
  END IF;
  SELECT COALESCE(full_name, username) INTO v_name FROM public.users WHERE id = v_uid;

  -- Lock in id order (no deadlock between two inwards of the same item).
  FOR f IN SELECT value FROM jsonb_array_elements(p_fulfilments) ORDER BY (value ->> 'id')::bigint LOOP
    v_id  := (f ->> 'id')::bigint;
    v_qty := COALESCE(NULLIF(f ->> 'qty', '')::numeric, 0);
    SELECT * INTO v_row FROM public.pending_log WHERE id = v_id FOR UPDATE;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'Pending entry % no longer exists — refresh and try again', v_id USING ERRCODE = 'P0002';
    END IF;
    IF v_row.code <> p_item_code THEN
      RAISE EXCEPTION 'Pending entry % is for %, not %', v_id, v_row.code, p_item_code USING ERRCODE = '22023';
    END IF;
    IF v_qty <= 0 OR v_qty > v_row.pending_qty THEN
      RAISE EXCEPTION 'Pending entry %: only % still pending — refresh and try again', v_id, v_row.pending_qty USING ERRCODE = '22023';
    END IF;
    v_total := v_total + v_qty;
  END LOOP;

  PERFORM set_config('app.stock_rpc_caller', 'on', true);
  v_res := public.record_stock_movement(p_item_code, 'production_issue', -v_total, 'Auto-fulfill', NULL,
                                        'Auto-fulfill pending', v_uid, v_name);
  PERFORM set_config('app.stock_rpc_caller', 'off', true);

  FOR f IN SELECT value FROM jsonb_array_elements(p_fulfilments) LOOP
    v_id  := (f ->> 'id')::bigint;
    v_qty := (f ->> 'qty')::numeric;
    SELECT * INTO v_row FROM public.pending_log WHERE id = v_id;
    IF v_row.pending_qty - v_qty > 0 THEN
      UPDATE public.pending_log SET pending_qty = v_row.pending_qty - v_qty, issue_qty = COALESCE(v_row.issue_qty, 0) + v_qty
       WHERE id = v_id;
      v_rows := v_rows || jsonb_build_object('id', v_id, 'remaining', v_row.pending_qty - v_qty);
    ELSE
      DELETE FROM public.pending_log WHERE id = v_id;
      v_rows := v_rows || jsonb_build_object('id', v_id, 'remaining', 0);
    END IF;
  END LOOP;

  RETURN jsonb_build_object('success', true, 'item_code', p_item_code, 'total', v_total,
                            'after_stock', v_res -> 'after_stock', 'rows', v_rows);
END $$;
REVOKE ALL ON FUNCTION public.fulfil_pending_on_inward(text, jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.fulfil_pending_on_inward(text, jsonb) TO authenticated;

-- ═════════════════════════════════════════════════════════════════════════════
-- F. Real caller on audit / history rows; no direct ledger writes (#7)
-- ═════════════════════════════════════════════════════════════════════════════
-- A signed-in caller's audit row always carries THEIR id / name / role,
-- whatever the client sent. Rows written without a user JWT (service role,
-- SQL editor) are left as given.
CREATE OR REPLACE FUNCTION public.audit_log_stamp_user()
RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
  v_uid  uuid := auth.uid();
  v_name text;
  v_role text;
BEGIN
  IF v_uid IS NOT NULL THEN
    SELECT COALESCE(NULLIF(btrim(full_name), ''), username::text), role_key
      INTO v_name, v_role FROM public.users WHERE id = v_uid;
    NEW.user_id := v_uid;
    IF FOUND THEN
      NEW.user_name := v_name;
      NEW.user_role := v_role;
    END IF;
  END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.audit_log_stamp_user() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS audit_log_stamp_user ON public.audit_log;
CREATE TRIGGER audit_log_stamp_user
  BEFORE INSERT ON public.audit_log
  FOR EACH ROW EXECUTE FUNCTION public.audit_log_stamp_user();

-- item_history keeps its client INSERT (item create / archive / restore write
-- history rows from the browser — itemsStore.addItemHistory), but the author
-- is now always the real caller.
CREATE OR REPLACE FUNCTION public.item_history_stamp_user()
RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
  v_uid  uuid := auth.uid();
  v_name text;
BEGIN
  IF v_uid IS NOT NULL THEN
    SELECT COALESCE(NULLIF(btrim(full_name), ''), username::text) INTO v_name FROM public.users WHERE id = v_uid;
    NEW.created_by := v_uid;
    IF FOUND THEN NEW.created_by_name := v_name; END IF;
  END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.item_history_stamp_user() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS item_history_stamp_user ON public.item_history;
CREATE TRIGGER item_history_stamp_user
  BEFORE INSERT ON public.item_history
  FOR EACH ROW EXECUTE FUNCTION public.item_history_stamp_user();

-- stock_movements: the app only reads it (stockMovementsStore fetch*); every
-- write is inside record_stock_movement() (runs as owner). item_history /
-- audit_log: no update / delete / truncate from the API roles (RLS has no
-- such policies; TRUNCATE ignores RLS, so revoke it explicitly).
REVOKE INSERT, UPDATE, DELETE, TRUNCATE ON public.stock_movements FROM anon, authenticated;
REVOKE UPDATE, DELETE, TRUNCATE ON public.item_history FROM anon, authenticated;
REVOKE UPDATE, DELETE, TRUNCATE ON public.audit_log    FROM anon, authenticated;
REVOKE INSERT ON public.item_history FROM anon;
REVOKE INSERT ON public.audit_log    FROM anon;

-- ═════════════════════════════════════════════════════════════════════════════
-- G. v_dept_roster as security_invoker
-- ═════════════════════════════════════════════════════════════════════════════
-- The view exists so a department worker can pick colleagues in Finish &
-- Transfer although users RLS only shows them their own row. A plain
-- security_invoker view would therefore show them only themselves. The
-- five safe columns now come from a SECURITY DEFINER function that requires
-- an active ERP account; the view (same name, same columns) calls it.
CREATE OR REPLACE FUNCTION public.dept_roster()
RETURNS TABLE (id public.users.id%TYPE, username public.users.username%TYPE, full_name public.users.full_name%TYPE,
               status public.users.status%TYPE, departments public.users.departments%TYPE)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT u.id, u.username, u.full_name, u.status, u.departments
    FROM public.users u
   WHERE u.status = 'active' AND public.is_active_user();
$$;
REVOKE ALL ON FUNCTION public.dept_roster() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.dept_roster() TO authenticated, service_role;

CREATE OR REPLACE VIEW public.v_dept_roster WITH (security_invoker = true) AS
  SELECT r.id, r.username, r.full_name, r.status, r.departments FROM public.dept_roster() r;
REVOKE ALL ON public.v_dept_roster FROM PUBLIC, anon;
REVOKE INSERT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER ON public.v_dept_roster FROM authenticated;
GRANT SELECT ON public.v_dept_roster TO authenticated, service_role;

-- ═════════════════════════════════════════════════════════════════════════════
-- H. RLS initplan (advisor auth_rls_initplan, 16 policies) — SAME LOGIC
-- ═════════════════════════════════════════════════════════════════════════════
-- >>> RLS CHANGE — review before applying. <<<
-- Only auth.uid() and helpers with constant arguments (has_permission('m','a'),
-- is_super_admin(), dept_unscoped()) are wrapped in (SELECT …) so Postgres runs
-- them once per statement instead of once per row. Helpers that take a row
-- column (in_dept(col), machine_in_scope(col), pending_can_act(col, col)) are
-- left as they are. ALTER POLICY keeps each policy's name, command and roles.
-- Guard: if any policy's current text is not exactly the expected one, abort
-- (nothing in this file is applied) so no unknown rule is overwritten.
DO $$
DECLARE
  r record;
  n int := 0;
  norm text;
BEGIN
  FOR r IN
    SELECT * FROM (VALUES
      ('audit_log','audit_select',
       '(dept_unscoped() OR (user_id = auth.uid()))', NULL),
      ('checklist_responses','checklist_responses_insert', NULL,
       '((submitted_by = auth.uid()) AND (has_permission(''machines''::text, ''finishTransfer''::text) OR has_permission(''machines''::text, ''accept''::text) OR has_permission(''machines''::text, ''updateStage''::text)) AND machine_in_scope(machine_id))'),
      ('department_ratings','department_ratings_override',
       'has_permission(''machines''::text, ''configDept''::text)',
       '(has_permission(''machines''::text, ''configDept''::text) AND (overridden_by = auth.uid()))'),
      ('employee_signatures','signatures_insert_self', NULL, '(user_id = auth.uid())'),
      ('employee_signatures','signatures_select_self', '(user_id = auth.uid())', NULL),
      ('employee_signatures','signatures_update_self', '(user_id = auth.uid())', '(user_id = auth.uid())'),
      ('handover_events','handover_events_accept',
       '((status = ''pending''::text) AND (has_permission(''machines''::text, ''accept''::text) OR has_permission(''machines''::text, ''finishTransfer''::text)) AND (in_dept(to_department) OR in_dept(from_department)))',
       '(((status = ''accepted''::text) AND (accepted_by = auth.uid()) AND has_permission(''machines''::text, ''accept''::text) AND in_dept(to_department) AND ((release_required IS NOT TRUE) OR (released_at IS NOT NULL))) OR ((status = ''cancelled''::text) AND (sent_by = auth.uid()) AND has_permission(''machines''::text, ''finishTransfer''::text) AND in_dept(from_department)))'),
      ('handover_events','handover_events_insert_sender', NULL,
       '((sent_by = auth.uid()) AND has_permission(''machines''::text, ''finishTransfer''::text) AND in_dept(from_department))'),
      ('handover_events','handover_events_release',
       '((status = ''pending''::text) AND (release_required = true) AND (released_at IS NULL) AND (has_permission(''machines''::text, ''release''::text) OR has_permission(''machines''::text, ''configDept''::text)))',
       '((status = ''pending''::text) AND (release_required = true) AND (released_at IS NOT NULL) AND (released_by = auth.uid()) AND (has_permission(''machines''::text, ''release''::text) OR has_permission(''machines''::text, ''configDept''::text)))'),
      ('machine_attachments','machine_attachments_insert', NULL,
       '((uploaded_by = auth.uid()) AND has_permission(''machines''::text, ''finishTransfer''::text) AND machine_in_scope(machine_id))'),
      ('pending_handover_items','pending_handover_items_insert', NULL,
       '((raised_by = auth.uid()) AND has_permission(''machines''::text, ''accept''::text) AND machine_in_scope(machine_id))'),
      ('pending_handover_items','pending_handover_items_insert_outward', NULL,
       '((raised_by = auth.uid()) AND has_permission(''outward''::text, ''bom''::text))'),
      ('pending_handover_items','pending_handover_items_receive',
       '((status = ''open''::text) AND (received_at IS NULL) AND pending_can_act(machine_id, assigned_department))',
       '((status = ''open''::text) AND (received_at IS NOT NULL) AND (received_by = auth.uid()) AND has_permission(''machines''::text, ''finishTransfer''::text))'),
      ('pending_handover_items','pending_handover_items_resolve',
       '((status = ''open''::text) AND pending_can_act(machine_id, assigned_department))',
       '((status = ''resolved''::text) AND (resolved_by = auth.uid()) AND has_permission(''machines''::text, ''finishTransfer''::text))'),
      ('users','users_select',
       '((id = auth.uid()) OR is_super_admin() OR has_permission(''users''::text, ''view''::text))', NULL),
      ('users','users_update',
       '(is_super_admin() OR (id = auth.uid()))', '(is_super_admin() OR (id = auth.uid()))')
    ) AS e(tbl, pol, q, c)
  LOOP
    SELECT count(*) INTO n FROM pg_policies p
     WHERE p.schemaname = 'public' AND p.tablename = r.tbl AND p.policyname = r.pol
       AND regexp_replace(COALESCE(p.qual, ''), '\s+', '', 'g')       = regexp_replace(COALESCE(r.q, ''), '\s+', '', 'g')
       AND regexp_replace(COALESCE(p.with_check, ''), '\s+', '', 'g') = regexp_replace(COALESCE(r.c, ''), '\s+', '', 'g');
    IF n <> 1 THEN
      -- Already rewritten by an earlier run of this file? Then it is fine.
      SELECT COALESCE(p.qual, '') || COALESCE(p.with_check, '') INTO norm FROM pg_policies p
       WHERE p.schemaname = 'public' AND p.tablename = r.tbl AND p.policyname = r.pol;
      IF norm IS NULL OR norm !~ 'SELECT auth\.uid\(\)' THEN
        RAISE EXCEPTION '074 aborted: policy %.% is not in the expected form — nothing was applied. Send the precheck output to the developer.', r.tbl, r.pol;
      END IF;
    END IF;
  END LOOP;
END $$;

ALTER POLICY audit_select ON public.audit_log
  USING ((SELECT public.dept_unscoped()) OR (user_id = (SELECT auth.uid())));

ALTER POLICY checklist_responses_insert ON public.checklist_responses
  WITH CHECK ((submitted_by = (SELECT auth.uid()))
              AND ((SELECT public.has_permission('machines', 'finishTransfer'))
                   OR (SELECT public.has_permission('machines', 'accept'))
                   OR (SELECT public.has_permission('machines', 'updateStage')))
              AND public.machine_in_scope(machine_id));

ALTER POLICY department_ratings_override ON public.department_ratings
  USING ((SELECT public.has_permission('machines', 'configDept')))
  WITH CHECK ((SELECT public.has_permission('machines', 'configDept')) AND (overridden_by = (SELECT auth.uid())));

ALTER POLICY signatures_insert_self ON public.employee_signatures
  WITH CHECK (user_id = (SELECT auth.uid()));
ALTER POLICY signatures_select_self ON public.employee_signatures
  USING (user_id = (SELECT auth.uid()));
ALTER POLICY signatures_update_self ON public.employee_signatures
  USING (user_id = (SELECT auth.uid()))
  WITH CHECK (user_id = (SELECT auth.uid()));

ALTER POLICY handover_events_accept ON public.handover_events
  USING ((status = 'pending')
         AND ((SELECT public.has_permission('machines', 'accept')) OR (SELECT public.has_permission('machines', 'finishTransfer')))
         AND (public.in_dept(to_department) OR public.in_dept(from_department)))
  WITH CHECK (((status = 'accepted') AND (accepted_by = (SELECT auth.uid()))
               AND (SELECT public.has_permission('machines', 'accept')) AND public.in_dept(to_department)
               AND ((release_required IS NOT TRUE) OR (released_at IS NOT NULL)))
           OR ((status = 'cancelled') AND (sent_by = (SELECT auth.uid()))
               AND (SELECT public.has_permission('machines', 'finishTransfer')) AND public.in_dept(from_department)));

ALTER POLICY handover_events_insert_sender ON public.handover_events
  WITH CHECK ((sent_by = (SELECT auth.uid())) AND (SELECT public.has_permission('machines', 'finishTransfer'))
              AND public.in_dept(from_department));

ALTER POLICY handover_events_release ON public.handover_events
  USING ((status = 'pending') AND (release_required = true) AND (released_at IS NULL)
         AND ((SELECT public.has_permission('machines', 'release')) OR (SELECT public.has_permission('machines', 'configDept'))))
  WITH CHECK ((status = 'pending') AND (release_required = true) AND (released_at IS NOT NULL)
              AND (released_by = (SELECT auth.uid()))
              AND ((SELECT public.has_permission('machines', 'release')) OR (SELECT public.has_permission('machines', 'configDept'))));

ALTER POLICY machine_attachments_insert ON public.machine_attachments
  WITH CHECK ((uploaded_by = (SELECT auth.uid())) AND (SELECT public.has_permission('machines', 'finishTransfer'))
              AND public.machine_in_scope(machine_id));

ALTER POLICY pending_handover_items_insert ON public.pending_handover_items
  WITH CHECK ((raised_by = (SELECT auth.uid())) AND (SELECT public.has_permission('machines', 'accept'))
              AND public.machine_in_scope(machine_id));

ALTER POLICY pending_handover_items_insert_outward ON public.pending_handover_items
  WITH CHECK ((raised_by = (SELECT auth.uid())) AND (SELECT public.has_permission('outward', 'bom')));

ALTER POLICY pending_handover_items_receive ON public.pending_handover_items
  WITH CHECK ((status = 'open') AND (received_at IS NOT NULL) AND (received_by = (SELECT auth.uid()))
              AND (SELECT public.has_permission('machines', 'finishTransfer')));

ALTER POLICY pending_handover_items_resolve ON public.pending_handover_items
  WITH CHECK ((status = 'resolved') AND (resolved_by = (SELECT auth.uid()))
              AND (SELECT public.has_permission('machines', 'finishTransfer')));

ALTER POLICY users_select ON public.users
  USING ((id = (SELECT auth.uid())) OR (SELECT public.is_super_admin()) OR (SELECT public.has_permission('users', 'view')));

ALTER POLICY users_update ON public.users
  USING ((SELECT public.is_super_admin()) OR (id = (SELECT auth.uid())))
  WITH CHECK ((SELECT public.is_super_admin()) OR (id = (SELECT auth.uid())));

COMMIT;
