-- ════════════════════════════════════════════════════════════════════════════
-- 120 — mt_direct_issue_handover: bounded accept clock + refuse dispatched machines
-- ════════════════════════════════════════════════════════════════════════════
-- Owner, chat 2027-01-01 10:15 IST (security fixes): "अपने लॉग आउट वाला ... या लॉगिन वाला, वो तो होना ही नहीं
-- चाहिए ... उसके ऊपर ध्यान से काम करो। और ये एक ही वक्त लॉगिन वाला भी वो कर दो".
-- Security audit on main 1ca2f611 (LOW): migration 118's public.mt_direct_issue_handover accepted ANY
-- p_accept_timeout_minutes (e.g. 2147483647), so a BOM issuer could open a hand-over whose accept clock never
-- runs out. Its header also promised "not dispatched", but the body never checked machine_log.dispatch (114).
-- This migration re-creates the SAME function (same signature, same checks, same grants) with two guards added:
--   * accept_timeout_minutes = LEAST(GREATEST(1, COALESCE(p, 120)), 1440)   — 1 minute … 24 hours, default 120;
--   * a machine with machine_log.dispatch IS NOT NULL (dispatched, migration 114) is refused ('22023').
-- Numbered 120 (not 119): 119 is left free for a parallel PR that may add it. Needs 114 + 118 applied first.
-- No policy, constraint, column or existing row changes. RLS untouched.
-- Rollback (documentation only, never run without the owner's yes): 120_direct_issue_handover_bounds_rollback.sql
-- Tests: tests/db/120_direct_issue_handover_bounds_tests.sql, tests/directIssueHandoverBounds120.test.mjs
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
     OR m.dispatch IS NOT NULL                                  -- 120: a dispatched machine (114) is refused
     OR m.pending_handover_id IS NOT NULL OR m.created_at < now() - interval '24 hours'
     OR EXISTS (SELECT 1 FROM public.handover_events x WHERE x.machine_id = m.id) THEN
    RAISE EXCEPTION 'Not a new Direct Production machine — nothing sent' USING ERRCODE = '22023';
  END IF;

  INSERT INTO public.handover_events (machine_id, bom_key, serial_no, from_department, to_department, sent_by,
                                      expected_duration_minutes, actual_duration_minutes, status,
                                      accept_timeout_minutes, release_required)
  VALUES (m.id, m.bom_key, m.serial_no, 'BOM Issued', 'Assembly', v_uid, 0, 0, 'pending',
          LEAST(GREATEST(1, COALESCE(p_accept_timeout_minutes, 120)), 1440), false)   -- 120: 1 min … 24 h
  RETURNING * INTO h;

  UPDATE public.machine_log SET pending_handover_id = h.id WHERE id = m.id;
  RETURN to_jsonb(h);
END
$$;

REVOKE ALL ON FUNCTION public.mt_direct_issue_handover(bigint, integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.mt_direct_issue_handover(bigint, integer) TO authenticated;

COMMIT;
