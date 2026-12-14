-- 106 rollback — DOCUMENTATION ONLY, never run without the owner's yes.
-- Restores pending_handover_items_select to the exact 069 form and drops the
-- 106 helper. Nothing else was changed by 106.
BEGIN;
ALTER POLICY pending_handover_items_select ON public.pending_handover_items
  USING ((SELECT public.dept_unscoped())
         OR raised_by = (SELECT auth.uid())
         OR public.eff_dept(assigned_department)  = ANY ((SELECT public.my_departments())::text[])
         OR public.eff_dept(raised_in_department) = ANY ((SELECT public.my_departments())::text[])
         OR machine_id = ANY ((SELECT public.my_current_dept_machine_ids())::bigint[])
         OR (COALESCE(assigned_department, '') = 'Stores' AND (SELECT public.has_permission('inward', 'submit'))));
DROP FUNCTION IF EXISTS public.my_incoming_handover_machine_ids();
COMMIT;
