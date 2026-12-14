-- Reverses 103 (documentation only — never applied by us; the owner decides).
-- Admin loses serial editing again: correct_critical_serial goes back to Super
-- Admin only (re-apply 084_correct_critical_serial.sql after this file), and the
-- two functions 103 added are removed. No data changes: serials already added or
-- changed stay as they are, and their audit rows (critical_serial_added,
-- critical_serial_corrected, machine_serial_changed, old → new) stay in the audit log.
BEGIN;
DROP FUNCTION IF EXISTS public.change_machine_serial(bigint, text, text, text);
DROP FUNCTION IF EXISTS public.add_critical_serial(bigint, bigint, text, text, text);
DROP FUNCTION IF EXISTS public.critical_serial_holder(text, text);
COMMIT;
-- then: \i supabase/migrations/084_correct_critical_serial.sql   (restores the Super-Admin-only body)
