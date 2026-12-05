-- 074_dev_audit_safety_rollback.sql — undo 074_dev_audit_safety.sql.
-- Restores the 053 record_stock_movement(), the 073 v_dept_roster view and the
-- 16 policies exactly as before 074; removes the 074 triggers and functions.
-- No row is touched. The sequence po_number_seq is kept (harmless; dropping it
-- would lose the counter if 074 is re-applied). Rows already written through
-- receive_po / fulfil_pending_on_inward stay.
-- NOTE: rolling back re-opens audit findings #1, #2, #4, #6, #7, #8. The app
-- (after PR db/074) falls back to its old client-side paths when these
-- functions are missing only for next_po_number; receive_po and
-- fulfil_pending_on_inward missing = PO receive / inward auto-fulfil errors.
-- Revert the app PR first, then run this.
BEGIN;

-- H. policies back to their pre-074 text
ALTER POLICY audit_select ON public.audit_log USING (dept_unscoped() OR (user_id = auth.uid()));
ALTER POLICY checklist_responses_insert ON public.checklist_responses
  WITH CHECK ((submitted_by = auth.uid()) AND (has_permission('machines','finishTransfer') OR has_permission('machines','accept') OR has_permission('machines','updateStage')) AND machine_in_scope(machine_id));
ALTER POLICY department_ratings_override ON public.department_ratings
  USING (has_permission('machines','configDept'))
  WITH CHECK (has_permission('machines','configDept') AND (overridden_by = auth.uid()));
ALTER POLICY signatures_insert_self ON public.employee_signatures WITH CHECK (user_id = auth.uid());
ALTER POLICY signatures_select_self ON public.employee_signatures USING (user_id = auth.uid());
ALTER POLICY signatures_update_self ON public.employee_signatures USING (user_id = auth.uid()) WITH CHECK (user_id = auth.uid());
ALTER POLICY handover_events_accept ON public.handover_events
  USING ((status = 'pending') AND (has_permission('machines','accept') OR has_permission('machines','finishTransfer')) AND (in_dept(to_department) OR in_dept(from_department)))
  WITH CHECK (((status = 'accepted') AND (accepted_by = auth.uid()) AND has_permission('machines','accept') AND in_dept(to_department) AND ((release_required IS NOT TRUE) OR (released_at IS NOT NULL)))
           OR ((status = 'cancelled') AND (sent_by = auth.uid()) AND has_permission('machines','finishTransfer') AND in_dept(from_department)));
ALTER POLICY handover_events_insert_sender ON public.handover_events
  WITH CHECK ((sent_by = auth.uid()) AND has_permission('machines','finishTransfer') AND in_dept(from_department));
ALTER POLICY handover_events_release ON public.handover_events
  USING ((status = 'pending') AND (release_required = true) AND (released_at IS NULL) AND (has_permission('machines','release') OR has_permission('machines','configDept')))
  WITH CHECK ((status = 'pending') AND (release_required = true) AND (released_at IS NOT NULL) AND (released_by = auth.uid()) AND (has_permission('machines','release') OR has_permission('machines','configDept')));
ALTER POLICY machine_attachments_insert ON public.machine_attachments
  WITH CHECK ((uploaded_by = auth.uid()) AND has_permission('machines','finishTransfer') AND machine_in_scope(machine_id));
ALTER POLICY pending_handover_items_insert ON public.pending_handover_items
  WITH CHECK ((raised_by = auth.uid()) AND has_permission('machines','accept') AND machine_in_scope(machine_id));
ALTER POLICY pending_handover_items_insert_outward ON public.pending_handover_items
  WITH CHECK ((raised_by = auth.uid()) AND has_permission('outward','bom'));
ALTER POLICY pending_handover_items_receive ON public.pending_handover_items
  WITH CHECK ((status = 'open') AND (received_at IS NOT NULL) AND (received_by = auth.uid()) AND has_permission('machines','finishTransfer'));
ALTER POLICY pending_handover_items_resolve ON public.pending_handover_items
  WITH CHECK ((status = 'resolved') AND (resolved_by = auth.uid()) AND has_permission('machines','finishTransfer'));
ALTER POLICY users_select ON public.users USING ((id = auth.uid()) OR is_super_admin() OR has_permission('users','view'));
ALTER POLICY users_update ON public.users USING (is_super_admin() OR (id = auth.uid())) WITH CHECK (is_super_admin() OR (id = auth.uid()));

-- G. v_dept_roster back to the 030/073 definition (owner rights, SELECT only)
CREATE OR REPLACE VIEW public.v_dept_roster WITH (security_invoker = false) AS
  SELECT u.id, u.username, u.full_name, u.status, u.departments FROM public.users u WHERE u.status = 'active';
REVOKE ALL ON public.v_dept_roster FROM PUBLIC, anon;
REVOKE INSERT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER ON public.v_dept_roster FROM authenticated;
GRANT SELECT ON public.v_dept_roster TO authenticated, service_role;
DROP FUNCTION IF EXISTS public.dept_roster();

-- F. triggers + privileges as before
DROP TRIGGER IF EXISTS audit_log_stamp_user ON public.audit_log;
DROP FUNCTION IF EXISTS public.audit_log_stamp_user();
DROP TRIGGER IF EXISTS item_history_stamp_user ON public.item_history;
DROP FUNCTION IF EXISTS public.item_history_stamp_user();
GRANT INSERT, UPDATE, DELETE, TRUNCATE ON public.stock_movements TO anon, authenticated;
GRANT INSERT, UPDATE, DELETE, TRUNCATE ON public.item_history    TO anon, authenticated;
GRANT INSERT, UPDATE, DELETE, TRUNCATE ON public.audit_log       TO anon, authenticated;

-- E, D, C. new functions
DROP FUNCTION IF EXISTS public.fulfil_pending_on_inward(text, jsonb);
DROP FUNCTION IF EXISTS public.next_po_number();
DROP FUNCTION IF EXISTS public.receive_po(text, jsonb, date, jsonb);

-- B. items guard
DROP TRIGGER IF EXISTS items_stock_guard ON public.items;
DROP FUNCTION IF EXISTS public.items_stock_guard();

-- A. record_stock_movement exactly as 053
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
BEGIN
  -- 2026-11-01: the anonymous key could call this. Now only an active user
  -- (or the service role) may, and the ledger records the real caller.
  IF NOT public.is_service_caller() THEN
    IF v_uid IS NULL OR NOT public.is_active_user() THEN
      RAISE EXCEPTION 'Not allowed to record stock movements' USING ERRCODE = '42501';
    END IF;
    SELECT COALESCE(full_name, username) INTO v_name FROM public.users WHERE id = v_uid;
    p_user_id   := v_uid;
    p_user_name := COALESCE(v_name, p_user_name);
  END IF;

  IF p_movement_type NOT IN (
    'purchase_in','production_issue','production_output',
    'manual_adjustment','sales_out','return_in','return_out'
  ) THEN
    RAISE EXCEPTION 'Invalid movement_type: %', p_movement_type USING ERRCODE = 'check_violation';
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

  UPDATE public.items SET stock = v_after, status = v_status, trend = v_trend WHERE id = v_item.id;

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
DROP FUNCTION IF EXISTS public.stock_movement_allowed(text, numeric);

COMMIT;
