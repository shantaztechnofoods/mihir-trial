-- Rollback for 076_lock_po_vendor_read.sql — restores the 006 read policies
-- (any active user can read purchase_orders and vendors). Writes were never changed.
BEGIN;
DROP POLICY IF EXISTS pos_select ON public.purchase_orders;
CREATE POLICY pos_select ON public.purchase_orders FOR SELECT USING (is_active_user());
DROP POLICY IF EXISTS vendors_select ON public.vendors;
CREATE POLICY vendors_select ON public.vendors FOR SELECT USING (is_active_user());
COMMIT;
