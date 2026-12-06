-- ════════════════════════════════════════════════════════════════════════════
-- 077 — Pending jobs: the Outward insert policy is limited to the caller's
--       departments.  RLS CHANGE — the owner reviews and runs this SQL himself.
-- ════════════════════════════════════════════════════════════════════════════
-- The gap (found by the worker RLS test): `pending_handover_items_insert_outward`
-- (040, initplan form since 074) only checked
--     raised_by = auth.uid() AND has_permission('outward','bom')
-- Postgres ORs INSERT policies, so any outward.bom holder — every Production
-- user — could raise a pending job on ANY machine, in ANY department, assigned
-- to ANY department. The main policy `pending_handover_items_insert`
-- (accept + machine_in_scope) is not changed here.
--
-- What the app inserts (src/stores/pendingItemsStore.js createPendingItem):
--   * Accept (receiver)          raised_in = from dept, machine being handed TO me
--   * After-Acceptance checklist raised_in = to dept,   machine being handed TO me
--   * Finish & Transfer (sender) raised_in = from dept, machine still IN my dept
--   * Report an issue / During-Work / Assembly start   machine IN my dept
--   * BOM Outward (not issued / extra items, new machine or R crate)
--       raised_in = 'Stores', assigned = 'Stores', kind 'owed',
--       source 'not_issued' | 'bom_outward', no hand-over id
-- New rule for the Outward policy — still raised_by = me AND outward.bom, plus ONE of:
--   a. unscoped caller (super_admin, Admin, updateStage/configDept/release holders);
--   b. the machine is in one of my departments now, or has a pending hand-over
--      INTO one of my departments (pending_raise_machine_scope, below);
--   c. a Stores job from BOM Outward (exact shape above) raised by a Stores-side
--      user: 'Stores' in my departments, or Inward submit (the same Stores rule
--      pending_can_act / the select policy already use). Store keepers keep
--      raising on any machine they issue to; a Production user without Stores
--      rights no longer can, outside their own departments.
-- "raised_in_department is my own" alone is NOT accepted: the client sets that
-- column, so it would re-open the gap.
-- Additive: one new helper function + ALTER of one policy. No rows touched.
-- Guard: aborts, applying nothing, if the policy is not in the 040 or 074 form.
-- Rollback: 077_pending_raise_scope_rollback.sql
-- ════════════════════════════════════════════════════════════════════════════
BEGIN;

-- Guard: the policy must exist, be a permissive INSERT, and be in the expected form.
DO $$
DECLARE
  v_cmd text; v_perm text; v_check text; v_norm text;
  f040 constant text := '((raised_by=auth.uid())ANDhas_permission(''outward''::text,''bom''::text))';
  f074 constant text := '((raised_by=(SELECTauth.uid()ASuid))AND(SELECThas_permission(''outward''::text,''bom''::text)AShas_permission))';
BEGIN
  SELECT p.cmd, p.permissive, p.with_check INTO v_cmd, v_perm, v_check
    FROM pg_policies p
   WHERE p.schemaname = 'public' AND p.tablename = 'pending_handover_items'
     AND p.policyname = 'pending_handover_items_insert_outward';
  IF v_cmd IS NULL THEN
    RAISE EXCEPTION '077 aborted: policy pending_handover_items_insert_outward not found — nothing was applied.';
  END IF;
  IF v_cmd <> 'INSERT' OR v_perm <> 'PERMISSIVE' THEN
    RAISE EXCEPTION '077 aborted: pending_handover_items_insert_outward is % / %, expected INSERT / PERMISSIVE — nothing was applied.', v_cmd, v_perm;
  END IF;
  v_norm := regexp_replace(COALESCE(v_check, ''), '\s+', '', 'g');
  IF v_norm <> f040 AND v_norm <> f074 AND v_norm !~ 'pending_raise_machine_scope' THEN
    RAISE EXCEPTION '077 aborted: pending_handover_items_insert_outward is not in the expected form (found: %) — nothing was applied. Send this to the developer.', v_check;
  END IF;
END $$;

-- Machine is in one of my departments now, or being handed into one of them.
-- SECURITY DEFINER so the check does not depend on the caller's machine_log /
-- handover_events SELECT policies. 'BOM Issued' counts as Assembly (eff_dept).
CREATE OR REPLACE FUNCTION public.pending_raise_machine_scope(p_machine_id bigint) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  WITH d AS (SELECT public.my_departments() AS deps)
  SELECT EXISTS (SELECT 1 FROM public.machine_log m, d
                  WHERE m.id = p_machine_id AND m.current_department IS NOT NULL
                    AND public.eff_dept(m.current_department) = ANY (d.deps))
      OR EXISTS (SELECT 1 FROM public.handover_events h, d
                  WHERE h.machine_id = p_machine_id AND h.status = 'pending'
                    AND public.eff_dept(h.to_department) = ANY (d.deps));
$$;
REVOKE ALL ON FUNCTION public.pending_raise_machine_scope(bigint) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.pending_raise_machine_scope(bigint) TO authenticated, service_role;

ALTER POLICY pending_handover_items_insert_outward ON public.pending_handover_items
  WITH CHECK (
        (raised_by = (SELECT auth.uid()))
    AND (SELECT public.has_permission('outward', 'bom'))
    AND (
          (SELECT public.dept_unscoped())
       OR public.pending_raise_machine_scope(machine_id)
       OR (    raised_in_department = 'Stores'
           AND assigned_department  = 'Stores'
           AND kind = 'owed'
           AND source IN ('not_issued', 'bom_outward')
           AND raised_in_handover_id IS NULL
           AND (   'Stores' = ANY ((SELECT public.my_departments())::text[])
                OR (SELECT public.has_permission('inward', 'submit'))))
    )
  );

COMMIT;
