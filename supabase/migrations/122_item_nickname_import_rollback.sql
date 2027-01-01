-- ROLLBACK for 122_item_nickname_import.sql — DOCUMENTATION ONLY, never run on Live (CLAUDE.md §5).
-- Removes the import functions and tables. items.nickname is KEPT (dropping a column loses data; a
-- two-stage plan with the owner is needed for that). Batches / rows hold the undo history: export them first.
BEGIN;
DROP FUNCTION IF EXISTS public.item_import_undo(uuid);
DROP FUNCTION IF EXISTS public.item_import_commit(uuid);
DROP FUNCTION IF EXISTS public.item_import_stage(uuid, jsonb, jsonb);
DROP POLICY IF EXISTS item_import_batch_rows_admin_read ON public.item_import_batch_rows;
DROP POLICY IF EXISTS item_import_batches_admin_read ON public.item_import_batches;
DROP TABLE IF EXISTS public.item_import_batch_rows;
DROP TABLE IF EXISTS public.item_import_batches;
DROP FUNCTION IF EXISTS public.item_import_is_admin();
-- Optional, only with the owner's yes (frees the uniqueness rule, keeps the data):
-- DROP INDEX IF EXISTS public.items_nickname_norm_key;
-- DROP FUNCTION IF EXISTS public.item_nickname_norm(text);   -- only after the index is dropped
COMMIT;
