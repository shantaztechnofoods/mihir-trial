-- Rollback for 110_ready_accept_permission.sql — DOCUMENTATION ONLY, never run on Trial or Live
-- without the owner's yes. Afterwards any login with Machines → Accept can accept into Ready again.
BEGIN;
DROP POLICY IF EXISTS handover_events_accept_ready ON public.handover_events;
UPDATE public.roles SET actions = jsonb_set(actions, '{machines}', (actions -> 'machines') - 'acceptReady')
 WHERE jsonb_typeof(actions -> 'machines') = 'object';
COMMIT;
