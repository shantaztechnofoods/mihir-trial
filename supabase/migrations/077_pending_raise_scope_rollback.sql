-- 077_pending_raise_scope_rollback.sql — undo 077_pending_raise_scope.sql.
-- Puts pending_handover_items_insert_outward back in its 074 form and drops the
-- 077 helper. No row is touched. NOTE: rolling back re-opens the gap (any
-- outward.bom holder may raise a pending job on any machine / department).
BEGIN;

ALTER POLICY pending_handover_items_insert_outward ON public.pending_handover_items
  WITH CHECK ((raised_by = (SELECT auth.uid())) AND (SELECT public.has_permission('outward', 'bom')));

DROP FUNCTION IF EXISTS public.pending_raise_machine_scope(bigint);

COMMIT;
