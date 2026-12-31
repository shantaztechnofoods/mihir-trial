-- ════════════════════════════════════════════════════════════════════════════
-- 118 — Direct Production: the new machine waits in Assembly's "To accept"
-- ════════════════════════════════════════════════════════════════════════════
-- Owner, chat 2026-12-31 16:56 IST: "स्टोर वाला डायरेक्ट प्रोडक्शन में करता है ना, तो पहले ... असेंबली में वो चला
-- जाएगा, तो तब वो उसको तब एक्सेप्ट करने आना चाहिए".
-- A machine issued for Direct Production (Outward → "Start now (no rack)") used to land in Assembly as
-- "working" at once. Now the store's issue opens a normal hand-over BOM Issued → Assembly (status pending,
-- no rack release), so Assembly accepts it (signature, team, the 2-hour accept clock — the same Accept as every
-- other hand-over) before it can work on it.
--
-- The store keeper has no Machines → Finish & Transfer and no department (owner rule 44), so the existing
-- INSERT policy handover_events_insert_sender does not let him write that row. This migration adds ONE
-- SECURITY DEFINER function instead of widening any policy:
--   public.mt_direct_issue_handover(p_machine_id bigint, p_accept_timeout_minutes integer) → jsonb (the row)
-- It only acts on a machine that is exactly a fresh Direct Production machine:
--   * caller is an active user with outward.bom (or machines.updateStage),
--   * the caller created the machine (machine_log.created_by, migration 089) or is unscoped (dept_unscoped()),
--   * stage = current_department = 'Assembly', status 'active', no rack_slot, not ON HOLD, not dispatched,
--     no pending_handover_id, created in the last 24 hours, and the machine has NO hand-over row at all.
-- It inserts the hand-over (from 'BOM Issued' — already allowed by the 021 CHECK — to 'Assembly',
-- sent_by = caller, 0 / 0 minutes, release_required false) and points machine_log.pending_handover_id at it.
-- Nothing else changes: no policy, no constraint, no column, no existing row. Accept / pull-back use the
-- existing policies (Assembly accepts: in_dept('Assembly')).
-- If this migration is not applied, the app keeps the old behaviour (the machine is workable at once) —
-- src/stores/handoverStore.js createDirectIssueHandover only warns.
-- Additive: one new function. Rollback (documentation only, never run): 118_direct_issue_handover_rollback.sql
-- Tests: tests/db/118_direct_issue_handover_tests.sql, tests/directIssueHandover.test.mjs
-- ════════════════════════════════════════════════════════════════════════════
BEGIN;

CREATE OR REPLACE FUNCTION public.mt_direct_issue_handover(p_machine_id bigint, p_accept_timeout_minutes integer DEFAULT 120)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_uid uuid := auth.uid();
  m     public.machine_log%ROWTYPE;
  h     public.handover_events%ROWTYPE;
BEGIN
  IF v_uid IS NULL OR NOT EXISTS (SELECT 1 FROM public.users WHERE id = v_uid AND status = 'active') THEN
    RAISE EXCEPTION 'Not signed in' USING ERRCODE = '42501';
  END IF;
  IF NOT (public.has_permission('outward', 'bom') OR public.has_permission('machines', 'updateStage')) THEN
    RAISE EXCEPTION 'Only a BOM issuer can send a Direct Production machine to Assembly' USING ERRCODE = '42501';
  END IF;
  SELECT * INTO m FROM public.machine_log WHERE id = p_machine_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Machine % not found', p_machine_id USING ERRCODE = 'P0002';
  END IF;
  IF NOT (m.created_by IS NOT DISTINCT FROM v_uid OR public.dept_unscoped()) THEN
    RAISE EXCEPTION 'Only the user who issued this machine can send it to Assembly' USING ERRCODE = '42501';
  END IF;
  IF m.stage IS DISTINCT FROM 'Assembly' OR m.current_department IS DISTINCT FROM 'Assembly'
     OR m.status IS DISTINCT FROM 'active' OR m.rack_slot IS NOT NULL OR m.hold_active
     OR m.pending_handover_id IS NOT NULL OR m.created_at < now() - interval '24 hours'
     OR EXISTS (SELECT 1 FROM public.handover_events x WHERE x.machine_id = m.id) THEN
    RAISE EXCEPTION 'Not a new Direct Production machine — nothing sent' USING ERRCODE = '22023';
  END IF;

  INSERT INTO public.handover_events (machine_id, bom_key, serial_no, from_department, to_department, sent_by,
                                      expected_duration_minutes, actual_duration_minutes, status,
                                      accept_timeout_minutes, release_required)
  VALUES (m.id, m.bom_key, m.serial_no, 'BOM Issued', 'Assembly', v_uid, 0, 0, 'pending',
          GREATEST(1, COALESCE(p_accept_timeout_minutes, 120)), false)
  RETURNING * INTO h;

  UPDATE public.machine_log SET pending_handover_id = h.id WHERE id = m.id;
  RETURN to_jsonb(h);
END
$$;

REVOKE ALL ON FUNCTION public.mt_direct_issue_handover(bigint, integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.mt_direct_issue_handover(bigint, integer) TO authenticated;

COMMIT;
