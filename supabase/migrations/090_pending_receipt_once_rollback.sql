-- 090_pending_receipt_once_rollback.sql — undo 090 (receipt retry key).
-- Safe: receipts, stock and pending jobs are NOT touched. Only the key table
-- and the wrapper function go; the app then falls back to receive_pending_part
-- (it treats a missing receive_pending_part_once as "not installed").
-- Run only on the owner's say-so, and never on ERP LIVE from this repo.
BEGIN;
DROP FUNCTION IF EXISTS public.receive_pending_part_once(bigint, numeric, text, jsonb, text, text);
DROP TABLE IF EXISTS public.pending_receipt_requests;
COMMIT;
