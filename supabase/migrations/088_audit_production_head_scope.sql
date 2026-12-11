-- ════════════════════════════════════════════════════════════════════════════
-- 088 — Production Head reads only his own departments' audit rows
-- ════════════════════════════════════════════════════════════════════════════
-- Owner, 2026-12-11 10:36 IST: "प्रोडक्शन हेड ... अपने डिपार्टमेंट और वो सब का
-- उसको देखना चाहिए".
--
-- Before: audit_select = dept_unscoped() OR user_id = me. The Production Head
-- role holds machines.release, so dept_unscoped() is true and he could read the
-- WHOLE audit log (purchases, users, settings, every department).
--
-- Fix: one RESTRICTIVE select policy, ANDed with the existing permissive
-- audit_select (which stays as it is). For a user whose role_key is
-- 'Production Head' a row is visible only when it is
--   * his own action (user_id = auth.uid()), or
--   * about one of his departments: details.department / toDepartment /
--     fromDepartment / assignedDepartment / stage / from / to is one of
--     my_departments() ('BOM Issued' counts as Assembly, like eff_dept), or
--     details.machineId is a machine in my_scope_machine_ids(), or
--   * done by a user who works in one of his departments.
-- Every other role (Super Admin, Admin, Store Manager, Production, department
-- staff, …) is untouched: the CASE returns true for them.
-- NOTE: a Production Head with NO departments sees only his own actions —
-- the Super Admin gives him his departments in User Management.
-- Additive: two helper functions and one policy. No table, column or row
-- changes; the existing audit_select / audit_insert policies are unchanged.
-- Rollback (documentation only, never run): 088_audit_production_head_scope_rollback.sql
-- Tests: tests/db/087_089_db_security_tests.sql
-- ════════════════════════════════════════════════════════════════════════════
BEGIN;

CREATE OR REPLACE FUNCTION public.is_production_head()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT EXISTS (SELECT 1 FROM public.users
                  WHERE id = auth.uid() AND status = 'active' AND role_key = 'Production Head');
$$;

REVOKE ALL ON FUNCTION public.is_production_head() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.is_production_head() TO authenticated;

CREATE OR REPLACE FUNCTION public.audit_row_in_departments(
  p_details jsonb, p_user_id uuid, p_depts text[], p_machine_ids bigint[])
RETURNS boolean
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  k text;
  v text;
BEGIN
  IF p_depts IS NULL OR cardinality(p_depts) = 0 THEN
    RETURN false;
  END IF;
  IF jsonb_typeof(p_details) = 'object' THEN
    FOREACH k IN ARRAY ARRAY['department', 'toDepartment', 'fromDepartment', 'assignedDepartment', 'stage', 'from', 'to'] LOOP
      v := p_details ->> k;
      IF v IS NOT NULL AND public.eff_dept(v) = ANY (p_depts) THEN
        RETURN true;
      END IF;
    END LOOP;
    v := p_details ->> 'machineId';
    IF v ~ '^[0-9]{1,18}$' AND v::bigint = ANY (COALESCE(p_machine_ids, '{}'::bigint[])) THEN
      RETURN true;
    END IF;
  END IF;
  IF p_user_id IS NOT NULL THEN
    RETURN EXISTS (SELECT 1 FROM public.users WHERE id = p_user_id AND COALESCE(departments, '{}') && p_depts);
  END IF;
  RETURN false;
END $$;

REVOKE ALL ON FUNCTION public.audit_row_in_departments(jsonb, uuid, text[], bigint[]) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.audit_row_in_departments(jsonb, uuid, text[], bigint[]) TO authenticated;

DROP POLICY IF EXISTS audit_select_production_head_scope ON public.audit_log;
CREATE POLICY audit_select_production_head_scope ON public.audit_log
  AS RESTRICTIVE
  FOR SELECT
  TO authenticated
  USING (
    CASE WHEN (SELECT public.is_production_head())
      THEN user_id = (SELECT auth.uid())
           OR public.audit_row_in_departments(details, user_id,
                (SELECT public.my_departments()), (SELECT public.my_scope_machine_ids()))
      ELSE true
    END
  );

COMMIT;
