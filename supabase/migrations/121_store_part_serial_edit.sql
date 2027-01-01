-- ════════════════════════════════════════════════════════════════════════════
-- 121 — The store may see every department, correct / add PART serial numbers (critical parts) and add a pending job
-- ════════════════════════════════════════════════════════════════════════════
-- Owner, chat 2027-01-01 10:34: "सीरियल भी देख सकना चाहिए वो ... तो सीरियल में एडिट भी कर सकना
-- चाहिए। ठीक है, वो पुराने गलत डाले थे ना, वो नए वाले उनसे डलवाऊंगा तो वो भी कर सकना चाहिए।"
-- On top of 103 (Admin / Super Admin correct / add a critical serial, change the main serial).
--
-- 1. store_part_serial_editor()  NEW. True for the CALLER only when the account is active,
--    has outward.bom AND (inward.submit OR 'Stores' in its departments) — the same
--    "Stores-side" rule as 077 / pending_can_act. Default roles: Store Manager only
--    (Production has outward.bom but not inward.submit). Callable by authenticated: it
--    reveals only the caller's own right; the app uses it to know this file is applied.
-- 2. correct_critical_serial(...) and add_critical_serial(...)  SAME bodies as 103; the
--    caller check also lets a store_part_serial_editor() in. Every duplicate rule
--    (critical_serial_holder / the 084 checks), the stale-screen check, the reason rule
--    and the audit row stay; the audit line names "Stores" for a store login.
-- 3. store_raise_pending_item(...)  NEW (owner 2027-01-01 09:54: "ऐड पेंडिंग और जो काम बाकी वो दिखेंगे"). The store
--    desk's Add pending: inserts ONE open pending job on a machine for the caller who passes
--    store_part_serial_editor() (active; outward.bom AND inward.submit / Stores department). raised_by =
--    the caller, raised_in_department = 'Stores', no hand-over id; kind fault / owed only; assigned to
--    Assembly / Mechanical / Electrical / Trial / Stores; the machine must exist, be active (not Ready,
--    completed or dispatched) and not ON HOLD (the app's refuseIfHeld rule). Description required
--    (1000 chars at most), qty >= 0. Returns the new row (jsonb). The app writes its usual
--    pending_item_raised audit row after it, as for every other job. The RLS insert policies are NOT
--    changed: this is the only new way in, and only for a Stores-side login.
-- 4. READ ACCESS WIDENED for the store (owner 09:54 "हर डिपार्टमेंट का ... देख सकेगा"; 12:11 "पीयूष के आईडी खोला ...
--    जो रैक असेंबल हो चुके हैं वो दिख नहीं रहे"). On Live a Store Manager (no department) could not SELECT a machine
--    in Assembly / Mechanical / ... or its hand-overs (machine_select / handover_events_select_authenticated are
--    department-scoped), so an Assembled rack machine showed EMPTY in the Production Rack View and the store desk
--    tiles were empty. Three NEW permissive SELECT-only policies for a store_part_serial_editor() caller:
--      machine_log_store_read ON machine_log, handover_events_store_read ON handover_events,
--      pending_handover_items_store_read ON pending_handover_items (receipts follow through their own policy);
--    USING has_permission('outward','bom') AND (has_permission('inward','submit') OR 'Stores' in my_departments()) —
--    the same names / expression the owner's emergency fix put on Live at 12:33 (this file re-creates them).
--    READ ONLY: no INSERT / UPDATE / DELETE policy is added or changed; every existing policy is left as it is.
--    This is an RLS change (CLAUDE.md §5) — it needs the owner's / a human review before it is applied.
-- NOT changed: change_machine_serial (the machine's MAIN serial, BOM, identity) stays
-- Admin / Super Admin only; machine_log_update_guard is untouched.
-- Additive: two new functions + two function bodies replaced + three new SELECT-only policies. No table or trigger
-- change, no existing policy changed; no row is changed by applying this file.
-- Guard: aborts, applying nothing, when 103 is not applied (critical_serial_holder missing).
-- Rollback (documentation only, never run): 121_store_part_serial_edit_rollback.sql
-- Tests: tests/db/121_store_part_serial_edit_tests.sql, tests/storeDeskDepts.test.mjs
-- ════════════════════════════════════════════════════════════════════════════
BEGIN;

DO $$
BEGIN
  IF to_regprocedure('public.critical_serial_holder(text,text)') IS NULL THEN
    RAISE EXCEPTION '121 aborted: migration 103 is not applied (critical_serial_holder missing) — nothing was applied.';
  END IF;
END $$;

CREATE OR REPLACE FUNCTION public.store_part_serial_editor() RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT EXISTS (SELECT 1 FROM public.users u WHERE u.id = auth.uid() AND u.status = 'active')
     AND public.has_permission('outward', 'bom')
     AND (public.has_permission('inward', 'submit') OR 'Stores' = ANY (coalesce(public.my_departments()::text[], '{}'::text[])));
$$;
REVOKE ALL ON FUNCTION public.store_part_serial_editor() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.store_part_serial_editor() TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.correct_critical_serial(
  p_machine_id bigint,
  p_source     text,
  p_record_id  bigint,
  p_item_code  text,
  p_old_serial text,
  p_new_serial text,
  p_reason     text
) RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $fn$
DECLARE
  v_uid    uuid := auth.uid();
  v_user   record;
  v_m      record;
  v_code   text := btrim(coalesce(p_item_code, ''));
  v_old    text := btrim(coalesce(p_old_serial, ''));
  v_new    text := btrim(coalesce(p_new_serial, ''));
  v_reason text := btrim(coalesce(p_reason, ''));
  v_row    record;
  v_items  jsonb;
  v_ver    jsonb;
  v_i      int;
  v_j      int;
  v_found  boolean := false;
  v_name   text := '';
  v_dup    text;
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'Not authenticated' USING ERRCODE = '42501'; END IF;
  SELECT id, username, full_name, role_key, status INTO v_user FROM public.users WHERE id = v_uid;
  IF v_user.id IS NULL OR v_user.status IS DISTINCT FROM 'active' OR v_user.role_key IS NULL
     OR (v_user.role_key NOT IN ('super_admin', 'Admin') AND NOT public.store_part_serial_editor()) THEN
    RAISE EXCEPTION 'Only an Admin or Super Admin can correct a serial number' USING ERRCODE = '42501';
  END IF;

  IF v_code = '' OR v_old = '' THEN RAISE EXCEPTION 'Part and old serial number are required' USING ERRCODE = '22023'; END IF;
  IF v_new = '' THEN RAISE EXCEPTION 'Type the correct serial number' USING ERRCODE = '22023'; END IF;
  IF length(v_new) > 80 THEN RAISE EXCEPTION 'Serial number is too long (80 characters at most)' USING ERRCODE = '22023'; END IF;
  IF v_new = v_old THEN RAISE EXCEPTION 'The new serial number is the same as the old one' USING ERRCODE = '22023'; END IF;
  IF length(regexp_replace(v_reason, '[^[:alnum:]]', '', 'g')) < 3 THEN
    RAISE EXCEPTION 'Write the reason for the correction (3 letters or more)' USING ERRCODE = '22023';
  END IF;

  SELECT id, bom_key, serial_no, issue_id INTO v_m FROM public.machine_log WHERE id = p_machine_id;
  IF v_m.id IS NULL THEN RAISE EXCEPTION 'Machine not found' USING ERRCODE = 'P0002'; END IF;

  -- Duplicate: the same part (item code) already carries the new serial anywhere
  -- (a case-only change of this very serial is not a duplicate).
  IF lower(v_new) <> lower(v_old) THEN
    SELECT coalesce(nullif(o.serial_no, ''), o.ref) INTO v_dup
      FROM public.outward_log o, jsonb_array_elements(CASE WHEN jsonb_typeof(o.items) = 'array' THEN o.items ELSE '[]'::jsonb END) it
     WHERE it->>'code' = v_code
       AND EXISTS (SELECT 1 FROM jsonb_array_elements_text(CASE WHEN jsonb_typeof(it->'criticalInput'->'serials') = 'array' THEN it->'criticalInput'->'serials' ELSE '[]'::jsonb END) s WHERE lower(btrim(s)) = lower(v_new))
     LIMIT 1;
    IF v_dup IS NULL THEN
      SELECT coalesce(nullif(ml.serial_no, ''), 'machine ' || r.machine_id) INTO v_dup
        FROM public.pending_item_receipts r LEFT JOIN public.machine_log ml ON ml.id = r.machine_id
       WHERE r.item_code = v_code
         AND EXISTS (SELECT 1 FROM jsonb_array_elements_text(CASE WHEN jsonb_typeof(r.verification->'serials') = 'array' THEN r.verification->'serials' ELSE '[]'::jsonb END) s WHERE lower(btrim(s)) = lower(v_new))
       LIMIT 1;
    END IF;
    IF v_dup IS NULL THEN
      SELECT coalesce(nullif(ml.serial_no, ''), 'machine ' || p.machine_id) INTO v_dup
        FROM public.pending_handover_items p LEFT JOIN public.machine_log ml ON ml.id = p.machine_id
       WHERE p.item_code = v_code AND lower(btrim(coalesce(p.part_serial_no, ''))) = lower(v_new)
       LIMIT 1;
    END IF;
    IF v_dup IS NULL THEN
      SELECT coalesce(nullif(a.serial_no, ''), a.ref, 'a Pending Stock hand-out') INTO v_dup
        FROM public.audit_log a
       WHERE a.type = 'pending_fulfilled' AND a.item_code = v_code
         AND EXISTS (SELECT 1 FROM jsonb_array_elements_text(CASE WHEN jsonb_typeof(a.details->'criticalInput'->'serials') = 'array' THEN a.details->'criticalInput'->'serials' ELSE '[]'::jsonb END) s WHERE lower(btrim(s)) = lower(v_new))
       LIMIT 1;
    END IF;
    IF v_dup IS NOT NULL THEN
      RAISE EXCEPTION 'Serial % is already recorded for this part on %', v_new, v_dup USING ERRCODE = '23505';
    END IF;
  END IF;

  IF p_source = 'outward' THEN
    SELECT * INTO v_row FROM public.outward_log o
     WHERE (o.issue_id = p_record_id OR (o.issue_id IS NULL AND o.id = p_record_id))
       AND ((v_m.issue_id IS NOT NULL AND (o.issue_id = v_m.issue_id OR (o.issue_id IS NULL AND o.id = v_m.issue_id)))
            OR (o.ref = v_m.bom_key AND coalesce(v_m.serial_no, '') <> '' AND o.serial_no = v_m.serial_no))
       AND EXISTS (SELECT 1 FROM jsonb_array_elements(CASE WHEN jsonb_typeof(o.items) = 'array' THEN o.items ELSE '[]'::jsonb END) it
                    WHERE it->>'code' = v_code
                      AND EXISTS (SELECT 1 FROM jsonb_array_elements_text(CASE WHEN jsonb_typeof(it->'criticalInput'->'serials') = 'array' THEN it->'criticalInput'->'serials' ELSE '[]'::jsonb END) s WHERE btrim(s) = v_old))
     ORDER BY o.id
     FOR UPDATE;
    IF v_row.id IS NULL THEN RAISE EXCEPTION 'The BOM issue record of this machine was not found' USING ERRCODE = 'P0002'; END IF;
    v_items := v_row.items;
    FOR v_i IN 0 .. jsonb_array_length(v_items) - 1 LOOP
      EXIT WHEN v_found;
      CONTINUE WHEN v_items->v_i->>'code' IS DISTINCT FROM v_code OR jsonb_typeof(v_items->v_i->'criticalInput'->'serials') IS DISTINCT FROM 'array';
      FOR v_j IN 0 .. jsonb_array_length(v_items->v_i->'criticalInput'->'serials') - 1 LOOP
        IF btrim(v_items->v_i->'criticalInput'->'serials'->>v_j) = v_old THEN
          v_items := jsonb_set(v_items, ARRAY[v_i::text, 'criticalInput', 'serials', v_j::text], to_jsonb(v_new));
          v_name := coalesce(v_items->v_i->>'name', '');
          v_found := true; EXIT;
        END IF;
      END LOOP;
    END LOOP;
    IF NOT v_found THEN RAISE EXCEPTION 'Serial % is no longer recorded for this part — refresh the page', v_old USING ERRCODE = 'P0002'; END IF;
    UPDATE public.outward_log SET items = v_items WHERE id = v_row.id;

  ELSIF p_source = 'receipt' THEN
    SELECT * INTO v_row FROM public.pending_item_receipts
     WHERE id = p_record_id AND machine_id = p_machine_id AND item_code = v_code FOR UPDATE;
    IF v_row.id IS NULL THEN RAISE EXCEPTION 'The part receipt was not found on this machine' USING ERRCODE = 'P0002'; END IF;
    v_ver := v_row.verification;
    IF jsonb_typeof(v_ver->'serials') = 'array' THEN
      FOR v_j IN 0 .. jsonb_array_length(v_ver->'serials') - 1 LOOP
        IF btrim(v_ver->'serials'->>v_j) = v_old THEN
          v_ver := jsonb_set(v_ver, ARRAY['serials', v_j::text], to_jsonb(v_new));
          v_found := true; EXIT;
        END IF;
      END LOOP;
    END IF;
    IF NOT v_found THEN RAISE EXCEPTION 'Serial % is no longer recorded for this part — refresh the page', v_old USING ERRCODE = 'P0002'; END IF;
    v_name := coalesce(v_row.item_name, '');
    UPDATE public.pending_item_receipts SET verification = v_ver WHERE id = v_row.id;

  ELSIF p_source = 'part_serial' THEN
    SELECT * INTO v_row FROM public.pending_handover_items
     WHERE id = p_record_id AND machine_id = p_machine_id AND item_code = v_code FOR UPDATE;
    IF v_row.id IS NULL THEN RAISE EXCEPTION 'The pending job was not found on this machine' USING ERRCODE = 'P0002'; END IF;
    IF btrim(coalesce(v_row.part_serial_no, '')) <> v_old THEN
      RAISE EXCEPTION 'Serial % is no longer recorded for this part — refresh the page', v_old USING ERRCODE = 'P0002';
    END IF;
    v_name := coalesce(v_row.item_name, '');
    UPDATE public.pending_handover_items SET part_serial_no = v_new WHERE id = v_row.id;
  ELSE
    RAISE EXCEPTION 'This serial number cannot be corrected here' USING ERRCODE = '22023';
  END IF;

  INSERT INTO public.audit_log (user_id, user_name, user_role, type, module, action, ref, item_code, item_name, serial_no, old_value, new_value, details)
  VALUES (v_uid, coalesce(v_user.full_name, v_user.username, 'Admin'), v_user.role_key,
          'critical_serial_corrected', 'Machine',
          format('Serial corrected by %s: %s %s → %s on %s%s', CASE WHEN v_user.role_key = 'super_admin' THEN 'Super Admin' WHEN v_user.role_key = 'Admin' THEN 'Admin' ELSE 'Stores' END, v_code, v_old, v_new, v_m.bom_key,
                 CASE WHEN coalesce(v_m.serial_no, '') <> '' THEN ' [' || v_m.serial_no || ']' ELSE '' END),
          v_m.bom_key, v_code, v_name, v_m.serial_no,
          jsonb_build_object('serial', v_old), jsonb_build_object('serial', v_new),
          jsonb_build_object('machine_id', v_m.id, 'source', p_source, 'record_id', p_record_id, 'reason', v_reason));

  RETURN jsonb_build_object('ok', true, 'machine_id', v_m.id, 'item_code', v_code, 'old_serial', v_old, 'new_serial', v_new, 'source', p_source, 'record_id', p_record_id);
END;
$fn$;

REVOKE ALL ON FUNCTION public.correct_critical_serial(bigint, text, bigint, text, text, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.correct_critical_serial(bigint, text, bigint, text, text, text, text) TO authenticated;

CREATE OR REPLACE FUNCTION public.add_critical_serial(
  p_machine_id bigint,
  p_record_id  bigint,
  p_item_code  text,
  p_new_serial text,
  p_reason     text
) RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $fn$
DECLARE
  v_uid    uuid := auth.uid();
  v_user   record;
  v_m      record;
  v_row    record;
  v_code   text := btrim(coalesce(p_item_code, ''));
  v_new    text := btrim(coalesce(p_new_serial, ''));
  v_reason text := btrim(coalesce(p_reason, ''));
  v_items  jsonb;
  v_it     jsonb;
  v_ci     jsonb;
  v_ser    jsonb;
  v_i      int;
  v_at     int := -1;
  v_name   text := '';
  v_dup    text;
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'Not authenticated' USING ERRCODE = '42501'; END IF;
  SELECT id, username, full_name, role_key, status INTO v_user FROM public.users WHERE id = v_uid;
  IF v_user.id IS NULL OR v_user.status IS DISTINCT FROM 'active' OR v_user.role_key IS NULL
     OR (v_user.role_key NOT IN ('super_admin', 'Admin') AND NOT public.store_part_serial_editor()) THEN
    RAISE EXCEPTION 'Only an Admin or Super Admin can add a serial number' USING ERRCODE = '42501';
  END IF;
  IF v_code = '' THEN RAISE EXCEPTION 'Part is required' USING ERRCODE = '22023'; END IF;
  IF v_new = '' THEN RAISE EXCEPTION 'Type the serial number' USING ERRCODE = '22023'; END IF;
  IF length(v_new) > 80 THEN RAISE EXCEPTION 'Serial number is too long (80 characters at most)' USING ERRCODE = '22023'; END IF;
  IF length(regexp_replace(v_reason, '[^[:alnum:]]', '', 'g')) < 3 THEN
    RAISE EXCEPTION 'Write the reason (3 letters or more)' USING ERRCODE = '22023';
  END IF;

  SELECT id, bom_key, serial_no, issue_id, stage INTO v_m FROM public.machine_log WHERE id = p_machine_id;
  IF v_m.id IS NULL THEN RAISE EXCEPTION 'Machine not found' USING ERRCODE = 'P0002'; END IF;

  v_dup := public.critical_serial_holder(v_code, v_new);
  IF v_dup IS NOT NULL THEN
    RAISE EXCEPTION 'Serial % is already recorded for this part on %', v_new, v_dup USING ERRCODE = '23505';
  END IF;

  -- The BOM issue row of THIS machine (same match as 084).
  SELECT * INTO v_row FROM public.outward_log o
   WHERE (o.issue_id = p_record_id OR (o.issue_id IS NULL AND o.id = p_record_id))
     AND ((v_m.issue_id IS NOT NULL AND (o.issue_id = v_m.issue_id OR (o.issue_id IS NULL AND o.id = v_m.issue_id)))
          OR (o.ref = v_m.bom_key AND coalesce(v_m.serial_no, '') <> '' AND o.serial_no = v_m.serial_no))
   ORDER BY o.id
   FOR UPDATE;
  IF v_row.id IS NULL THEN RAISE EXCEPTION 'The BOM issue record of this machine was not found' USING ERRCODE = 'P0002'; END IF;

  v_items := CASE WHEN jsonb_typeof(v_row.items) = 'array' THEN v_row.items ELSE '[]'::jsonb END;
  FOR v_i IN 0 .. jsonb_array_length(v_items) - 1 LOOP
    v_it := v_items->v_i;
    CONTINUE WHEN v_it->>'code' IS DISTINCT FROM v_code;
    v_ci := CASE WHEN jsonb_typeof(v_it->'criticalInput') = 'object' THEN v_it->'criticalInput' ELSE NULL END;
    -- a part not issued, or one confirmed by a tick (no serial on it), takes no serial here
    CONTINUE WHEN v_ci IS NOT NULL AND (coalesce(v_ci->>'notIssued', 'false') = 'true' OR v_ci->>'type' = 'checkbox');
    -- no criticalInput at all: only a part the Item Master marks critical
    CONTINUE WHEN v_ci IS NULL AND NOT EXISTS (SELECT 1 FROM public.items i WHERE i.code = v_code AND i.is_critical IS TRUE);
    v_ser := CASE WHEN v_ci IS NOT NULL AND jsonb_typeof(v_ci->'serials') = 'array' THEN v_ci->'serials' ELSE '[]'::jsonb END;
    CONTINUE WHEN coalesce(nullif(v_it->>'issueQty', '')::numeric, 0) <= (SELECT count(*) FROM jsonb_array_elements_text(v_ser) s WHERE btrim(s) <> '');
    v_at := v_i;
    EXIT;
  END LOOP;
  IF v_at < 0 THEN
    RAISE EXCEPTION 'Every serial of this part is already recorded — use the pencil to correct one' USING ERRCODE = '22023';
  END IF;
  v_ser := (SELECT coalesce(jsonb_agg(s), '[]'::jsonb) FROM jsonb_array_elements(v_ser) s WHERE btrim(s #>> '{}') <> '') || jsonb_build_array(v_new);
  v_ci := coalesce(v_ci, '{}'::jsonb) || jsonb_build_object('type', 'serial', 'serials', v_ser);
  v_items := jsonb_set(v_items, ARRAY[v_at::text, 'criticalInput'], v_ci);
  v_name := coalesce(v_items->v_at->>'name', '');
  UPDATE public.outward_log SET items = v_items WHERE id = v_row.id;

  INSERT INTO public.audit_log (user_id, user_name, user_role, type, module, action, ref, item_code, item_name, serial_no, old_value, new_value, details)
  VALUES (v_uid, coalesce(v_user.full_name, v_user.username, 'Admin'), v_user.role_key,
          'critical_serial_added', 'Machine',
          format('Serial added by %s: %s %s on %s%s', CASE WHEN v_user.role_key = 'super_admin' THEN 'Super Admin' WHEN v_user.role_key = 'Admin' THEN 'Admin' ELSE 'Stores' END, v_code, v_new, v_m.bom_key,
                 CASE WHEN coalesce(v_m.serial_no, '') <> '' THEN ' [' || v_m.serial_no || ']' ELSE '' END),
          v_m.bom_key, v_code, v_name, v_m.serial_no,
          jsonb_build_object('serials', v_ser - (jsonb_array_length(v_ser) - 1)), jsonb_build_object('serial', v_new, 'serials', v_ser),
          jsonb_build_object('machine_id', v_m.id, 'stage', v_m.stage, 'source', 'outward', 'record_id', p_record_id, 'reason', v_reason));

  RETURN jsonb_build_object('ok', true, 'machine_id', v_m.id, 'item_code', v_code, 'new_serial', v_new, 'serials', v_ser, 'source', 'outward', 'record_id', p_record_id);
END;
$fn$;
REVOKE ALL ON FUNCTION public.add_critical_serial(bigint, bigint, text, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.add_critical_serial(bigint, bigint, text, text, text) TO authenticated;

-- 3. The store desk's Add pending (see the header).
CREATE OR REPLACE FUNCTION public.store_raise_pending_item(
  p_machine_id          bigint,
  p_description         text,
  p_assigned_department text,
  p_kind                text    DEFAULT 'fault',
  p_item_code           text    DEFAULT NULL,
  p_item_name           text    DEFAULT NULL,
  p_qty                 numeric DEFAULT NULL,
  p_reason              text    DEFAULT NULL
) RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $fn$
DECLARE
  v_uid  uuid := auth.uid();
  v_m    record;
  v_desc text := btrim(coalesce(p_description, ''));
  v_to   text := btrim(coalesce(p_assigned_department, ''));
  v_kind text := coalesce(nullif(btrim(coalesce(p_kind, '')), ''), 'fault');
  v_row  public.pending_handover_items;
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'Not authenticated' USING ERRCODE = '42501'; END IF;
  IF NOT public.store_part_serial_editor() THEN
    RAISE EXCEPTION 'Only the store can add a pending job from the store desk' USING ERRCODE = '42501';
  END IF;
  IF v_desc = '' THEN RAISE EXCEPTION 'Describe the issue.' USING ERRCODE = '22023'; END IF;
  IF length(v_desc) > 1000 THEN RAISE EXCEPTION 'The description is too long (1000 characters at most)' USING ERRCODE = '22023'; END IF;
  IF v_kind NOT IN ('fault', 'owed') THEN RAISE EXCEPTION 'Unknown job kind' USING ERRCODE = '22023'; END IF;
  IF v_to NOT IN ('Assembly', 'Mechanical', 'Electrical', 'Trial', 'Stores') THEN
    RAISE EXCEPTION 'Choose the department that must do it.' USING ERRCODE = '22023';
  END IF;
  IF p_qty IS NOT NULL AND p_qty < 0 THEN RAISE EXCEPTION 'Quantity cannot be negative' USING ERRCODE = '22023'; END IF;

  SELECT id, status, stage, hold_active INTO v_m FROM public.machine_log WHERE id = p_machine_id;
  IF v_m.id IS NULL THEN RAISE EXCEPTION 'Machine not found' USING ERRCODE = 'P0002'; END IF;
  IF coalesce(v_m.status, 'active') <> 'active' OR v_m.stage = 'Ready' THEN
    RAISE EXCEPTION 'This machine is finished — no new job can be added' USING ERRCODE = '22023';
  END IF;
  IF coalesce(v_m.hold_active, false) THEN
    RAISE EXCEPTION 'This machine is ON HOLD — release the hold first' USING ERRCODE = '22023';
  END IF;

  INSERT INTO public.pending_handover_items
    (machine_id, raised_in_handover_id, raised_in_department, raised_by, description, assigned_department, kind, item_code, item_name, qty, reason)
  VALUES
    (v_m.id, NULL, 'Stores', v_uid, v_desc, v_to, v_kind,
     nullif(btrim(coalesce(p_item_code, '')), ''), nullif(btrim(coalesce(p_item_name, '')), ''), p_qty, nullif(btrim(coalesce(p_reason, '')), ''))
  RETURNING * INTO v_row;
  RETURN to_jsonb(v_row);
END;
$fn$;
REVOKE ALL ON FUNCTION public.store_raise_pending_item(bigint, text, text, text, text, text, numeric, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.store_raise_pending_item(bigint, text, text, text, text, text, numeric, text) TO authenticated;

-- 4. Read access for the store desk (see the header). SELECT only; OR-ed with the existing policies.
-- Same names and expression as the emergency fix applied on Live on 2027-01-01 12:33 (owner), so this file is
-- idempotent there: DROP IF EXISTS, then CREATE.
DROP POLICY IF EXISTS machine_log_store_read ON public.machine_log;
CREATE POLICY machine_log_store_read ON public.machine_log
  FOR SELECT TO authenticated
  USING (public.has_permission('outward','bom') AND (public.has_permission('inward','submit') OR 'Stores' = ANY(public.my_departments())));
DROP POLICY IF EXISTS handover_events_store_read ON public.handover_events;
CREATE POLICY handover_events_store_read ON public.handover_events
  FOR SELECT TO authenticated
  USING (public.has_permission('outward','bom') AND (public.has_permission('inward','submit') OR 'Stores' = ANY(public.my_departments())));
DROP POLICY IF EXISTS pending_handover_items_store_read ON public.pending_handover_items;
CREATE POLICY pending_handover_items_store_read ON public.pending_handover_items
  FOR SELECT TO authenticated
  USING (public.has_permission('outward','bom') AND (public.has_permission('inward','submit') OR 'Stores' = ANY(public.my_departments())));

COMMIT;
