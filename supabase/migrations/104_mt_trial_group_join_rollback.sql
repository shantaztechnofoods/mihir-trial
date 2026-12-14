-- Rollback for 104_mt_trial_group_join.sql — DOCUMENTATION ONLY, never run on Trial or Live
-- without the owner's yes. Dropping trial_group_id loses which machines were joined (the Trial
-- Certificate JSON on each machine still lists every serial of its group).
BEGIN;
DROP TRIGGER IF EXISTS machine_trial_group_guard ON public.machine_log;
DROP FUNCTION IF EXISTS public.machine_trial_group_guard();
DROP FUNCTION IF EXISTS public.join_trial_group(bigint, bigint);
DROP FUNCTION IF EXISTS public.leave_trial_group(bigint);
DROP FUNCTION IF EXISTS public.trial_group_check_machine(public.machine_log, text);
DROP FUNCTION IF EXISTS public.trial_group_caller();
DROP INDEX IF EXISTS public.machine_log_trial_group_id_idx;
ALTER TABLE public.machine_log DROP COLUMN IF EXISTS trial_group_id;
COMMIT;
