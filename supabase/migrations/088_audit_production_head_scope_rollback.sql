-- Reverses 088 (documentation only — never applied by us; the owner decides).
-- Removes only what 088 added: the restrictive Production Head audit policy and
-- its two helper functions. The Production Head then reads the whole audit log
-- again (through audit_select / dept_unscoped). No data changes.
BEGIN;
DROP POLICY IF EXISTS audit_select_production_head_scope ON public.audit_log;
DROP FUNCTION IF EXISTS public.audit_row_in_departments(jsonb, uuid, text[], bigint[]);
DROP FUNCTION IF EXISTS public.is_production_head();
COMMIT;
