-- Reverses 102 (documentation only — never applied by us; the owner decides).
-- Puts back the 074 stock_movement_allowed() body and the 006 / 073 / 014
-- policy expressions. WARNING: this re-opens findings #1 (sign), #3 (any Give
-- Material user can wipe Pending Stock), #7 (any user can delete item photos)
-- and #9 (any user can insert item_history). No data changes.
-- The client change in pendingStore.deletePending (zero, then delete) keeps
-- working with the old policy too.
BEGIN;
CREATE OR REPLACE FUNCTION public.stock_movement_allowed(p_movement_type text, p_qty numeric)
RETURNS boolean
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF p_movement_type = 'purchase_in' AND COALESCE(p_qty, 0) < 0 THEN
    p_movement_type := 'production_issue';
  END IF;
  RETURN CASE p_movement_type
    WHEN 'purchase_in' THEN
         public.has_permission('inward', 'submit')
      OR public.has_permission('pipeline', 'receive')
      OR public.has_permission('inventory', 'adjust')
    WHEN 'production_issue' THEN
         public.has_permission('outward', 'bom')
      OR public.has_permission('outward', 'manual')
      OR public.has_permission('outward', 'delete')
      OR public.has_permission('pending', 'fulfill')
      OR public.has_permission('inventory', 'adjust')
      OR public.has_permission('inward', 'submit')
    WHEN 'return_in' THEN
         public.has_permission('outward', 'bom')
      OR public.has_permission('outward', 'delete')
      OR public.has_permission('inventory', 'adjust')
    WHEN 'manual_adjustment' THEN
         public.has_permission('inventory', 'adjust')
    ELSE public.has_permission('inventory', 'adjust')
  END;
END $$;
REVOKE ALL ON FUNCTION public.stock_movement_allowed(text, numeric) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.stock_movement_allowed(text, numeric) TO authenticated, service_role;

ALTER POLICY pending_delete ON public.pending_log USING (
  has_permission('pending','clear') OR has_permission('pending','fulfill')
);
ALTER POLICY item_media_auth_update ON storage.objects
  USING (bucket_id = 'item-media' AND (SELECT public.is_active_user()))
  WITH CHECK (bucket_id = 'item-media' AND (SELECT public.is_active_user()));
ALTER POLICY item_media_auth_delete ON storage.objects
  USING (bucket_id = 'item-media' AND (SELECT public.is_active_user()));
ALTER POLICY item_history_insert ON public.item_history WITH CHECK (public.is_active_user());
COMMIT;
