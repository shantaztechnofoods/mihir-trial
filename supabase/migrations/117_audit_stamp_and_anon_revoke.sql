-- ════════════════════════════════════════════════════════════════════════════
-- 117 — audit rows cannot be forged; permission helpers closed to anon
--       (weak point 4, 21 Dec 2026)
-- ════════════════════════════════════════════════════════════════════════════
-- Owner approval: 2026-12-21 18:36 "सब आप कर दो ... जो भी करना पड़े यार प्लीज"
--
-- A. audit_log (owner-approved change of audit_log_stamp_user(), 074 F):
--    for a signed-in caller (a user JWT) the row ALWAYS gets
--      * user_id   = auth.uid()                       (074 already did this)
--      * user_name / user_role from public.users       (074 did this only when
--        the users row was found — otherwise the client's text stayed; now it
--        becomes 'Unknown user' / NULL, never the client's words)
--      * ts        = now()                             NEW: a client can no
--        longer back-date or forward-date an audit row. The app never sends
--        ts (auditStore.toSupabaseRow), so no existing insert changes.
--    Rows written without a user JWT (service role: Edge Functions, the backup
--    restore tool, SQL editor, pg_cron) are left exactly as given — a restore
--    keeps the original times.
--
-- B. anon may no longer EXECUTE the permission-check helpers
--      has_permission(text,text), is_active_user(), is_super_admin(),
--      can_view_page(text)
--    (SECURITY DEFINER; they answered "does this account have …" for anyone
--    holding the public anon key). The app never calls them before sign-in:
--    login is supabase.auth.signInWithPassword, the login page reads no table,
--    and every data read happens after a session exists. RLS policies that use
--    them keep working for signed-in users (authenticated keeps EXECUTE) and for
--    SECURITY DEFINER functions (they run as the owner). An anon REST read of a
--    table whose policy calls them now ends in "permission denied" instead of an
--    empty list — the anon key still sees no rows either way.
--    PUBLIC is revoked too (otherwise anon would inherit EXECUTE from PUBLIC).
--    Kept for anon on purpose: is_service_caller() (used inside triggers for any
--    caller) and the key-checked Google Sheet functions mt_sheet_* /
--    mt_emergency_import (they check their own key).
--    Each REVOKE runs only when the function exists (safe on Live and Trial).
--
-- No table, column, policy or row changes. Additive / idempotent.
-- Rollback (documentation only, never run): 117_audit_stamp_and_anon_revoke_rollback.sql
-- Tests: tests/db/116_117_weak_points_tests.sql
-- ════════════════════════════════════════════════════════════════════════════
BEGIN;

-- ── A. audit_log: real caller and server time ──────────────────────────────
CREATE OR REPLACE FUNCTION public.audit_log_stamp_user()
RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
  v_uid  uuid := auth.uid();
  v_name text;
  v_role text;
BEGIN
  IF v_uid IS NOT NULL THEN
    SELECT COALESCE(NULLIF(btrim(full_name), ''), username::text), role_key
      INTO v_name, v_role FROM public.users WHERE id = v_uid;
    NEW.user_id := v_uid;
    IF FOUND THEN
      NEW.user_name := v_name;
      NEW.user_role := v_role;
    ELSE
      NEW.user_name := 'Unknown user';
      NEW.user_role := NULL;
    END IF;
    NEW.ts := now();                                -- 117: never the client's time
  END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.audit_log_stamp_user() FROM PUBLIC, anon, authenticated;
-- Trigger audit_log_stamp_user (074) already calls this function; re-created
-- only if it is missing, so the order of BEFORE INSERT triggers stays as is.
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_trigger WHERE tgname = 'audit_log_stamp_user'
                   AND tgrelid = 'public.audit_log'::regclass) THEN
    CREATE TRIGGER audit_log_stamp_user BEFORE INSERT ON public.audit_log
      FOR EACH ROW EXECUTE FUNCTION public.audit_log_stamp_user();
  END IF;
END $$;

-- ── B. permission helpers: no EXECUTE for anon ─────────────────────────────
DO $$
DECLARE
  f text;
BEGIN
  FOREACH f IN ARRAY ARRAY[
    'public.has_permission(text,text)',
    'public.is_active_user()',
    'public.is_super_admin()',
    'public.can_view_page(text)'
  ] LOOP
    IF to_regprocedure(f) IS NOT NULL THEN
      EXECUTE format('REVOKE EXECUTE ON FUNCTION %s FROM PUBLIC, anon', f);
      EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO authenticated, service_role', f);
    END IF;
  END LOOP;
END $$;

COMMIT;
