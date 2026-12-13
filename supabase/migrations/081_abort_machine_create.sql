-- ─────────────────────────────────────────────────────────────────────────────
-- 081_abort_machine_create.sql — cancel the empty machine of an aborted BOM issue
--
-- PR #497 (regression-hunt 04 B1 / 10 #4). A BOM issue creates the machine_log
-- row first and then moves stock. When a stock line is refused the issue is
-- aborted, but the machine row stays (070 refuses a plain DELETE, and the two
-- sanctioned removals need Super Admin or outward.delete, which no default
-- role has). The empty machine is put ON HOLD and blocks its serial.
--
-- Owner's rule: NOTHING may disappear (Delete = Archive with Restore; 070).
-- So the aborted machine is NOT deleted — it is CANCELLED (archived):
--
--   1. machine_log.cancelled_at timestamptz (new, nullable, additive).
--      machine_log.status only allows 'active' / 'completed' and there is no
--      archived column, so this is the archive marker. The app's machine list
--      (fetchMachines) leaves cancelled rows out, so Machine Tracker, Rack
--      View, reports and the "serial already active" check ignore them.
--   2. machine_log_cancel_guard(): BEFORE UPDATE trigger. App users cannot set
--      or clear cancelled_at, and cannot change a cancelled row at all; only
--      abort_machine_create (transaction-local app.machine_cancel flag) or a
--      maintenance / service caller can. Restore = an admin script that clears
--      cancelled_at (the row and its full audit snapshot are kept).
--   3. machine_log_stamp_creator(): BEFORE INSERT trigger that stamps
--      created_by = auth.uid() (the column exists since 003 but was never
--      filled). A client cannot forge it on insert; 053's
--      machine_log_update_guard already keeps it (and created_at) immutable.
--   4. abort_machine_create(machine_id, issue_id, reason): SECURITY DEFINER.
--      Allowed only for
--        * the user who created that machine (created_by = auth.uid()) and
--          within 15 minutes of its created_at, with outward.bom; or
--        * an active Super Admin / Admin (any age).
--      And only when the row carries THIS issue id, is still active in
--      'BOM Issued' / 'Assembly', has no stock recorded for the issue
--      (outward_log / pending_log) and no work recorded on it (hand-overs,
--      checklists, attachments, ratings). It writes a full audit snapshot,
--      then sets cancelled_at and clears rack_slot (the slot and serial are
--      free again for the 049 rack guard; the old slot stays in the
--      snapshot). Its open owed jobs are marked resolved with a note — never
--      deleted. No DELETE anywhere.
--
-- Additive and idempotent: ADD COLUMN IF NOT EXISTS, trigger functions +
-- triggers (DROP TRIGGER IF EXISTS), one function (CREATE OR REPLACE).
-- No table drop, no policy change, no row deleted.
-- ─────────────────────────────────────────────────────────────────────────────
BEGIN;

-- ── 0. Archive marker + guard ───────────────────────────────────────────────
ALTER TABLE public.machine_log ADD COLUMN IF NOT EXISTS cancelled_at timestamptz;
COMMENT ON COLUMN public.machine_log.cancelled_at IS
  'Migration 081: set when an aborted BOM issue cancels (archives) this empty machine. NULL = live. Cancelled rows are kept, hidden from the app lists, and free their rack slot and serial.';

CREATE OR REPLACE FUNCTION public.machine_log_cancel_guard() RETURNS trigger
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $$
BEGIN
  -- Maintenance roles (dashboard SQL, migrations) and the service role may restore.
  IF current_user NOT IN ('authenticated', 'anon') OR public.is_service_caller() THEN
    RETURN NEW;
  END IF;
  -- abort_machine_create() sets this transaction-local flag for its own UPDATE.
  IF current_setting('app.machine_cancel', true) = 'on' THEN
    RETURN NEW;
  END IF;
  IF NEW.cancelled_at IS DISTINCT FROM OLD.cancelled_at THEN
    RAISE EXCEPTION 'A machine can only be cancelled by undoing its aborted BOM issue' USING ERRCODE = '42501';
  END IF;
  IF OLD.cancelled_at IS NOT NULL THEN
    RAISE EXCEPTION 'This machine was cancelled (aborted BOM issue) and cannot be changed' USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END
$$;
REVOKE ALL ON FUNCTION public.machine_log_cancel_guard() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS machine_log_cancel_guard ON public.machine_log;
CREATE TRIGGER machine_log_cancel_guard
  BEFORE UPDATE ON public.machine_log
  FOR EACH ROW EXECUTE FUNCTION public.machine_log_cancel_guard();

-- ── 1. Stamp the creator on insert ──────────────────────────────────────────
CREATE OR REPLACE FUNCTION public.machine_log_stamp_creator() RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  IF auth.uid() IS NOT NULL THEN
    NEW.created_by := auth.uid();
  END IF;
  RETURN NEW;
END
$$;
REVOKE ALL ON FUNCTION public.machine_log_stamp_creator() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS machine_log_stamp_creator ON public.machine_log;
CREATE TRIGGER machine_log_stamp_creator
  BEFORE INSERT ON public.machine_log
  FOR EACH ROW EXECUTE FUNCTION public.machine_log_stamp_creator();

-- ── 2. The creator's (or an admin's) undo of an aborted BOM issue ──────────
CREATE OR REPLACE FUNCTION public.abort_machine_create(p_machine_id bigint, p_issue_id bigint, p_reason text DEFAULT '')
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_uid   uuid := auth.uid();
  v_user  record;
  v_admin boolean;
  v_m     public.machine_log%ROWTYPE;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Not authenticated' USING ERRCODE = '42501';
  END IF;
  SELECT id, username, full_name, role_key, status INTO v_user FROM public.users WHERE id = v_uid;
  IF v_user.id IS NULL OR v_user.status IS DISTINCT FROM 'active' THEN
    RAISE EXCEPTION 'Not allowed' USING ERRCODE = '42501';
  END IF;
  v_admin := v_user.role_key IN ('super_admin', 'Admin');
  IF NOT (v_admin OR public.has_permission('outward', 'bom')) THEN
    RAISE EXCEPTION 'You do not have permission to issue a BOM (Outward → Issue BOM)' USING ERRCODE = '42501';
  END IF;
  IF p_machine_id IS NULL OR p_issue_id IS NULL THEN
    RAISE EXCEPTION 'Machine and issue are required' USING ERRCODE = '22004';
  END IF;

  SELECT * INTO v_m FROM public.machine_log WHERE id = p_machine_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Machine not found' USING ERRCODE = 'no_data_found';
  END IF;

  -- Only the machine created by THIS issue.
  IF v_m.issue_id IS DISTINCT FROM p_issue_id THEN
    RAISE EXCEPTION 'This machine was not created by this issue' USING ERRCODE = 'check_violation';
  END IF;
  -- Only its creator, within the same short window — or an admin.
  IF NOT v_admin THEN
    IF v_m.created_by IS DISTINCT FROM v_uid THEN
      RAISE EXCEPTION 'Only the user who created this machine can undo it' USING ERRCODE = '42501';
    END IF;
  END IF;
  -- Idempotent retry: already cancelled by this caller's earlier attempt (or an admin).
  IF v_m.cancelled_at IS NOT NULL THEN
    RETURN jsonb_build_object('ok', true, 'machine_id', p_machine_id, 'cancelled', true, 'already_cancelled', true);
  END IF;
  IF NOT v_admin THEN
    IF v_m.created_at < now() - interval '15 minutes' THEN
      RAISE EXCEPTION 'Too late to undo — ask an Admin' USING ERRCODE = 'check_violation';
    END IF;
  END IF;
  -- Still untouched.
  IF v_m.status IS DISTINCT FROM 'active' OR v_m.stage NOT IN ('BOM Issued', 'Assembly')
     OR jsonb_array_length(COALESCE(v_m.history, '[]'::jsonb)) > 3 THEN
    RAISE EXCEPTION 'Too late to undo — the machine has moved on' USING ERRCODE = 'check_violation';
  END IF;
  -- No stock recorded against the issue (otherwise Remove From Rack returns it).
  IF EXISTS (SELECT 1 FROM public.outward_log WHERE issue_id = p_issue_id)
     OR EXISTS (SELECT 1 FROM public.pending_log WHERE issue_id = p_issue_id) THEN
    RAISE EXCEPTION 'Stock was already issued for this machine — use Remove From Rack' USING ERRCODE = 'check_violation';
  END IF;
  -- No work recorded on the machine.
  IF EXISTS (SELECT 1 FROM public.handover_events     WHERE machine_id = p_machine_id)
     OR EXISTS (SELECT 1 FROM public.checklist_responses WHERE machine_id = p_machine_id)
     OR EXISTS (SELECT 1 FROM public.machine_attachments WHERE machine_id = p_machine_id)
     OR EXISTS (SELECT 1 FROM public.department_ratings  WHERE machine_id = p_machine_id) THEN
    RAISE EXCEPTION 'Cannot undo — work was already recorded on this machine' USING ERRCODE = 'check_violation';
  END IF;

  -- Audit snapshot first (same transaction), then cancel (archive) — never delete.
  INSERT INTO public.audit_log (user_id, user_name, user_role, type, module, action, ref, serial_no, old_value, details)
  VALUES (v_uid, COALESCE(v_user.full_name, v_user.username, 'User'), v_user.role_key,
          'machine_issue_abort_snapshot', 'Machine',
          'Aborted BOM issue — machine cancelled (archived): ' || COALESCE(v_m.bom_key, '')
            || CASE WHEN COALESCE(v_m.serial_no, '') <> '' THEN ' [' || v_m.serial_no || ']' ELSE '' END,
          v_m.bom_key, v_m.serial_no, to_jsonb(v_m),
          jsonb_build_object(
            'machine_id', p_machine_id,
            'issue_id',   p_issue_id,
            'reason',     left(COALESCE(p_reason, ''), 500),
            'by_admin',   v_admin AND v_m.created_by IS DISTINCT FROM v_uid,
            'cancelled',  true,
            'linked_rows', jsonb_build_object('pending_handover_items',
              (SELECT COALESCE(jsonb_agg(to_jsonb(x) ORDER BY x.id), '[]'::jsonb)
                 FROM public.pending_handover_items x WHERE x.machine_id = p_machine_id))));

  PERFORM set_config('app.machine_cancel', 'on', true);
  UPDATE public.machine_log
     SET cancelled_at = now(),
         rack_slot    = NULL       -- frees the rack unit and the serial (049 guard); old slot is in the snapshot
   WHERE id = p_machine_id;
  PERFORM set_config('app.machine_cancel', 'off', true);

  -- Its open owed jobs are closed with a note (kept, never deleted).
  UPDATE public.pending_handover_items
     SET status = 'resolved', resolved_at = now(), resolved_by = v_uid,
         resolution_notes = 'Machine cancelled — BOM issue aborted'
   WHERE machine_id = p_machine_id AND status = 'open';

  RETURN jsonb_build_object('ok', true, 'machine_id', p_machine_id, 'cancelled', true, 'already_cancelled', false);
END
$$;
COMMENT ON FUNCTION public.abort_machine_create(bigint, bigint, text) IS
  'Migration 081: the creator (15 min, outward.bom) or a Super Admin/Admin cancels (archives, cancelled_at) the empty machine of an aborted BOM issue; audited snapshot first, no delete.';
REVOKE ALL ON FUNCTION public.abort_machine_create(bigint, bigint, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.abort_machine_create(bigint, bigint, text) TO authenticated;

COMMIT;
