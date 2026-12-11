-- ─────────────────────────────────────────────────────────────────────────────
-- 096 — PO partly received: a short receive keeps the PO open for the rest
-- Owner approval: 2026-12-11 11:47 "हाँ, तो आपको जो भी करने जैसा लग रहा है ना, सब कर दो"
-- (item 2 of the 11:45 list: partial receive keeps the PO open so the rest can be received later).
--
--   A. purchase_orders.status CHECK gains 'partial' (partly received). The old
--      list stays exactly as it was; only one value is added.
--   B. receive_po(): same signature, same grants, same refusals as 079, plus:
--        * the PO row is locked (SELECT … FOR UPDATE) before anything is read,
--          so two receipts of one PO run one after the other, never together;
--        * a 'partial' PO counts what earlier receipts brought in
--          (line_items[].receivedQty): each receipt may bring at most what is
--          STILL TO COME, so nothing can be received twice;
--        * optional p_lines[].before = what the caller's screen believes was
--          already received of that code; a different number in the database
--          (another device received in between) is refused, nothing written
--          (HINT 'stale_receipt');
--        * line_items[].receivedQty is saved by the function itself (total over
--          all receipts), and the status becomes 'received' when every coded
--          line is complete, else 'partial';
--        * the return value gains 'po_status' and 'line_items'.
--      Inward rows: one row per line for what arrived in THIS receipt, at most
--      what was still to come on that line (as 075/079, on the remaining qty).
--   C. purchase_orders_status_guard(): a browser user cannot set 'partial'
--      directly (only receive_po does), and only a Super Admin may move a
--      'partial' PO to another status (Reverse Receive) — same rule as
--      'received' in 080.
--   D. purchase_orders_received_qty_guard (new trigger): a browser user who is
--      not Super Admin cannot change how much of each item was received on a
--      PO (line_items[].receivedQty totals per code). Otherwise lowering it
--      would let the same goods be received again.
--
-- Additive: one CHECK widened, CREATE OR REPLACE of two functions (same
-- signatures), one new function + trigger. No column, RLS policy or data
-- change. Rollback steps: 096_po_partial_receive_rollback.sql.
-- Owner applies it; never applied by the builder.
-- ─────────────────────────────────────────────────────────────────────────────
SET lock_timeout = '5s';

BEGIN;

-- ═════════════════════════════════════════════════════════════════════════════
-- A. status CHECK + 'partial'
-- ═════════════════════════════════════════════════════════════════════════════
DO $$
DECLARE r record;
BEGIN
  -- The CHECK from 003 is unnamed in the file (Postgres named it); drop whichever
  -- CHECK on purchase_orders lists the statuses, then add the named one.
  FOR r IN SELECT conname FROM pg_constraint
            WHERE conrelid = 'public.purchase_orders'::regclass AND contype = 'c'
              AND pg_get_constraintdef(oid) ILIKE '%status%' AND pg_get_constraintdef(oid) ILIKE '%''received''%'
  LOOP
    EXECUTE format('ALTER TABLE public.purchase_orders DROP CONSTRAINT %I', r.conname);
  END LOOP;
END $$;
ALTER TABLE public.purchase_orders ADD CONSTRAINT purchase_orders_status_check CHECK (status IN
  ('draft','review','pending','approved','rejected','ordered','overdue','received','partial'));

-- Received qty per item code over the PO lines (lines without receivedQty count 0).
CREATE OR REPLACE FUNCTION public.po_received_by_code(p_lines jsonb)
RETURNS jsonb
LANGUAGE sql IMMUTABLE SET search_path = public, pg_temp AS $$
  SELECT COALESCE(jsonb_object_agg(code, total), '{}'::jsonb)
    FROM (SELECT btrim(li ->> 'code') AS code,
                 sum(COALESCE(NULLIF(li ->> 'receivedQty', '')::numeric, 0)) AS total
            FROM jsonb_array_elements(CASE WHEN jsonb_typeof(p_lines) = 'array' THEN p_lines ELSE '[]'::jsonb END) AS li
           WHERE NULLIF(btrim(COALESCE(li ->> 'code', '')), '') IS NOT NULL
           GROUP BY 1
          HAVING sum(COALESCE(NULLIF(li ->> 'receivedQty', '')::numeric, 0)) <> 0) t
$$;
REVOKE ALL ON FUNCTION public.po_received_by_code(jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.po_received_by_code(jsonb) TO authenticated;

-- ═════════════════════════════════════════════════════════════════════════════
-- B. receive_po — partial receipts
-- ═════════════════════════════════════════════════════════════════════════════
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
  v_po_qty    jsonb := '{}'::jsonb;   -- code -> qty STILL TO COME on the PO (ordered − received before)
  v_prev      jsonb := '{}'::jsonb;   -- 096: code -> qty received by earlier receipts (partial PO only)
  v_req_qty   jsonb := '{}'::jsonb;   -- code -> total qty requested in p_lines
  li          jsonb;
  v_code      text;
  v_qty       numeric;
  v_ord       numeric;
  v_got       numeric;
  v_res       jsonb;
  v_moves     jsonb := '[]'::jsonb;
  v_skipped   jsonb := '[]'::jsonb;
  v_inward    jsonb := '[]'::jsonb;
  v_iid       bigint;
  v_left      jsonb;                  -- code -> arrived qty not yet put on an inward row
  v_rcv_qty   jsonb := '{}'::jsonb;   -- code -> qty that ARRIVED in this receipt
  v_rcv       numeric;
  v_new_lines jsonb := '[]'::jsonb;   -- 096: line_items with the new receivedQty
  v_complete  boolean := true;
  v_status    text;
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

  -- 096: lock the row first. A second receipt (double tap, other device) waits here
  -- and then sees what this one saved.
  SELECT * INTO v_po FROM public.purchase_orders WHERE id = p_po_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Purchase order % not found', p_po_id USING ERRCODE = 'P0002';
  END IF;
  IF v_po.status = 'received' THEN
    RAISE EXCEPTION 'already received: % was already received — stock was not added again', p_po_id
      USING ERRCODE = 'P0001', HINT = 'already_received';
  END IF;
  IF v_po.status = 'partial' THEN
    v_prev := public.po_received_by_code(v_po.line_items);
  END IF;

  -- What is still to come per code.
  FOR li IN SELECT value FROM jsonb_array_elements(COALESCE(v_po.line_items, '[]'::jsonb)) LOOP
    v_code := NULLIF(btrim(COALESCE(li ->> 'code', '')), '');
    CONTINUE WHEN v_code IS NULL;
    v_qty  := COALESCE(NULLIF(li ->> 'qty', '')::numeric, 0);
    v_po_qty := v_po_qty || jsonb_build_object(v_code, COALESCE((v_po_qty ->> v_code)::numeric, 0) + v_qty);
  END LOOP;
  FOR v_code IN SELECT jsonb_object_keys(v_po_qty) LOOP
    v_po_qty := v_po_qty || jsonb_build_object(v_code,
      GREATEST(0, (v_po_qty ->> v_code)::numeric - COALESCE((v_prev ->> v_code)::numeric, 0)));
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
    -- 096: the screen saw a different "received before" → someone received in between.
    IF NULLIF(li ->> 'before', '') IS NOT NULL
       AND (li ->> 'before')::numeric IS DISTINCT FROM COALESCE((v_prev ->> v_code)::numeric, 0) THEN
      RAISE EXCEPTION '% changed on another device: % of % has % received now, this screen showed % — refresh and try again',
        p_po_id, v_code, p_po_id, COALESCE((v_prev ->> v_code)::numeric, 0), (li ->> 'before')
        USING ERRCODE = 'P0001', HINT = 'stale_receipt';
    END IF;
    IF v_qty < 0 THEN
      RAISE EXCEPTION 'Received quantity for % cannot be negative', v_code USING ERRCODE = '22023';
    END IF;
    v_rcv := COALESCE(NULLIF(li ->> 'received', '')::numeric, v_qty);
    IF v_rcv < v_qty THEN
      RAISE EXCEPTION 'Arrived quantity for % (%) cannot be less than the stock added (%)', v_code, v_rcv, v_qty USING ERRCODE = '22023';
    END IF;
    v_rcv_qty := v_rcv_qty || jsonb_build_object(v_code, COALESCE((v_rcv_qty ->> v_code)::numeric, 0) + v_rcv);
    IF (v_rcv_qty ->> v_code)::numeric > (v_po_qty ->> v_code)::numeric THEN
      RAISE EXCEPTION 'More of % arrived than still to come on % (% > %)', v_code, p_po_id,
        (v_rcv_qty ->> v_code), (v_po_qty ->> v_code) USING ERRCODE = '22023';
    END IF;
    v_req_qty := v_req_qty || jsonb_build_object(v_code, COALESCE((v_req_qty ->> v_code)::numeric, 0) + v_qty);
    IF (v_req_qty ->> v_code)::numeric > (v_po_qty ->> v_code)::numeric THEN
      RAISE EXCEPTION 'More of % than still to come on % (% > %)', v_code, p_po_id,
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

  -- Inward rows + new receivedQty per line: what arrived is shared out over the
  -- lines of each code, each line at most what is still to come on it.
  v_left := v_rcv_qty;
  FOR li IN SELECT value FROM jsonb_array_elements(COALESCE(v_po.line_items, '[]'::jsonb)) LOOP
    v_code := NULLIF(btrim(COALESCE(li ->> 'code', '')), '');
    IF v_code IS NULL THEN
      v_new_lines := v_new_lines || jsonb_build_array(li);
      CONTINUE;
    END IF;
    v_ord := COALESCE(NULLIF(li ->> 'qty', '')::numeric, 0);
    v_got := CASE WHEN v_po.status = 'partial' THEN LEAST(v_ord, GREATEST(0, COALESCE(NULLIF(li ->> 'receivedQty', '')::numeric, 0))) ELSE 0 END;
    v_qty := LEAST(GREATEST(0, v_ord - v_got), COALESCE((v_left ->> v_code)::numeric, 0));
    v_left := v_left || jsonb_build_object(v_code, COALESCE((v_left ->> v_code)::numeric, 0) - v_qty);
    v_new_lines := v_new_lines || jsonb_build_array(li || jsonb_build_object('receivedQty', v_got + v_qty));
    IF v_got + v_qty < v_ord THEN v_complete := false; END IF;
    CONTINUE WHEN v_qty <= 0;
    INSERT INTO public.inward_log (event_date, vendor, item_code, item_name, unit, qty, from_po, notes, created_by)
    VALUES (v_date, v_po.vendor, v_code, COALESCE(NULLIF(li ->> 'name', ''), v_code), NULLIF(li ->> 'unit', ''),
            v_qty, p_po_id,
            CASE WHEN v_qty < v_ord - v_got
                 THEN 'Auto-received via ' || p_po_id || ' (short: ' || v_qty || ' of ' || (v_ord - v_got) || ')'
                 ELSE 'Auto-received via ' || p_po_id END,
            v_uid)
    RETURNING id INTO v_iid;
    v_inward := v_inward || to_jsonb(v_iid);
  END LOOP;

  v_status := CASE WHEN v_complete THEN 'received' ELSE 'partial' END;
  UPDATE public.purchase_orders
     SET status        = v_status,
         received_date = v_date,
         line_items    = v_new_lines,
         activity_log  = COALESCE(p_activity_log,
                           COALESCE(activity_log, '[]'::jsonb) || jsonb_build_array(jsonb_build_object(
                             'action', 'Received', 'date', to_char(v_date, 'DD Mon YYYY'),
                             'note', CASE WHEN v_complete THEN 'Stock updated automatically'
                                          ELSE 'Stock updated with what arrived · PO stays open for the rest' END))),
         updated_at    = now()
   WHERE id = p_po_id;

  RETURN jsonb_build_object('success', true, 'po_id', p_po_id, 'received_date', v_date,
                            'movements', v_moves, 'skipped', v_skipped, 'inward_ids', v_inward,
                            'inward_qty', 'arrived', 'po_status', v_status, 'line_items', v_new_lines);
END $$;
REVOKE ALL ON FUNCTION public.receive_po(text, jsonb, date, jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.receive_po(text, jsonb, date, jsonb) TO authenticated;

-- ═════════════════════════════════════════════════════════════════════════════
-- C. status guard (080) + 'partial'
-- ═════════════════════════════════════════════════════════════════════════════
CREATE OR REPLACE FUNCTION public.purchase_orders_status_guard()
RETURNS trigger
LANGUAGE plpgsql SET search_path = public, pg_temp AS $$
BEGIN
  -- receive_po() (SECURITY DEFINER -> current_user is the owner), the service
  -- role and migrations / SQL editor are not browser roles: let them through.
  IF current_user NOT IN ('authenticated', 'anon') OR public.is_service_caller() THEN
    RETURN NEW;
  END IF;

  IF TG_OP = 'INSERT' THEN
    IF NEW.status IN ('received', 'partial') THEN
      RAISE EXCEPTION 'A purchase order becomes "received" only through Receive (stock is added there)'
        USING ERRCODE = '42501';
    END IF;
    RETURN NEW;
  END IF;

  -- UPDATE
  IF NEW.status = 'received' AND OLD.status IS DISTINCT FROM 'received' THEN
    RAISE EXCEPTION 'A purchase order becomes "received" only through Receive (stock is added there)'
      USING ERRCODE = '42501';
  END IF;
  IF NEW.status = 'partial' AND OLD.status IS DISTINCT FROM 'partial' THEN
    RAISE EXCEPTION 'A purchase order becomes "partly received" only through Receive (stock is added there)'
      USING ERRCODE = '42501';
  END IF;
  IF OLD.status IN ('received', 'partial') AND NEW.status IS DISTINCT FROM OLD.status
     AND NOT public.is_super_admin() THEN
    RAISE EXCEPTION 'Only a Super Admin can reverse a received purchase order'
      USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.purchase_orders_status_guard() FROM PUBLIC, anon, authenticated;
-- (the 080 trigger keeps calling this function; it is not recreated)

-- ═════════════════════════════════════════════════════════════════════════════
-- D. received qty guard (new)
-- ═════════════════════════════════════════════════════════════════════════════
CREATE OR REPLACE FUNCTION public.purchase_orders_received_qty_guard()
RETURNS trigger
LANGUAGE plpgsql SET search_path = public, pg_temp AS $$
BEGIN
  IF current_user NOT IN ('authenticated', 'anon') OR public.is_service_caller() THEN
    RETURN NEW;
  END IF;
  IF public.po_received_by_code(NEW.line_items) IS DISTINCT FROM public.po_received_by_code(OLD.line_items)
     AND NOT public.is_super_admin() THEN
    RAISE EXCEPTION 'The received quantity of a purchase order changes only through Receive (or Super Admin''s Reverse Receive)'
      USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.purchase_orders_received_qty_guard() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS purchase_orders_received_qty_guard ON public.purchase_orders;
CREATE TRIGGER purchase_orders_received_qty_guard
  BEFORE UPDATE OF line_items ON public.purchase_orders
  FOR EACH ROW EXECUTE FUNCTION public.purchase_orders_received_qty_guard();

COMMIT;
