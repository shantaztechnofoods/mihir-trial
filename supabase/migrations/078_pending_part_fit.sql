-- ════════════════════════════════════════════════════════════════════════════
-- 078_pending_part_fit.sql — issue a received pending part to its machine
-- ════════════════════════════════════════════════════════════════════════════
-- PR #408 makes "Part received" on a pending job also issue that quantity OUT
-- to the machine (the part arrived AND was fitted). receive_pending_part (058)
-- books it INTO stock (purchase_in). The issue OUT was done from the client
-- with record_stock_movement('production_issue') + an outward_log BOM row, and
-- both are refused for a floor user who holds only Finish & Transfer
-- (074: production_issue needs outward.* / pending.fulfill / inventory.adjust /
-- inward.submit; outward_log INSERT needs outward.bom / outward.manual). The
-- part then stayed in stock and the client showed "ask Stores to issue it".
--
-- This file adds ONE function, fit_pending_part(), that does the issue OUT in
-- one transaction for exactly the users who may mark that job's part received:
--   * super admin / Admin: any job;
--   * anyone else: Finish & Transfer AND the job's ASSIGNED department is one
--     of theirs (an unassigned job: the machine's current department) — the
--     #408 client rule canActOnPendingJob(action "receive");
--   * a Stores job: also a user who holds inward.submit (same #408 rule).
-- Limits: the quantity is at most what was received INTO stock on that job and
-- not yet fitted; one fit per receipt (a retry of the same receipt returns
-- already_fitted and moves nothing). The job row is locked, so two devices
-- cannot both issue the same quantity.
-- Writes: stock_movements/item_history (record_stock_movement, production_issue,
-- reference_type 'pending_fit', with app.stock_rpc_caller like receive_po),
-- an outward_log BOM row under the machine serial (so Remove From Rack still
-- returns the part), a pending_item_fits row and an audit_log row
-- (type 'pending_item_fitted').
--
-- Additive: one new table, one new function. No existing row, policy or
-- function is changed. Rollback: 078_pending_part_fit_rollback.sql
-- ════════════════════════════════════════════════════════════════════════════
BEGIN;

-- ── A. permanent record of each fit ──────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.pending_item_fits (
  id                    bigserial    PRIMARY KEY,
  pending_item_id       bigint       NOT NULL REFERENCES public.pending_handover_items(id) ON DELETE CASCADE,
  receipt_id            bigint       REFERENCES public.pending_item_receipts(id) ON DELETE CASCADE,
  machine_id            bigint       NOT NULL,
  item_code             text         NOT NULL,
  qty                   numeric      NOT NULL CHECK (qty > 0),
  issue_id              bigint,
  outward_id            bigint,
  stock_after           numeric,
  fitted_at             timestamptz  NOT NULL DEFAULT now(),
  fitted_by             uuid         REFERENCES auth.users(id) ON DELETE SET NULL,
  fitted_by_name        text,
  fitted_in_department  text,
  notes                 text,
  CONSTRAINT pending_item_fits_receipt_once UNIQUE (receipt_id)
);
CREATE INDEX IF NOT EXISTS pending_item_fits_item_idx ON public.pending_item_fits (pending_item_id);
COMMENT ON TABLE public.pending_item_fits IS
  '078: a received pending part issued OUT to its machine. Only fit_pending_part() writes here; one row per receipt.';

ALTER TABLE public.pending_item_fits ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS pending_item_fits_select ON public.pending_item_fits;
CREATE POLICY pending_item_fits_select ON public.pending_item_fits
  FOR SELECT TO authenticated USING ((SELECT public.is_active_user()));
-- No INSERT / UPDATE / DELETE policy: only fit_pending_part() writes here.
REVOKE ALL ON public.pending_item_fits FROM PUBLIC, anon;
REVOKE INSERT, UPDATE, DELETE, TRUNCATE ON public.pending_item_fits FROM authenticated;
GRANT SELECT ON public.pending_item_fits TO authenticated;
REVOKE ALL ON SEQUENCE public.pending_item_fits_id_seq FROM PUBLIC, anon, authenticated;

-- Same guard as pending_item_receipts (054): even a direct write by an app role is refused.
CREATE OR REPLACE FUNCTION public.pending_item_fits_guard() RETURNS trigger
LANGUAGE plpgsql SET search_path = public, pg_temp AS $$
BEGIN
  IF current_user IN ('authenticated', 'anon') THEN
    RAISE EXCEPTION 'Fit records cannot be changed or deleted.' USING ERRCODE = '42501';
  END IF;
  RETURN COALESCE(NEW, OLD);
END;
$$;
REVOKE ALL ON FUNCTION public.pending_item_fits_guard() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS pending_item_fits_guard ON public.pending_item_fits;
CREATE TRIGGER pending_item_fits_guard
  BEFORE UPDATE OR DELETE ON public.pending_item_fits
  FOR EACH ROW EXECUTE FUNCTION public.pending_item_fits_guard();

-- ── B. fit_pending_part() ────────────────────────────────────────────────────
-- p_item_id    pending_handover_items.id
-- p_qty        quantity to issue to the machine (> 0)
-- p_receipt_id the receipt this fit belongs to (the receipt_id that
--              receive_pending_part returned). Recommended: makes a retry a
--              no-op. NULL = fit against the job's unfitted received total.
-- p_department the actor's department, recorded on the outward row and fit row.
-- Returns { success, fitted, already_fitted, fit_id, qty, issue_id, outward_id,
--           stock_after, fitted_total, fittable_left }.
CREATE OR REPLACE FUNCTION public.fit_pending_part(
  p_item_id    bigint,
  p_qty        numeric,
  p_receipt_id bigint DEFAULT NULL,
  p_department text   DEFAULT NULL,
  p_notes      text   DEFAULT NULL
) RETURNS jsonb
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = public AS $fn$
DECLARE
  v_uid       uuid := auth.uid();
  v_user      public.users%ROWTYPE;
  v_name      text;
  v_job       public.pending_handover_items%ROWTYPE;
  v_mach      public.machine_log%ROWTYPE;
  v_item      public.items%ROWTYPE;
  v_rcpt      public.pending_item_receipts%ROWTYPE;
  v_depts     text[];
  v_owner     text;
  v_ok        boolean := false;
  v_inwarded  numeric;
  v_fitted    numeric;
  v_left      numeric;
  v_existing  public.pending_item_fits%ROWTYPE;
  v_dept      text := NULLIF(btrim(COALESCE(p_department, '')), '');
  v_notes     text := NULLIF(btrim(COALESCE(p_notes, '')), '');
  v_issue_id  bigint;
  v_res       jsonb;
  v_after     numeric;
  v_out_id    bigint;
  v_fit_id    bigint;
  v_label     text;
BEGIN
  -- Who is calling.
  IF v_uid IS NULL OR NOT public.is_active_user() THEN
    RAISE EXCEPTION 'Not allowed to issue a part to a machine' USING ERRCODE = '42501';
  END IF;
  SELECT * INTO v_user FROM public.users WHERE id = v_uid;
  v_name  := COALESCE(v_user.full_name, v_user.username, 'User');
  v_depts := COALESCE(v_user.departments, '{}'::text[]);

  IF p_qty IS NULL OR p_qty <= 0 THEN
    RAISE EXCEPTION 'Enter the quantity that was fitted' USING ERRCODE = '22023';
  END IF;

  -- Lock the job: every fit of the same job runs one after the other.
  SELECT * INTO v_job FROM public.pending_handover_items WHERE id = p_item_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Pending job not found' USING ERRCODE = 'P0002'; END IF;
  SELECT * INTO v_mach FROM public.machine_log WHERE id = v_job.machine_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'The machine of this pending job was not found' USING ERRCODE = 'P0002'; END IF;

  -- Same rule as #408 canActOnPendingJob(action "receive"): admin any job;
  -- otherwise Finish & Transfer and the ASSIGNED department (unassigned job:
  -- the machine's department now) is one of the caller's; a Stores job also
  -- for a stock-inward user.
  IF v_user.role_key IN ('super_admin', 'Admin') THEN
    v_ok := true;
  ELSE
    v_owner := COALESCE(NULLIF(btrim(COALESCE(v_job.assigned_department, '')), ''),
                        NULLIF(btrim(COALESCE(v_mach.current_department, '')), ''));
    v_ok := (public.has_permission('machines', 'finishTransfer')
             AND v_owner IS NOT NULL AND public.eff_dept(v_owner) = ANY (v_depts))
         OR (COALESCE(v_job.assigned_department, '') = 'Stores' AND public.has_permission('inward', 'submit'));
  END IF;
  IF NOT v_ok THEN
    RAISE EXCEPTION 'You can only issue parts for your own department''s jobs' USING ERRCODE = '42501';
  END IF;

  IF v_job.item_code IS NULL OR btrim(v_job.item_code) = '' THEN
    RAISE EXCEPTION 'This pending job has no item code — nothing to issue from stock' USING ERRCODE = '22023';
  END IF;
  SELECT * INTO v_item FROM public.items WHERE code = v_job.item_code;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Item % is not in the Item Master — nothing to issue from stock', v_job.item_code USING ERRCODE = '22023';
  END IF;

  -- One fit per receipt: a retry of the same receipt moves nothing.
  IF p_receipt_id IS NOT NULL THEN
    SELECT * INTO v_rcpt FROM public.pending_item_receipts WHERE id = p_receipt_id;
    IF NOT FOUND OR v_rcpt.pending_item_id <> v_job.id THEN
      RAISE EXCEPTION 'Receipt % does not belong to this pending job', p_receipt_id USING ERRCODE = '22023';
    END IF;
    SELECT * INTO v_existing FROM public.pending_item_fits WHERE receipt_id = p_receipt_id;
    IF FOUND THEN
      RETURN jsonb_build_object('success', true, 'fitted', true, 'already_fitted', true,
        'fit_id', v_existing.id, 'qty', v_existing.qty, 'issue_id', v_existing.issue_id,
        'outward_id', v_existing.outward_id, 'stock_after', v_existing.stock_after);
    END IF;
    IF NOT v_rcpt.stock_inwarded THEN
      RAISE EXCEPTION 'This receipt did not add stock — nothing to issue' USING ERRCODE = '22023';
    END IF;
    IF p_qty > v_rcpt.qty_received THEN
      RAISE EXCEPTION 'Only % was received on this receipt — you entered %', v_rcpt.qty_received, p_qty USING ERRCODE = '22023';
    END IF;
  END IF;

  -- Cap: never more than was received INTO stock on this job, minus what was already fitted.
  SELECT COALESCE(sum(qty_received), 0) INTO v_inwarded
    FROM public.pending_item_receipts WHERE pending_item_id = v_job.id AND stock_inwarded;
  SELECT COALESCE(sum(qty), 0) INTO v_fitted
    FROM public.pending_item_fits WHERE pending_item_id = v_job.id;
  v_left := GREATEST(v_inwarded - v_fitted, 0);
  IF p_receipt_id IS NULL AND v_left = 0 AND v_inwarded > 0 THEN
    -- Everything received is already fitted: same call again moves nothing.
    RETURN jsonb_build_object('success', true, 'fitted', true, 'already_fitted', true, 'qty', 0,
      'fitted_total', v_fitted, 'fittable_left', 0);
  END IF;
  IF p_qty > v_left THEN
    RAISE EXCEPTION 'Only % received on this job is still to be issued — you entered %', v_left, p_qty USING ERRCODE = '22023';
  END IF;

  -- Stock OUT. This function already checked who may do it (as receive_po does).
  v_issue_id := (extract(epoch FROM clock_timestamp()) * 1000)::bigint;
  v_label    := COALESCE(v_mach.bom_key, '') || CASE WHEN COALESCE(v_mach.serial_no, '') <> '' THEN ' [' || v_mach.serial_no || ']' ELSE '' END;
  PERFORM set_config('app.stock_rpc_caller', 'on', true);
  v_res := public.record_stock_movement(
    v_job.item_code, 'production_issue', -p_qty, 'pending_fit', COALESCE(p_receipt_id, v_job.id)::text,
    'Pending part issued (received): ' || v_label || ' — job #' || v_job.id || COALESCE(' · ' || v_notes, ''),
    v_uid, v_name);
  PERFORM set_config('app.stock_rpc_caller', 'off', true);
  v_after := (v_res ->> 'after_stock')::numeric;

  -- BOM outward row under the machine serial (what the client's "Issue now" writes),
  -- so Remove From Rack / reports see the part as issued to this machine.
  INSERT INTO public.outward_log (event_date, type, ref, label, units, dept, serial_no, issue_id, items, note, created_by)
  VALUES ((now() AT TIME ZONE 'Asia/Kolkata')::date, 'bom', COALESCE(NULLIF(v_mach.bom_key, ''), v_job.item_code),
          'Pending part fitted', 1, v_dept, NULLIF(v_mach.serial_no, ''), v_issue_id,
          jsonb_build_array(jsonb_build_object(
            'code', v_item.code, 'name', v_item.name, 'unit', v_item.unit, 'category', v_item.category,
            'required', p_qty, 'issueQty', p_qty, 'pendingQty', 0)),
          'Pending part received and fitted to ' || COALESCE(NULLIF(v_mach.serial_no, ''), v_mach.bom_key, 'machine')
            || CASE WHEN COALESCE(v_mach.rack_slot, '') <> '' THEN ' (rack ' || v_mach.rack_slot || ')' ELSE '' END,
          v_uid)
  RETURNING id INTO v_out_id;

  INSERT INTO public.pending_item_fits
    (pending_item_id, receipt_id, machine_id, item_code, qty, issue_id, outward_id, stock_after,
     fitted_by, fitted_by_name, fitted_in_department, notes)
  VALUES
    (v_job.id, p_receipt_id, v_job.machine_id, v_job.item_code, p_qty, v_issue_id, v_out_id, v_after,
     v_uid, v_name, v_dept, v_notes)
  RETURNING id INTO v_fit_id;

  INSERT INTO public.audit_log (user_id, user_name, user_role, type, module, action, ref, item_code, item_name, serial_no, qty, details)
  VALUES (v_uid, v_name, v_user.role_key, 'pending_item_fitted', 'Machine',
          'Pending part fitted on receipt: ' || COALESCE(v_item.name, v_job.item_code) || ' × ' || p_qty || ' → ' || v_label,
          v_mach.bom_key, v_item.code, v_item.name, NULLIF(v_mach.serial_no, ''), p_qty,
          jsonb_build_object('itemId', v_job.id, 'receiptId', p_receipt_id, 'machineId', v_job.machine_id,
                             'fitId', v_fit_id, 'issueId', v_issue_id, 'outwardId', v_out_id,
                             'slotId', v_mach.rack_slot, 'stockAfter', v_after,
                             'department', v_dept, 'via', 'fit_pending_part'));

  RETURN jsonb_build_object('success', true, 'fitted', true, 'already_fitted', false,
    'fit_id', v_fit_id, 'qty', p_qty, 'issue_id', v_issue_id, 'outward_id', v_out_id,
    'stock_after', v_after, 'fitted_total', v_fitted + p_qty, 'fittable_left', v_left - p_qty);
END;
$fn$;
REVOKE ALL ON FUNCTION public.fit_pending_part(bigint, numeric, bigint, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.fit_pending_part(bigint, numeric, bigint, text, text) TO authenticated;

COMMIT;
