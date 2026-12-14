-- 100_mt_emergency_import_rollback.sql
-- Undo 100: removes ONLY the three functions it added. The table
-- public.mt_emergency_imports is KEPT (it is the record of which emergency
-- lines were already applied; dropping it would let a re-run apply them twice).
-- No existing table, row, policy, trigger, grant or function is touched.
-- Effect: the sheet's live emergency import gets "Could not find the function"
-- and stops; the dry run inside the sheet keeps working.
--
-- Documentation only: apply only with the owner's yes, in the SQL editor of the right project.

drop function if exists public.mt_emergency_import(text, jsonb, boolean);
drop function if exists public.mt_emergency_apply_one(uuid, bigint, text, text, text, timestamptz);
drop function if exists public.mt_emergency_who(text);
