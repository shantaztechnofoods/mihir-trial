-- Rollback of 115_mt_bom_join_pair.sql — DOCUMENTATION ONLY, never run by the app or CI.
-- Removes the four functions, the helpers and the guard. The column join_pair_group is LEFT in place
-- (dropping it would lose the owner's BOM pairings; drop it by hand only after a backup if ever needed).
-- trial_group_id values written by these functions stay (joined machines stay joined; 104 / 109 still work).
BEGIN;
DROP TRIGGER IF EXISTS joined_group_ready_guard ON public.handover_events;
DROP TRIGGER IF EXISTS joined_group_ready_guard ON public.machine_log;
DROP FUNCTION IF EXISTS public.joined_group_ready_guard();
DROP FUNCTION IF EXISTS public.joined_group_ready_block(bigint);
DROP FUNCTION IF EXISTS public.trial_group_members(bigint);
DROP FUNCTION IF EXISTS public.leave_machine_group(bigint);
DROP FUNCTION IF EXISTS public.join_machine_group(bigint, bigint);
DROP FUNCTION IF EXISTS public.machine_join_check(public.machine_log);
DROP FUNCTION IF EXISTS public.auto_join_paired_machine(bigint);
DROP FUNCTION IF EXISTS public.machine_join_sent_on(public.machine_log);
DROP FUNCTION IF EXISTS public.machine_join_done(public.machine_log);
DROP FUNCTION IF EXISTS public.machine_join_eff_group(uuid);
DROP FUNCTION IF EXISTS public.bom_join_partner_key(text);
DROP FUNCTION IF EXISTS public.bom_set_join_pair(text, text);
DROP TRIGGER IF EXISTS bom_join_pair_guard ON public.bom_definitions;
DROP FUNCTION IF EXISTS public.bom_join_pair_guard();
COMMIT;
