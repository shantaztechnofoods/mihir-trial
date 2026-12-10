-- ════════════════════════════════════════════════════════════════════════════
-- 084 — Super Admin corrects a critical part's serial number
-- ════════════════════════════════════════════════════════════════════════════
-- Owner, 2026-12-10 14:35 IST: "सुपर एडमिन के पास अथॉरिटी रहनी चाहिए ... किसी ने
-- स्टाफ ने गलती कर दी सीरियल नंबर लिखने में तो ... सुपर एडमिन ये चेंज कर सकता है,
-- जैसे एक ऑप्शन दे देना अच्छे से" — on top of the read-only critical serials
-- view on the rack (owner 11:04 IST, preview approved 14:23 IST).
--
-- One SECURITY DEFINER function, correct_critical_serial(...):
--   * Callable only by an ACTIVE user whose role_key is 'super_admin' (checked
--     against public.users, not a grantable permission). Everyone else —
--     Admin, department users, a disabled Super Admin, anon — gets 42501.
--   * Changes ONE serial number in the record it was written to, nothing else:
--       p_source 'outward'     public.outward_log.items[k].criticalInput.serials[i]
--                              (the BOM issue row of this machine: issue_id/id =
--                              machine_log.issue_id, or ref + serial_no)
--       p_source 'receipt'     public.pending_item_receipts.verification.serials[i]
--                              (a part received later on this machine's pending job)
--       p_source 'part_serial' public.pending_handover_items.part_serial_no
--   * The old serial must still be there (a stale screen is refused), the item
--     code must match, and the new serial must not already be recorded for the
--     same part (item code) anywhere — on any machine, in any of the three
--     records above or in a Pending Stock hand-out (audit pending_fulfilled).
--   * Stock, quantities, every other serial, every other row and every
--     existing policy are untouched. outward_log keeps NO update policy and
--     pending_item_receipts keeps its append-only trigger for API users: this
--     function is the only path.
--   * Writes one audit_log row (type critical_serial_corrected: old → new,
--     machine, item, source record, reason) in the same transaction.
-- Additive: one new function. No table, column, policy, trigger or row changes.
-- Rollback (documentation only, never run): 084_correct_critical_serial_rollback.sql
-- Tests: tests/db/084_correct_critical_serial_tests.sql
-- ════════════════════════════════════════════════════════════════════════════
BEGIN;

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
  IF v_user.id IS NULL OR v_user.status IS DISTINCT FROM 'active' OR v_user.role_key IS DISTINCT FROM 'super_admin' THEN
    RAISE EXCEPTION 'Only a Super Admin can correct a serial number' USING ERRCODE = '42501';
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
  VALUES (v_uid, coalesce(v_user.full_name, v_user.username, 'Super Admin'), v_user.role_key,
          'critical_serial_corrected', 'Machine',
          format('Serial corrected by Super Admin: %s %s → %s on %s%s', v_code, v_old, v_new, v_m.bom_key,
                 CASE WHEN coalesce(v_m.serial_no, '') <> '' THEN ' [' || v_m.serial_no || ']' ELSE '' END),
          v_m.bom_key, v_code, v_name, v_m.serial_no,
          jsonb_build_object('serial', v_old), jsonb_build_object('serial', v_new),
          jsonb_build_object('machine_id', v_m.id, 'source', p_source, 'record_id', p_record_id, 'reason', v_reason));

  RETURN jsonb_build_object('ok', true, 'machine_id', v_m.id, 'item_code', v_code, 'old_serial', v_old, 'new_serial', v_new, 'source', p_source, 'record_id', p_record_id);
END;
$fn$;

REVOKE ALL ON FUNCTION public.correct_critical_serial(bigint, text, bigint, text, text, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.correct_critical_serial(bigint, text, bigint, text, text, text, text) TO authenticated;

COMMIT;
