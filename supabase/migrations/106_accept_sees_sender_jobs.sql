-- ════════════════════════════════════════════════════════════════════════════
-- 106 — Accept: the receiving department may READ the machine's open pending
--       jobs while the hand-over to it is waiting.   RLS CHANGE (own PR).
-- ════════════════════════════════════════════════════════════════════════════
-- Owner approval: 2026-12-14 17:56 "एक्सेप्ट से पहले बाकी का काम देखना ... वो करना ही है"
--
-- The gap (static audit 2026-12-14, item 5): while a hand-over is pending the
-- machine's current_department is still the SENDER. A job raised at Finish &
-- Transfer is assigned_department = raised_in_department = sender, and an owed
-- BOM part is 'Stores' / 'Stores'. A scoped user of the RECEIVING department
-- matches none of the arms of pending_handover_items_select (069 form), so the
-- Accept screen's "Still pending" list was empty in Supabase mode; the jobs only
-- appeared after accepting.
--
-- Change (read-only widening, nothing else):
--   1. NEW helper my_incoming_handover_machine_ids(): machines with a hand-over
--      in status 'pending' whose to_department is one of MY departments
--      (users.departments of an ACTIVE user; 'BOM Issued' = Assembly via eff_dept).
--      SECURITY DEFINER, search_path pinned, anon cannot execute. Computed once
--      per statement (InitPlan), same pattern as 069.
--   2. pending_handover_items_select gets ONE extra OR arm:
--        status = 'open' AND machine_id = ANY (my_incoming_handover_machine_ids())
--      Every 069 arm is kept word for word.
-- Who gains: only active users whose departments include the hand-over's
-- to_department (department staff / heads of that department), only OPEN jobs,
-- only of a machine being handed to them, only while the hand-over is pending.
-- Resolved jobs, other machines and other departments stay hidden. The receipts
-- of those open jobs (pending_item_receipts_select checks the job is visible)
-- become readable with them. Unscoped users (super_admin, Admin, updateStage /
-- configDept / release holders) already saw everything — unchanged.
-- Writes: NO insert / update / delete policy or function is changed. The UPDATE
-- policies (receive / resolve) still need pending_can_act(), which the receiver
-- does not have until it accepts.
-- checklist_responses: already readable by the receiver (my_scope_machine_ids
-- covers a hand-over's to_department) — not changed.
-- Guard: aborts, applying nothing, if the policy is not in the 069 form (or the
-- 106 form, so a re-run is a no-op).
-- Rollback (documentation only, never run): 106_accept_sees_sender_jobs_rollback.sql
-- Tests: tests/db/106_accept_sees_sender_jobs_tests.sql, tests/acceptSeesSenderJobs106.test.mjs
-- ════════════════════════════════════════════════════════════════════════════
BEGIN;

DO $$
DECLARE
  v_cmd text; v_perm text; v_qual text; v_norm text;
  f069 constant text := '((SELECTdept_unscoped()ASdept_unscoped)OR(raised_by=(SELECTauth.uid()ASuid))OR(eff_dept(assigned_department)=ANY((SELECTmy_departments()ASmy_departments)::text[]))OR(eff_dept(raised_in_department)=ANY((SELECTmy_departments()ASmy_departments)::text[]))OR(machine_id=ANY((SELECTmy_current_dept_machine_ids()ASmy_current_dept_machine_ids)::bigint[]))OR((COALESCE(assigned_department,''''::text)=''Stores''::text)AND(SELECThas_permission(''inward''::text,''submit''::text)AShas_permission)))';
BEGIN
  SELECT p.cmd, p.permissive, p.qual INTO v_cmd, v_perm, v_qual
    FROM pg_policies p
   WHERE p.schemaname = 'public' AND p.tablename = 'pending_handover_items'
     AND p.policyname = 'pending_handover_items_select';
  IF v_cmd IS NULL THEN
    RAISE EXCEPTION '106 aborted: policy pending_handover_items_select not found — nothing was applied.';
  END IF;
  IF v_cmd <> 'SELECT' OR v_perm <> 'PERMISSIVE' THEN
    RAISE EXCEPTION '106 aborted: pending_handover_items_select is % / %, expected SELECT / PERMISSIVE — nothing was applied.', v_cmd, v_perm;
  END IF;
  v_norm := regexp_replace(COALESCE(v_qual, ''), '\s+', '', 'g');
  IF v_norm <> f069 AND v_norm !~ 'my_incoming_handover_machine_ids' THEN
    RAISE EXCEPTION '106 aborted: pending_handover_items_select is not in the expected 069 form (found: %) — nothing was applied. Send this to the developer.', v_qual;
  END IF;
END $$;

-- Machines being handed INTO one of my departments right now (hand-over pending).
CREATE OR REPLACE FUNCTION public.my_incoming_handover_machine_ids()
RETURNS bigint[] LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT COALESCE(array_agg(DISTINCT h.machine_id), '{}'::bigint[])
    FROM public.handover_events h
   WHERE h.status = 'pending'
     AND h.machine_id IS NOT NULL
     AND h.to_department IS NOT NULL
     AND public.eff_dept(h.to_department) = ANY (public.my_departments());
$$;
REVOKE ALL ON FUNCTION public.my_incoming_handover_machine_ids() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.my_incoming_handover_machine_ids() TO authenticated, service_role;

ALTER POLICY pending_handover_items_select ON public.pending_handover_items
  USING ((SELECT public.dept_unscoped())
         OR raised_by = (SELECT auth.uid())
         OR public.eff_dept(assigned_department)  = ANY ((SELECT public.my_departments())::text[])
         OR public.eff_dept(raised_in_department) = ANY ((SELECT public.my_departments())::text[])
         OR machine_id = ANY ((SELECT public.my_current_dept_machine_ids())::bigint[])
         OR (COALESCE(assigned_department, '') = 'Stores' AND (SELECT public.has_permission('inward', 'submit')))
         OR (status = 'open' AND machine_id = ANY ((SELECT public.my_incoming_handover_machine_ids())::bigint[])));

COMMIT;
