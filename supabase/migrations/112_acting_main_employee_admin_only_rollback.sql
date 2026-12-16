-- Rollback for 112_acting_main_employee_admin_only.sql — DOCUMENTATION ONLY, never applied by us;
-- run on Trial or Live only with the owner's yes. Afterwards a user with Machines → Finish &
-- Transfer can again name any login as Main Employee through the REST API (SEC-003 reopens).
-- No data changes: hand-over rows are untouched.
BEGIN;
DROP POLICY IF EXISTS handover_events_main_employee_admin ON public.handover_events;
COMMIT;
