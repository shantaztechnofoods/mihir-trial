-- ════════════════════════════════════════════════════════════════════════════
-- 119 — The receiving department takes its machine off the rack itself
-- ════════════════════════════════════════════════════════════════════════════
-- Owner, chat 2027-01-01 09:43 IST: "मैकेनिकल का जो भी स्टाफ है ना, बराबर, वो रैक से मशीन ले सकना चाहिए, वो
-- सिस्टम बोला रहा वो क्यों है नहीं, वो कर दो".
-- After Assembly finishes a rack machine it goes back on its rack (hand-over Assembly → Mechanical, status
-- pending, release_required true, released_at null). Until now only a login with machines.release (Production
-- Head / Admin, "Send off rack") could stamp released_at (policy handover_events_release, migration 053), so the
-- Mechanical staff saw "Waiting for your head to take it" with no button.
--
-- This migration adds ONE SECURITY DEFINER function instead of widening any policy:
--   public.mt_take_from_rack(p_handover_id bigint) → jsonb (the released hand-over row)
-- It releases exactly one rack-parked hand-over, and only when ALL hold:
--   * the caller is an active user;
--   * the caller is in the hand-over's to_department (public.my_departments(), the same membership in_dept()
--     uses) AND may accept (machines.accept) — OR is super_admin / Admin. A release / configDept switch alone is NOT
--     enough: such a login could release but not accept (the accept policy needs in_dept + accept), leaving the
--     machine released and not accepted. Those logins keep their own Send off rack (policy handover_events_release);
--   * the hand-over is pending, release_required = true, released_at IS NULL;
--   * the machine is not ON HOLD (machine_log.hold_active, owner rule 17).
-- It then does what the app's release path does: released_at = now(), released_by = caller, and empties the
-- machine's rack unit (machine_log.rack_slot = NULL; migration 108's trigger stamps rack_left_slot / _at).
-- The Accept itself is unchanged: the caller then accepts through the existing accept policy
-- (handover_events_accept: machines.accept + in_dept(to_department) + released_at NOT NULL), with signature and team.
-- The accept clock (owner rule 33) starts at released_at, so the take is on time.
-- Nothing else changes: no policy, no constraint, no column, no existing row. The Production Head / Admin
-- "Send off rack" path (direct UPDATE through handover_events_release) is untouched.
-- If this migration is not applied, the app falls back to the old "Waiting for your head to take it" note
-- (src/stores/handoverStore.js takeFromRack reports missing: true once; MachinePage hides the button).
-- Additive: one new function. Rollback (documentation only, never run): 119_mt_take_from_rack_rollback.sql
-- Tests: tests/db/119_mt_take_from_rack_tests.sql, tests/mechTakeFromRack.test.mjs, tests/e2e/mech-take-from-rack.mjs
-- ════════════════════════════════════════════════════════════════════════════
BEGIN;

CREATE OR REPLACE FUNCTION public.mt_take_from_rack(p_handover_id bigint)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_uid  uuid := auth.uid();
  h      public.handover_events%ROWTYPE;
  v_hold boolean;
BEGIN
  IF v_uid IS NULL OR NOT EXISTS (SELECT 1 FROM public.users WHERE id = v_uid AND status = 'active') THEN
    RAISE EXCEPTION 'Not signed in' USING ERRCODE = '42501';
  END IF;
  SELECT * INTO h FROM public.handover_events WHERE id = p_handover_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Hand-over % not found', p_handover_id USING ERRCODE = 'P0002';
  END IF;
  -- COALESCE: fail closed. "x = ANY(arr)" is NULL (not false) when arr holds a NULL and x is not in it.
  IF NOT COALESCE((
       (public.eff_dept(h.to_department) = ANY (public.my_departments()) AND public.has_permission('machines', 'accept'))
    OR EXISTS (SELECT 1 FROM public.users WHERE id = v_uid AND status = 'active' AND role_key IN ('super_admin', 'Admin'))
  ), false) THEN
    RAISE EXCEPTION 'Only the % department can take this machine from the rack', h.to_department USING ERRCODE = '42501';
  END IF;
  IF h.status IS DISTINCT FROM 'pending' OR h.release_required IS NOT TRUE OR h.released_at IS NOT NULL THEN
    RAISE EXCEPTION 'This machine is not waiting on the rack' USING ERRCODE = '22023';
  END IF;
  SELECT m.hold_active INTO v_hold FROM public.machine_log m WHERE m.id = h.machine_id FOR UPDATE;
  IF COALESCE(v_hold, false) THEN
    RAISE EXCEPTION 'Machine is on hold — release it first' USING ERRCODE = '42501';
  END IF;

  UPDATE public.handover_events
     SET released_at = now(), released_by = v_uid
   WHERE id = h.id AND status = 'pending' AND released_at IS NULL
  RETURNING * INTO h;

  UPDATE public.machine_log SET rack_slot = NULL WHERE id = h.machine_id AND rack_slot IS NOT NULL;
  RETURN to_jsonb(h);
END
$$;

REVOKE ALL ON FUNCTION public.mt_take_from_rack(bigint) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.mt_take_from_rack(bigint) TO authenticated;

COMMIT;
