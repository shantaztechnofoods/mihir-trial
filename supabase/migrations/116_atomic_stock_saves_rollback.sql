-- 116_atomic_stock_saves_rollback.sql — DOCUMENTATION ONLY, never run without the owner's yes.
-- Undoes 116 (atomic Inward / BOM issue / Pending fulfil saves with a retry key).
-- Safe for data: stock, inward_log, outward_log, pending_log and the ledger are NOT touched.
-- Only the key table and the four new functions go; the app then sees the functions as
-- "not installed" (PGRST202) and uses the old two-step path again.
-- The key table holds only replay answers; dropping it loses no business data.
BEGIN;
DROP FUNCTION IF EXISTS public.pending_fulfil_atomic(text, bigint, numeric, numeric, text);
DROP FUNCTION IF EXISTS public.bom_issue_atomic(text, jsonb, jsonb, jsonb);
DROP FUNCTION IF EXISTS public.inward_save_atomic(text, text, numeric, jsonb);
DROP FUNCTION IF EXISTS public.stock_save_finish(text, jsonb);
DROP FUNCTION IF EXISTS public.stock_save_claim(text, text);
DROP TABLE IF EXISTS public.stock_save_requests;
COMMIT;
