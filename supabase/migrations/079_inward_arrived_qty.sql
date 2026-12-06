-- ─────────────────────────────────────────────────────────────────────────────
-- 079 — receive_po: inward_log rows = the qty that ACTUALLY ARRIVED
-- Owner rule: an inward row = the qty that arrived. When a PO receive also fills
-- open pending shortfalls, the client sends qty = arrived − filled (stock to add),
-- and 075 wrote the inward row with that net qty (e.g. 7 instead of 10).
-- Change: each p_lines element may carry an optional "received" (what arrived,
-- must be >= qty; total per code <= ordered). Inward rows are shared out from the
-- received totals; stock still moves by "qty" exactly as before. Without
-- "received" (old clients, p_lines NULL) the behaviour is identical to 075.
-- The return value gains 'inward_qty': 'arrived' so the client can map inward_ids.
-- Additive: CREATE OR REPLACE of one function, same signature and grants.
-- No table, column, RLS or data change.
-- ─────────────────────────────────────────────────────────────────────────────
BEGIN;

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
  v_left      jsonb;                  -- 075: code -> received qty not yet put on an inward row
  v_rcv_qty   jsonb := '{}'::jsonb;   -- 079: code -> qty that ARRIVED (p_lines[].received, default = qty)
  v_rcv       numeric;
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
    -- 079: optional "received" = what arrived; "qty" stays the stock to add (arrived − filled into pending).
    v_rcv := COALESCE(NULLIF(li ->> 'received', '')::numeric, v_qty);
    IF v_rcv < v_qty THEN
      RAISE EXCEPTION 'Arrived quantity for % (%) cannot be less than the stock added (%)', v_code, v_rcv, v_qty USING ERRCODE = '22023';
    END IF;
    v_rcv_qty := v_rcv_qty || jsonb_build_object(v_code, COALESCE((v_rcv_qty ->> v_code)::numeric, 0) + v_rcv);
    IF (v_rcv_qty ->> v_code)::numeric > (v_po_qty ->> v_code)::numeric THEN
      RAISE EXCEPTION 'More of % arrived than ordered on % (% > %)', v_code, p_po_id,
        (v_rcv_qty ->> v_code), (v_po_qty ->> v_code) USING ERRCODE = '22023';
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
  -- 079: v_rcv_qty holds what ARRIVED per code (= qty when no "received" is sent,
  -- = ordered when p_lines is NULL), so the inward row is the arrived qty even when
  -- part of it went straight to pending shortfalls. Stock above still uses qty.
  v_left := v_rcv_qty;
  FOR li IN SELECT value FROM jsonb_array_elements(COALESCE(v_po.line_items, '[]'::jsonb)) LOOP
    v_code := NULLIF(btrim(COALESCE(li ->> 'code', '')), '');
    CONTINUE WHEN v_code IS NULL;
    -- 075: inward row = what actually arrived (partial receive), shared out
    -- across PO lines of the same code; nothing arrived -> no inward row.
    v_qty := LEAST(COALESCE(NULLIF(li ->> 'qty', '')::numeric, 0),
                   COALESCE((v_left ->> v_code)::numeric, 0));
    v_left := v_left || jsonb_build_object(v_code, COALESCE((v_left ->> v_code)::numeric, 0) - v_qty);
    CONTINUE WHEN v_qty <= 0;
    INSERT INTO public.inward_log (event_date, vendor, item_code, item_name, unit, qty, from_po, notes, created_by)
    VALUES (v_date, v_po.vendor, v_code, COALESCE(NULLIF(li ->> 'name', ''), v_code), NULLIF(li ->> 'unit', ''),
            v_qty, p_po_id,
            CASE WHEN v_qty < COALESCE(NULLIF(li ->> 'qty', '')::numeric, 0)
                 THEN 'Auto-received via ' || p_po_id || ' (short: ' || v_qty || ' of ' || (li ->> 'qty') || ')'
                 ELSE 'Auto-received via ' || p_po_id END,
            v_uid)
    RETURNING id INTO v_iid;
    v_inward := v_inward || to_jsonb(v_iid);
  END LOOP;

  RETURN jsonb_build_object('success', true, 'po_id', p_po_id, 'received_date', v_date,
                            'movements', v_moves, 'skipped', v_skipped, 'inward_ids', v_inward,
                            'inward_qty', 'arrived');
END $$;
REVOKE ALL ON FUNCTION public.receive_po(text, jsonb, date, jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.receive_po(text, jsonb, date, jsonb) TO authenticated;

COMMIT;
