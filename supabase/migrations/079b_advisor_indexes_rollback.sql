-- Rollback for 079b: drop the two indexes. No data is touched.
BEGIN;

DROP INDEX IF EXISTS public.pending_handover_items_raised_in_handover_idx;
DROP INDEX IF EXISTS public.audit_log_type_ts_idx;

COMMIT;
