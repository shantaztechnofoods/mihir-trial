-- 124_prodhead_full_mt.sql — the Production Head gets FULL Machine Tracker authority (owner 2027-01-01).
--   18:39 "ये सब तो वही करेंगे कंप्लीट और इश्यू डिपार्टमेंट में जो काम करते हैं, बट एक अथॉरिटी भी होनी चाहिए ... प्रोडक्शन हेड के पास ...
--          प्रोडक्शन हेड के पास सारी अथॉरिटी रहनी चाहिए मशीन ट्रैकर की"
--   18:37 "production head me rack view sab me he vesa hi hona chahie" (Fill Rack / Direct Production like Admin / Store / Assembly)
--
-- Departments keep doing their own accept / finish / job work; ONLY "who may" widens, for the role 'Production Head':
--   1. roles 'Production Head': machines.accept, machines.finishTransfer, outward.bom = true (NOT pending.fulfill: that is
--      Pending Stock give-material / fulfil / pending_log delete — review 2027-01-01; outward.bom covers the Machine Tracker need)
--      (machines.release and machines.dispatch were already true; updateStage (stage jump), configDept (department set-up,
--      admin pull-back / cancel), acceptReady (owner rule 15: Accept into Ready is admin-only by default) stay as they are).
--      The Production Head is already unscoped in the database (dept_unscoped(): machines.release), so with these keys every
--      existing policy passes for every department: handover_events_insert_sender / _accept (accept into Ready still needs
--      acceptReady — restrictive policy 110 untouched), pending_handover_items_resolve / _receive / _insert,
--      machine_update, machine_hold_guard (hold), checklist_responses, department_ratings, machine_attachments,
--      receive_pending_part (dept_unscoped branch), mt_take_from_rack, machine_insert / Fill Rack (outward.bom).
--   2. fit_pending_part(): one added OR branch — finishTransfer + dept_unscoped() + NO department of one's own — because its
--      department check reads users.departments only (empty for a Production Head). A departmented login given release keeps
--      its department rule. Every other line of the function is unchanged.
-- Process rules are unchanged: signature on Accept, checklist + reasons on Finish & Transfer, hold blocks, Ready only through
-- the Trial Certificate, open jobs block Trial → Ready. Every row the Production Head writes carries his own user id
-- (sent_by / accepted_by / resolved_by / received_by / fitted_by) and the audit log records his name and role.
-- No policy, constraint, column or existing data row other than the one roles row is changed. Rollback file kept as documentation.

UPDATE public.roles
   SET actions = jsonb_set(jsonb_set(jsonb_set(COALESCE(actions, '{}'::jsonb),
         '{machines,accept}', 'true'::jsonb, true),
         '{machines,finishTransfer}', 'true'::jsonb, true),
         '{outward,bom}', 'true'::jsonb, true)
 WHERE key = 'Production Head';

CREATE OR REPLACE FUNCTION public.fit_pending_part(p_item_id bigint, p_qty numeric, p_receipt_id bigint DEFAULT NULL::bigint, p_department text DEFAULT NULL::text, p_notes text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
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
         -- 124 (owner 2027-01-01 18:39): the Production Head (unscoped, no department of his own) fits a part for any department
         OR (public.has_permission('machines', 'finishTransfer') AND public.dept_unscoped() AND cardinality(v_depts) = 0)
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
$function$;
