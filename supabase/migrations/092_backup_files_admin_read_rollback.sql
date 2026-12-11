-- Rollback of 092_backup_files_admin_read.sql — back to "service role only".
-- Effect: Backup Now (Settings → Data & Backup) fails again in Supabase mode
-- (permission denied for table backup_files). Never run this on Live without the owner.
BEGIN;
DROP POLICY IF EXISTS backup_files_admin_read ON public.backup_files;
REVOKE SELECT ON public.backup_files FROM authenticated;
COMMIT;
