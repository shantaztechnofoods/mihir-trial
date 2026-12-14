-- ════════════════════════════════════════════════════════════════════════════
-- 103 — Admin (and Super Admin) add / change serial numbers on any machine
-- ════════════════════════════════════════════════════════════════════════════
-- Owner, chat 2026-12-14 11:49 IST: "मैं रेडी मशीन में भी सीरियल नंबर डाल सकता हूँ
-- या फिर चेंज कर सकता हूँ, एडमिन, राइट। एडमिन मेन सीरियल नंबर जो है ना मशीन का, वो
-- भी चेंज कर सकना चाहिए" — on top of 084 (Super Admin corrects a critical serial).
--
-- 1. correct_critical_serial(...)  same body as 084; the caller check now lets an
--    ACTIVE user whose role_key is 'super_admin' OR 'Admin' in (was super_admin
--    only). Every other role, a disabled account and anon still get 42501. The
--    audit line names the role ("by Admin" / "by Super Admin").
-- 2. add_critical_serial(...)  NEW. Records a MISSING serial of a critical part
--    in the machine's BOM issue row (outward_log.items[k].criticalInput.serials,
--    appended): only while fewer serials than the issued qty are recorded, never
--    on a "Confirmed" (checkbox) part or a part not issued. Same duplicate rule
--    as 084 (per part, any machine, any record). Audit critical_serial_added.
-- 3. change_machine_serial(...)  NEW. Changes the machine's MAIN serial
--    (machine_log.serial_no) at any stage, Ready / completed and on hold too.
--    Refused when another machine of the same model (bom_key) already carries
--    it (any stage, any status) or another rack machine of the same size does
--    (048 rule). In ONE transaction every copy that is a JOIN key follows it:
--    the machine's BOM issue and "Pending part fitted" rows (outward_log.serial_no)
--    and its Pending Stock rows (pending_log.serial_no), so every report,
--    certificate and PDF shows the NEW serial. The old serial is appended to the
--    NEW column machine_log.former_serials (text[], default '{}'): the audit log is
--    immutable (074) and hand-overs are immutable once final, so rows written under
--    the old serial (BOM issuer, parts given later from Pending Stock) are still
--    found through it and no part drops off a report. Audit machine_serial_changed
--    (old → new, who, when, reason, rows moved).
-- All three: SECURITY DEFINER, search_path pinned, reason required (3+ letters),
-- old value must still be there (a stale screen is refused), one audit_log row
-- in the same transaction, stock / quantities never touched.
-- Additive: replaces two function bodies (084's, 053's guard + former_serials), adds three functions and one column with
-- a safe default. No table, policy or trigger change; no row is changed by applying this file.
-- Rollback (documentation only, never run): 103_mt_admin_serial_edit_rollback.sql
-- Tests: tests/db/103_mt_admin_serial_edit_tests.sql, tests/mtAdminSerialEdit103.test.mjs
-- ════════════════════════════════════════════════════════════════════════════
BEGIN;

-- Earlier MAIN serials of a machine (written only by change_machine_serial below).
ALTER TABLE public.machine_log ADD COLUMN IF NOT EXISTS former_serials text[] NOT NULL DEFAULT '{}';

-- 053's machine_log_update_guard, SAME body, plus former_serials in the identity columns
-- (watcher 2026-12-14): staff with a machine-update right can never rewrite it directly; and
-- since a user with machines.updateStage passes 053's early return, a non-admin change of
-- former_serials is refused before it. change_machine_serial (Admin / Super Admin) still passes.
CREATE OR REPLACE FUNCTION public.machine_log_update_guard()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $$
DECLARE
  v_incoming jsonb;
  v_entry    jsonb;
BEGIN
  -- History is append-only and merge-safe for everyone: two devices sending
  -- their own copy of the array both keep their entry, and nothing is lost.
  IF NEW.history IS DISTINCT FROM OLD.history THEN
    v_incoming := COALESCE(NEW.history, '[]'::jsonb);
    IF jsonb_typeof(v_incoming) <> 'array' THEN v_incoming := '[]'::jsonb; END IF;
    NEW.history := COALESCE(OLD.history, '[]'::jsonb);
    IF jsonb_typeof(NEW.history) <> 'array' THEN NEW.history := '[]'::jsonb; END IF;
    FOR v_entry IN SELECT value FROM jsonb_array_elements(v_incoming) LOOP
      IF NOT (NEW.history @> jsonb_build_array(v_entry)) THEN
        NEW.history := NEW.history || jsonb_build_array(v_entry);
      END IF;
    END LOOP;
  END IF;

  -- 103: former_serials (earlier MAIN serials, read by the reports) is written only by
  -- change_machine_serial — an active Admin / Super Admin — never by a direct UPDATE of anyone else.
  IF NEW.former_serials IS DISTINCT FROM OLD.former_serials
     AND NOT public.is_service_caller()
     AND NOT EXISTS (SELECT 1 FROM public.users u WHERE u.id = auth.uid() AND u.status = 'active' AND u.role_key IN ('super_admin', 'Admin')) THEN
    RAISE EXCEPTION 'Only an admin can change machine identity (BOM, serial, issue, durations)' USING ERRCODE = '42501';
  END IF;

  IF public.is_service_caller() OR public.has_permission('machines', 'updateStage') THEN
    RETURN NEW;
  END IF;

  -- Department staff: workflow columns only.
  IF NEW.id           IS DISTINCT FROM OLD.id           OR
     NEW.issue_id     IS DISTINCT FROM OLD.issue_id     OR
     NEW.bom_key      IS DISTINCT FROM OLD.bom_key      OR
     NEW.bom_label    IS DISTINCT FROM OLD.bom_label    OR
     NEW.serial_no    IS DISTINCT FROM OLD.serial_no    OR
     NEW.created_date IS DISTINCT FROM OLD.created_date OR
     NEW.created_at   IS DISTINCT FROM OLD.created_at   OR
     NEW.created_by   IS DISTINCT FROM OLD.created_by   OR
     NEW.dept_durations IS DISTINCT FROM OLD.dept_durations OR
     NEW.former_serials IS DISTINCT FROM OLD.former_serials THEN
    RAISE EXCEPTION 'Only an admin can change machine identity (BOM, serial, issue, durations)' USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END
$$;
REVOKE ALL ON FUNCTION public.machine_log_update_guard() FROM PUBLIC;


-- Internal: who already carries serial p_new for part p_code (any machine, any
-- record — the 084 duplicate rule). NULL when nobody. Not callable by app users.
CREATE OR REPLACE FUNCTION public.critical_serial_holder(p_code text, p_new text)
RETURNS text
LANGUAGE plpgsql STABLE
SET search_path = public, pg_temp
AS $fn$
DECLARE
  v_dup text;
BEGIN
  SELECT coalesce(nullif(o.serial_no, ''), o.ref) INTO v_dup
    FROM public.outward_log o, jsonb_array_elements(CASE WHEN jsonb_typeof(o.items) = 'array' THEN o.items ELSE '[]'::jsonb END) it
   WHERE it->>'code' = p_code
     AND EXISTS (SELECT 1 FROM jsonb_array_elements_text(CASE WHEN jsonb_typeof(it->'criticalInput'->'serials') = 'array' THEN it->'criticalInput'->'serials' ELSE '[]'::jsonb END) s WHERE lower(btrim(s)) = lower(p_new))
   LIMIT 1;
  IF v_dup IS NULL THEN
    SELECT coalesce(nullif(ml.serial_no, ''), 'machine ' || r.machine_id) INTO v_dup
      FROM public.pending_item_receipts r LEFT JOIN public.machine_log ml ON ml.id = r.machine_id
     WHERE r.item_code = p_code
       AND EXISTS (SELECT 1 FROM jsonb_array_elements_text(CASE WHEN jsonb_typeof(r.verification->'serials') = 'array' THEN r.verification->'serials' ELSE '[]'::jsonb END) s WHERE lower(btrim(s)) = lower(p_new))
     LIMIT 1;
  END IF;
  IF v_dup IS NULL THEN
    SELECT coalesce(nullif(ml.serial_no, ''), 'machine ' || p.machine_id) INTO v_dup
      FROM public.pending_handover_items p LEFT JOIN public.machine_log ml ON ml.id = p.machine_id
     WHERE p.item_code = p_code AND lower(btrim(coalesce(p.part_serial_no, ''))) = lower(p_new)
     LIMIT 1;
  END IF;
  IF v_dup IS NULL THEN
    SELECT coalesce(nullif(a.serial_no, ''), a.ref, 'a Pending Stock hand-out') INTO v_dup
      FROM public.audit_log a
     WHERE a.type = 'pending_fulfilled' AND a.item_code = p_code
       AND EXISTS (SELECT 1 FROM jsonb_array_elements_text(CASE WHEN jsonb_typeof(a.details->'criticalInput'->'serials') = 'array' THEN a.details->'criticalInput'->'serials' ELSE '[]'::jsonb END) s WHERE lower(btrim(s)) = lower(p_new))
     LIMIT 1;
  END IF;
  RETURN v_dup;
END;
$fn$;
REVOKE ALL ON FUNCTION public.critical_serial_holder(text, text) FROM PUBLIC, anon, authenticated;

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
  IF v_user.id IS NULL OR v_user.status IS DISTINCT FROM 'active' OR v_user.role_key IS NULL OR v_user.role_key NOT IN ('super_admin', 'Admin') THEN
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
          format('Serial corrected by %s: %s %s → %s on %s%s', CASE WHEN v_user.role_key = 'super_admin' THEN 'Super Admin' ELSE 'Admin' END, v_code, v_old, v_new, v_m.bom_key,
                 CASE WHEN coalesce(v_m.serial_no, '') <> '' THEN ' [' || v_m.serial_no || ']' ELSE '' END),
          v_m.bom_key, v_code, v_name, v_m.serial_no,
          jsonb_build_object('serial', v_old), jsonb_build_object('serial', v_new),
          jsonb_build_object('machine_id', v_m.id, 'source', p_source, 'record_id', p_record_id, 'reason', v_reason));

  RETURN jsonb_build_object('ok', true, 'machine_id', v_m.id, 'item_code', v_code, 'old_serial', v_old, 'new_serial', v_new, 'source', p_source, 'record_id', p_record_id);
END;
$fn$;

REVOKE ALL ON FUNCTION public.correct_critical_serial(bigint, text, bigint, text, text, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.correct_critical_serial(bigint, text, bigint, text, text, text, text) TO authenticated;

-- 2. Admin / Super Admin records a serial that was never typed (fewer serials
--    than the issued qty) in the machine's BOM issue row.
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
  IF v_user.id IS NULL OR v_user.status IS DISTINCT FROM 'active' OR v_user.role_key IS NULL OR v_user.role_key NOT IN ('super_admin', 'Admin') THEN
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
          format('Serial added by %s: %s %s on %s%s', CASE WHEN v_user.role_key = 'super_admin' THEN 'Super Admin' ELSE 'Admin' END, v_code, v_new, v_m.bom_key,
                 CASE WHEN coalesce(v_m.serial_no, '') <> '' THEN ' [' || v_m.serial_no || ']' ELSE '' END),
          v_m.bom_key, v_code, v_name, v_m.serial_no,
          jsonb_build_object('serials', v_ser - (jsonb_array_length(v_ser) - 1)), jsonb_build_object('serial', v_new, 'serials', v_ser),
          jsonb_build_object('machine_id', v_m.id, 'stage', v_m.stage, 'source', 'outward', 'record_id', p_record_id, 'reason', v_reason));

  RETURN jsonb_build_object('ok', true, 'machine_id', v_m.id, 'item_code', v_code, 'new_serial', v_new, 'serials', v_ser, 'source', 'outward', 'record_id', p_record_id);
END;
$fn$;
REVOKE ALL ON FUNCTION public.add_critical_serial(bigint, bigint, text, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.add_critical_serial(bigint, bigint, text, text, text) TO authenticated;

-- 3. Admin / Super Admin changes the machine's MAIN serial number.
CREATE OR REPLACE FUNCTION public.change_machine_serial(
  p_machine_id bigint,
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
  v_old    text := btrim(coalesce(p_old_serial, ''));
  v_new    text := btrim(coalesce(p_new_serial, ''));
  v_reason text := btrim(coalesce(p_reason, ''));
  v_clash  record;
  v_out    int := 0;
  v_pend   int := 0;
  v_who    text;
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'Not authenticated' USING ERRCODE = '42501'; END IF;
  SELECT id, username, full_name, role_key, status INTO v_user FROM public.users WHERE id = v_uid;
  IF v_user.id IS NULL OR v_user.status IS DISTINCT FROM 'active' OR v_user.role_key IS NULL OR v_user.role_key NOT IN ('super_admin', 'Admin') THEN
    RAISE EXCEPTION 'Only an Admin or Super Admin can change a machine serial number' USING ERRCODE = '42501';
  END IF;
  IF v_new = '' THEN RAISE EXCEPTION 'Type the new machine serial number' USING ERRCODE = '22023'; END IF;
  IF length(v_new) > 80 THEN RAISE EXCEPTION 'Serial number is too long (80 characters at most)' USING ERRCODE = '22023'; END IF;
  IF v_new = v_old THEN RAISE EXCEPTION 'The new serial number is the same as the old one' USING ERRCODE = '22023'; END IF;
  IF length(regexp_replace(v_reason, '[^[:alnum:]]', '', 'g')) < 3 THEN
    RAISE EXCEPTION 'Write the reason for the change (3 letters or more)' USING ERRCODE = '22023';
  END IF;

  SELECT * INTO v_m FROM public.machine_log WHERE id = p_machine_id FOR UPDATE;
  IF v_m.id IS NULL THEN RAISE EXCEPTION 'Machine not found' USING ERRCODE = 'P0002'; END IF;
  IF btrim(coalesce(v_m.serial_no, '')) <> v_old THEN
    RAISE EXCEPTION 'The machine serial is no longer %, refresh the page', coalesce(nullif(v_old, ''), '(empty)') USING ERRCODE = 'P0002';
  END IF;

  -- Same lock key as the 089 insert guard, so a new machine with this serial waits for us.
  PERFORM pg_advisory_xact_lock(hashtextextended('machine_serial:' || coalesce(v_m.bom_key, '') || '::' || lower(v_new), 0));
  IF lower(v_new) <> lower(v_old) THEN
    SELECT id, stage, status INTO v_clash FROM public.machine_log
     WHERE id <> v_m.id AND bom_key IS NOT DISTINCT FROM v_m.bom_key
       AND (lower(btrim(coalesce(serial_no, ''))) = lower(v_new)
            OR EXISTS (SELECT 1 FROM unnest(former_serials) f WHERE lower(btrim(f)) = lower(v_new)))
     ORDER BY id LIMIT 1;
    IF v_clash.id IS NOT NULL THEN
      RAISE EXCEPTION 'Serial % is already used by another % machine (%)', v_new, v_m.bom_key,
        CASE WHEN v_clash.status = 'completed' OR v_clash.stage = 'Ready' THEN 'Ready' ELSE v_clash.stage END USING ERRCODE = '23505';
    END IF;
    -- 048: the two rack sets of one size never share a serial.
    IF v_m.rack_slot IS NOT NULL THEN
      SELECT id, rack_slot INTO v_clash FROM public.machine_log
       WHERE id <> v_m.id AND rack_slot IS NOT NULL
         AND substring(rack_slot FROM '^[MR]-([0-9]+)-') = substring(v_m.rack_slot FROM '^[MR]-([0-9]+)-')
         AND lower(btrim(coalesce(serial_no, ''))) = lower(v_new)
         AND status <> 'completed' AND stage IN ('BOM Issued', 'Assembly')
       LIMIT 1;
      IF v_clash.id IS NOT NULL THEN
        RAISE EXCEPTION 'Serial % is already used by the machine on rack set %', v_new, regexp_replace(v_clash.rack_slot, '^R-', 'M-') USING ERRCODE = '23505';
      END IF;
    END IF;
  END IF;

  -- former_serials keeps every earlier serial: audit rows are immutable (074), so the rows written
  -- under the old serial (who issued the BOM, parts given later from Pending Stock) are found
  -- through it (reports: rptMachineSerials).
  UPDATE public.machine_log
     SET serial_no = v_new,
         former_serials = CASE WHEN v_old = '' OR v_old = ANY (former_serials) THEN former_serials ELSE former_serials || v_old END
   WHERE id = v_m.id;
  -- The machine's own BOM issue rows and Pending Stock rows carry the serial as a link: they follow it.
  UPDATE public.outward_log o SET serial_no = v_new
   WHERE ((v_m.issue_id IS NOT NULL AND (o.issue_id = v_m.issue_id OR (o.issue_id IS NULL AND o.id = v_m.issue_id)))
          OR (v_old <> '' AND o.ref = v_m.bom_key AND btrim(coalesce(o.serial_no, '')) = v_old))
     AND btrim(coalesce(o.serial_no, '')) = v_old;
  GET DIAGNOSTICS v_out = ROW_COUNT;
  UPDATE public.pending_log p SET serial_no = v_new
   WHERE btrim(coalesce(p.serial_no, '')) = v_old
     AND ((v_m.issue_id IS NOT NULL AND p.issue_id = v_m.issue_id)
          OR (v_old <> '' AND p.issue_id IS NULL AND p.bom_key IS NOT DISTINCT FROM v_m.bom_key));
  GET DIAGNOSTICS v_pend = ROW_COUNT;

  v_who := CASE WHEN v_user.role_key = 'super_admin' THEN 'Super Admin' ELSE 'Admin' END;
  INSERT INTO public.audit_log (user_id, user_name, user_role, type, module, action, ref, serial_no, old_value, new_value, details)
  VALUES (v_uid, coalesce(v_user.full_name, v_user.username, v_who), v_user.role_key,
          'machine_serial_changed', 'Machine',
          format('Machine serial changed by %s: %s %s → %s', v_who, v_m.bom_key, coalesce(nullif(v_old, ''), '(none)'), v_new),
          v_m.bom_key, v_new,
          jsonb_build_object('serial_no', v_old), jsonb_build_object('serial_no', v_new),
          jsonb_build_object('machine_id', v_m.id, 'stage', v_m.stage, 'status', v_m.status, 'reason', v_reason,
                             'outward_rows', v_out, 'pending_rows', v_pend));

  RETURN jsonb_build_object('ok', true, 'machine_id', v_m.id, 'old_serial', v_old, 'new_serial', v_new, 'outward_rows', v_out, 'pending_rows', v_pend);
END;
$fn$;
REVOKE ALL ON FUNCTION public.change_machine_serial(bigint, text, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.change_machine_serial(bigint, text, text, text) TO authenticated;

COMMIT;
