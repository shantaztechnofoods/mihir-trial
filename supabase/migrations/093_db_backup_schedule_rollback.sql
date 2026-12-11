-- Rollback of 093_db_backup_schedule.sql. Stops the daily Supabase-side backup.
-- Never run on Live without the owner's yes. The bucket erp-db-backups and its ZIPs
-- are LEFT IN PLACE on purpose (they are the backups); remove them by hand only if
-- the owner asks (Dashboard → Storage).
BEGIN;
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_extension WHERE extname = 'pg_cron') THEN
    -- dynamic SQL: cron.job does not exist where pg_cron is not installed
    EXECUTE $q$SELECT cron.unschedule(jobid) FROM cron.job WHERE jobname = 'shantaz-db-backup-daily'$q$;
  END IF;
END $$;
DROP FUNCTION IF EXISTS public.db_backup_health(text);
DROP FUNCTION IF EXISTS public.db_backup_kick();
DELETE FROM public.backup_secrets WHERE key IN ('db_backup_cron_token', 'db_backup_function_url');
DROP TABLE IF EXISTS public.db_backup_runs;
-- pg_cron / pg_net extensions are left installed (other jobs may use them).
COMMIT;
