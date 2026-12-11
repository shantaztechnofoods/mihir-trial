-- Reverses 096 (documentation only — never applied by the builder; the owner decides).
--
-- BEFORE running it: no PO may still be 'partial', or step 1 fails (the old CHECK
-- does not allow it). Find them with
--   SELECT id, vendor, line_items FROM public.purchase_orders WHERE status = 'partial';
-- and finish each one in the app first (Receive rest → received) or Super Admin
-- Reverse Receive (→ ordered). Never change their status by hand: stock was
-- already added for what arrived.
--
-- After the rollback receive_po is the 079 version again: a short receive closes
-- the PO as 'received' (the rest can no longer be received), and the
-- line_items[].receivedQty values already saved stay (View PO still shows them).
-- No data is deleted.
BEGIN;

-- 1. status CHECK back to the 003 list.
ALTER TABLE public.purchase_orders DROP CONSTRAINT IF EXISTS purchase_orders_status_check;
ALTER TABLE public.purchase_orders ADD CONSTRAINT purchase_orders_status_check CHECK (status IN
  ('draft','review','pending','approved','rejected','ordered','overdue','received'));

-- 2. received qty guard (new in 096).
DROP TRIGGER IF EXISTS purchase_orders_received_qty_guard ON public.purchase_orders;
DROP FUNCTION IF EXISTS public.purchase_orders_received_qty_guard();

COMMIT;

-- 3. receive_po: re-run supabase/migrations/079_inward_arrived_qty.sql (CREATE OR REPLACE,
--    same signature and grants).
-- 4. status guard: re-run section A of supabase/migrations/080_db_hardening.sql
--    (CREATE OR REPLACE FUNCTION public.purchase_orders_status_guard … only that function;
--    the trigger itself was not changed by 096).
-- 5. Then: DROP FUNCTION IF EXISTS public.po_received_by_code(jsonb);
--    (only after step 3/4, nothing else uses it).
