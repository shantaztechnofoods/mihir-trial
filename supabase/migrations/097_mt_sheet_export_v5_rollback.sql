-- 097_mt_sheet_export_v5_rollback.sql
-- Undo 097: removes ONLY the three functions it added. No table, row, policy,
-- grant or existing function (mt_sheet_export / mt_sheet_version / mt_sheet_auth)
-- is touched, so the existing Google Sheet sync keeps working unchanged.
-- Effect: the v5 recovery tabs / PC recovery files stop receiving new rows
-- (their last copy stays where it is). Safe to run more than once.
--
-- Apply only with the owner's yes, in the SQL editor of the right project.

drop function if exists public.mt_sheet_export_recovery(text, text, text, integer, timestamptz);
drop function if exists public.mt_recovery_catalog();
drop function if exists public.mt_recovery_scrub(jsonb);
