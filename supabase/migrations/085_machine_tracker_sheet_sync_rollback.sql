-- 085_machine_tracker_sheet_sync_rollback.sql
-- NEVER RUN WITHOUT THE OWNER'S EXPLICIT YES IN CHAT. (*_rollback.sql files are never applied by CI or promotion.)
-- DO NOT RUN unless the owner asks. Removes ONLY the objects added by 085.
-- No existing ERP table or data is touched. The Google Sheet keeps its last
-- copy; it simply stops updating (banner turns red).
--
-- Gentler alternative (keeps everything, stops one Sheet):
--   update public.sheet_sync_clients set status = 'revoked' where id = <n>;

drop function if exists public.mt_sheet_export(text, text[]);
drop function if exists public.mt_sheet_version(text);
-- mt_sheet_pair: never created by the final 085. On MIHIR TRIAL an early draft created it
-- (2026-12-10); 085b revoked every grant (nobody can call it) and its DROP awaits a confirmed run.
drop function if exists public.mt_sheet_pair(text, text);
drop function if exists public.mt_sheet_auth(text);
drop table if exists public.sheet_sync_clients;
drop index if exists public.audit_log_module_id_idx;
