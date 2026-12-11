-- Reverses 089 (documentation only — never applied by us; the owner decides).
-- Removes only what 089 added: the BOM-issuer select policy, the created_by
-- stamp trigger and the serial-duplicate guard. WARNING: a Store Manager's BOM
-- issue then fails again in Supabase mode ("Machine not saved"). No data
-- changes: created_by values already stamped stay (they are only informational).
BEGIN;
DROP POLICY IF EXISTS machine_select_bom_issuer ON public.machine_log;
DROP TRIGGER IF EXISTS machine_log_serial_guard ON public.machine_log;
DROP FUNCTION IF EXISTS public.machine_log_serial_guard();
DROP TRIGGER IF EXISTS machine_log_stamp_creator ON public.machine_log;
DROP FUNCTION IF EXISTS public.machine_log_stamp_creator();
COMMIT;
