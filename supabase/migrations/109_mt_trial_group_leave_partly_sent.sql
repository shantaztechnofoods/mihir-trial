-- ════════════════════════════════════════════════════════════════════════════
-- 109 — Trial: Admin can Unjoin a machine left in Trial after a half-finished group send
-- ════════════════════════════════════════════════════════════════════════════
-- Daily sweep 2026-12-15 (#617 joined Trial machines M + R), owner approval 2026-12-15 15:54.
-- Bug: Finish & Transfer on a joined group sent one machine to Ready, the other failed (network),
-- and Ready accepted the first one before Finish was pressed again. leave_trial_group (104)
-- refuses while ANY machine of the group is not accepted in Trial, so the machine still in Trial
-- could never be unjoined — not even by an Admin.
--
-- CREATE OR REPLACE public.leave_trial_group(p_machine_id) — the same function as 104, plus ONE
-- extra case: when the caller is an ACTIVE Super Admin or Admin, the machine being unjoined is
-- still accepted in Trial, and every OTHER machine of the group is either still accepted in Trial
-- or already sent on to Ready (Trial → Ready hand-over waiting, or Ready / completed), at least
-- one of them sent — then ONLY this machine leaves the group (the machines already sent keep
-- their group id; their certificates are untouched). Every other call behaves exactly as in 104
-- (same checks, same messages, same audit row machine_pair_unjoined, details gain 'partlySent').
-- No column, policy, trigger, stage, hand-over, stock or certificate is changed; no row is
-- changed by applying this file.
-- Rollback (documentation only, never run): 109_mt_trial_group_leave_partly_sent_rollback.sql
-- Tests: tests/mtTrialGroupPartialFinish.test.mjs
-- ════════════════════════════════════════════════════════════════════════════
BEGIN;

CREATE OR REPLACE FUNCTION public.leave_trial_group(p_machine_id bigint)
RETURNS integer
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
  v_user  public.users;
  v_group uuid;
  v_m     public.machine_log;
  v_me    public.machine_log;
  v_ids   jsonb := '[]'::jsonb;
  v_sers  jsonb := '[]'::jsonb;
  v_lbl   text  := '';
  v_n     integer;
  v_left  integer;
  v_partly boolean := false;
  v_bad    boolean := false;
BEGIN
  v_user := public.trial_group_caller();
  SELECT trial_group_id INTO v_group FROM public.machine_log WHERE id = p_machine_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'Machine not found' USING ERRCODE = 'P0002'; END IF;
  IF v_group IS NULL THEN RAISE EXCEPTION 'This machine is not joined' USING ERRCODE = '55000'; END IF;
  FOR v_m IN SELECT * FROM public.machine_log WHERE trial_group_id = v_group ORDER BY id FOR UPDATE LOOP
    IF v_m.id = p_machine_id THEN v_me := v_m; END IF;
    v_ids  := v_ids  || to_jsonb(v_m.id);
    v_sers := v_sers || to_jsonb(coalesce(v_m.serial_no, ''));
    v_lbl  := v_lbl || CASE WHEN v_lbl = '' THEN '' ELSE ' + ' END || v_m.bom_key || ' ' || coalesce(nullif(v_m.serial_no, ''), '#' || v_m.id);
    -- Sent on to Ready by an earlier (half-finished) group send?
    IF v_m.id <> p_machine_id AND (
         v_m.status = 'completed' OR v_m.stage = 'Ready' OR coalesce(v_m.current_department, v_m.stage) = 'Ready'
         OR (v_m.pending_handover_id IS NOT NULL AND coalesce(v_m.current_department, v_m.stage) = 'Trial')) THEN
      v_partly := true;
    ELSIF v_m.status = 'completed' OR v_m.stage = 'Ready' OR coalesce(v_m.current_department, v_m.stage) <> 'Trial'
          OR v_m.pending_handover_id IS NOT NULL THEN
      v_bad := true;   -- this machine (or another one) is not accepted in Trial and not sent to Ready
    END IF;
  END LOOP;
  IF v_me.id IS NULL THEN RAISE EXCEPTION 'This machine is not joined' USING ERRCODE = '55000'; END IF;
  -- Only an Admin / Super Admin, and only when nothing else is out of place, takes the new case.
  IF NOT (v_partly AND NOT v_bad AND v_user.role_key IN ('super_admin', 'Admin')) THEN
    v_partly := false;
    FOR v_m IN SELECT * FROM public.machine_log WHERE trial_group_id = v_group ORDER BY id LOOP
      PERFORM public.trial_group_check_machine(v_m, 'Already sent on from Trial — the join can no longer be removed');
    END LOOP;
  END IF;

  PERFORM set_config('erp.trial_group_rpc', 'on', true);
  SELECT count(*) - 1 INTO v_left FROM public.machine_log WHERE trial_group_id = v_group;
  IF v_left <= 1 AND NOT v_partly THEN
    UPDATE public.machine_log SET trial_group_id = NULL WHERE trial_group_id = v_group;   -- one left: single again
  ELSE
    UPDATE public.machine_log SET trial_group_id = NULL WHERE id = v_me.id;               -- partly sent: only this machine
  END IF;
  GET DIAGNOSTICS v_n = ROW_COUNT;
  PERFORM set_config('erp.trial_group_rpc', '', true);

  INSERT INTO public.audit_log (user_id, user_name, user_role, type, module, action, ref, serial_no, old_value, details)
  VALUES (v_user.id, coalesce(v_user.full_name, v_user.username, 'User'), v_user.role_key,
          'machine_pair_unjoined', 'Machine',
          format('Trial machine unjoined: %s %s (group was %s)', v_me.bom_key, coalesce(nullif(v_me.serial_no, ''), '#' || v_me.id), v_lbl),
          v_me.bom_key, v_me.serial_no, jsonb_build_object('trialGroupId', v_group),
          jsonb_build_object('trialGroupId', v_group, 'machineId', v_me.id, 'machineIds', v_ids, 'serials', v_sers, 'cleared', v_n, 'partlySent', v_partly));
  RETURN v_n;
END $$;
REVOKE ALL ON FUNCTION public.leave_trial_group(bigint) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.leave_trial_group(bigint) TO authenticated;

COMMIT;
