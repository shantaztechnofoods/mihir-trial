-- 117_audit_stamp_and_anon_revoke_rollback.sql — DOCUMENTATION ONLY, never run without the owner's yes.
-- Puts back the 074 audit stamp (client ts kept; client user_name kept when no users row)
-- and anon EXECUTE on the four permission helpers. No data is touched.
BEGIN;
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
    END IF;
  END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.audit_log_stamp_user() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.has_permission(text, text) TO anon;
GRANT EXECUTE ON FUNCTION public.is_active_user() TO anon;
GRANT EXECUTE ON FUNCTION public.is_super_admin() TO anon;
GRANT EXECUTE ON FUNCTION public.can_view_page(text) TO anon;
COMMIT;
