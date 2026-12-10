-- Reverses 084 (documentation only — never applied by us; the owner decides).
-- Removes only what 084 added: the correct_critical_serial function. No data
-- changes: serials already corrected stay as corrected, and their
-- critical_serial_corrected audit rows (old → new) stay in the audit log.
BEGIN;
DROP FUNCTION IF EXISTS public.correct_critical_serial(bigint, text, bigint, text, text, text, text);
COMMIT;
