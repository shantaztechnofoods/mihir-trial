-- ─────────────────────────────────────────────────────────────────────────────
-- 090_backup_files_admin_read.sql — fix "Backup Now" (Settings → Data & Backup)
--
-- Problem (2026-12-11, notes 11-backup #5): the in-app JSON backup reads every
-- table in BACKUP_TABLES (src/modules/settings/backupData.js), which includes
-- backup_files. Migration 071 revoked ALL on backup_files from authenticated, so
-- the read fails with 42501 "permission denied for table backup_files", and
-- because the backup saves only when every table succeeds, NO file is produced
-- for anyone.
--
-- Fix (additive only): let authenticated SELECT the table, and let RLS decide
-- which rows: Super Admin and Admin see every row; every other login sees 0 rows
-- (an empty list, not an error) — so Backup Now completes for every role.
-- backup_files holds only "<bucket>/<path> → Drive file id + size" bookkeeping,
-- no secrets. INSERT / UPDATE / DELETE stay revoked (service role only).
-- No existing policy, table, row or function is changed.
--
-- Rollback: 090_backup_files_admin_read_rollback.sql
-- ─────────────────────────────────────────────────────────────────────────────
BEGIN;

GRANT SELECT ON public.backup_files TO authenticated;

DROP POLICY IF EXISTS backup_files_admin_read ON public.backup_files;
CREATE POLICY backup_files_admin_read ON public.backup_files
  FOR SELECT TO authenticated
  USING (
    (SELECT public.is_super_admin())
    OR EXISTS (
      SELECT 1 FROM public.users u
       WHERE u.id = (SELECT auth.uid()) AND u.status = 'active' AND u.role_key IN ('super_admin', 'Admin')
    )
  );

DO $$
BEGIN
  IF NOT (SELECT relrowsecurity FROM pg_class WHERE oid = 'public.backup_files'::regclass) THEN
    RAISE EXCEPTION 'backup_files must keep RLS on';
  END IF;
  IF has_table_privilege('anon', 'public.backup_files', 'SELECT') THEN
    RAISE EXCEPTION 'anon must not read backup_files';
  END IF;
  IF has_table_privilege('authenticated', 'public.backup_files', 'INSERT')
     OR has_table_privilege('authenticated', 'public.backup_files', 'UPDATE')
     OR has_table_privilege('authenticated', 'public.backup_files', 'DELETE') THEN
    RAISE EXCEPTION 'authenticated must not write backup_files';
  END IF;
  RAISE NOTICE '090 backup_files admin read OK';
END $$;

COMMIT;
