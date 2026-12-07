-- Rollback of 081_abort_machine_create.sql. Removes only what 081 added; no data change.
BEGIN;
DROP FUNCTION IF EXISTS public.abort_machine_create(bigint, bigint, text);
DROP TRIGGER IF EXISTS machine_log_stamp_creator ON public.machine_log;
DROP FUNCTION IF EXISTS public.machine_log_stamp_creator();
COMMIT;
