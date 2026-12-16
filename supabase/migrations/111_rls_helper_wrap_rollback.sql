-- ROLLBACK for 111 — DOCUMENTATION ONLY, never applied by us; run ONLY with the owner's yes.
-- Puts the 28 policies back to their exact pre-111 expressions (as deparsed on Trial
-- 2026-12-16). item_history_insert is NOT listed: 111 never touches it (102 owns it). The boolean meaning is the same either way; only the
-- per-row helper evaluation returns.

BEGIN;
ALTER POLICY audit_insert ON public.audit_log WITH CHECK (is_active_user());
ALTER POLICY fu_delete ON public.follow_ups USING ((has_permission('pipeline'::text, 'receive'::text) OR has_permission('pipeline'::text, 'delete'::text)));
ALTER POLICY fu_insert ON public.follow_ups WITH CHECK (has_permission('pipeline'::text, 'ordered'::text));
ALTER POLICY fu_select ON public.follow_ups USING (is_active_user());
ALTER POLICY fu_update ON public.follow_ups USING (has_permission('pipeline'::text, 'ordered'::text));
ALTER POLICY inward_insert ON public.inward_log WITH CHECK ((has_permission('inward'::text, 'submit'::text) OR has_permission('pipeline'::text, 'receive'::text)));
ALTER POLICY inward_select ON public.inward_log USING (is_active_user());
ALTER POLICY item_history_select ON public.item_history USING (is_active_user());
ALTER POLICY items_delete ON public.items USING (has_permission('inventory'::text, 'delete'::text));
ALTER POLICY items_insert ON public.items WITH CHECK (has_permission('inventory'::text, 'add'::text));
ALTER POLICY items_select ON public.items USING (is_active_user());
ALTER POLICY items_update ON public.items USING ((has_permission('inventory'::text, 'edit'::text) OR has_permission('inventory'::text, 'adjust'::text)));
ALTER POLICY pos_delete ON public.purchase_orders USING ((is_super_admin() OR has_permission('pipeline'::text, 'delete'::text)));
ALTER POLICY pos_insert ON public.purchase_orders WITH CHECK (has_permission('pipeline'::text, 'create'::text));
ALTER POLICY pos_update ON public.purchase_orders USING ((has_permission('pipeline'::text, 'approve'::text) OR has_permission('pipeline'::text, 'reject'::text) OR has_permission('pipeline'::text, 'ordered'::text) OR has_permission('pipeline'::text, 'receive'::text) OR has_permission('pipeline'::text, 'create'::text)));
ALTER POLICY roles_delete ON public.roles USING ((is_super_admin() AND (is_system = false)));
ALTER POLICY roles_insert ON public.roles WITH CHECK (is_super_admin());
ALTER POLICY roles_select ON public.roles USING (is_active_user());
ALTER POLICY roles_update ON public.roles USING (is_super_admin());
ALTER POLICY settings_select ON public.settings USING (is_super_admin());
ALTER POLICY settings_update ON public.settings USING (is_super_admin());
ALTER POLICY settings_upsert ON public.settings WITH CHECK (is_super_admin());
ALTER POLICY stock_movements_select ON public.stock_movements USING (is_active_user());
ALTER POLICY users_delete ON public.users USING (is_super_admin());
ALTER POLICY users_insert ON public.users WITH CHECK (is_super_admin());
ALTER POLICY vendors_delete ON public.vendors USING (has_permission('vendors'::text, 'delete'::text));
ALTER POLICY vendors_insert ON public.vendors WITH CHECK (has_permission('vendors'::text, 'add'::text));
ALTER POLICY vendors_update ON public.vendors USING (has_permission('vendors'::text, 'edit'::text));
COMMIT;
