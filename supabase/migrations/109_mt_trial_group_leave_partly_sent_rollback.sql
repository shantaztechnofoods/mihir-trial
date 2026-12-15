-- Rollback for 109_mt_trial_group_leave_partly_sent.sql — DOCUMENTATION ONLY, never run on Trial or Live
-- without the owner's yes. Puts back leave_trial_group exactly as migration 104 defined it (an Admin
-- can then no longer unjoin a machine whose group partner was already sent to Ready).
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
BEGIN
  v_user := public.trial_group_caller();
  SELECT trial_group_id INTO v_group FROM public.machine_log WHERE id = p_machine_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'Machine not found' USING ERRCODE = 'P0002'; END IF;
  IF v_group IS NULL THEN RAISE EXCEPTION 'This machine is not joined' USING ERRCODE = '55000'; END IF;
  FOR v_m IN SELECT * FROM public.machine_log WHERE trial_group_id = v_group ORDER BY id FOR UPDATE LOOP
    PERFORM public.trial_group_check_machine(v_m, 'Already sent on from Trial — the join can no longer be removed');
    IF v_m.id = p_machine_id THEN v_me := v_m; END IF;
    v_ids  := v_ids  || to_jsonb(v_m.id);
    v_sers := v_sers || to_jsonb(coalesce(v_m.serial_no, ''));
    v_lbl  := v_lbl || CASE WHEN v_lbl = '' THEN '' ELSE ' + ' END || v_m.bom_key || ' ' || coalesce(nullif(v_m.serial_no, ''), '#' || v_m.id);
  END LOOP;
  IF v_me.id IS NULL THEN RAISE EXCEPTION 'This machine is not joined' USING ERRCODE = '55000'; END IF;

  PERFORM set_config('erp.trial_group_rpc', 'on', true);
  SELECT count(*) - 1 INTO v_left FROM public.machine_log WHERE trial_group_id = v_group;
  IF v_left <= 1 THEN
    UPDATE public.machine_log SET trial_group_id = NULL WHERE trial_group_id = v_group;   -- one left: single again
  ELSE
    UPDATE public.machine_log SET trial_group_id = NULL WHERE id = v_me.id;
  END IF;
  GET DIAGNOSTICS v_n = ROW_COUNT;
  PERFORM set_config('erp.trial_group_rpc', '', true);

  INSERT INTO public.audit_log (user_id, user_name, user_role, type, module, action, ref, serial_no, old_value, details)
  VALUES (v_user.id, coalesce(v_user.full_name, v_user.username, 'User'), v_user.role_key,
          'machine_pair_unjoined', 'Machine',
          format('Trial machine unjoined: %s %s (group was %s)', v_me.bom_key, coalesce(nullif(v_me.serial_no, ''), '#' || v_me.id), v_lbl),
          v_me.bom_key, v_me.serial_no, jsonb_build_object('trialGroupId', v_group),
          jsonb_build_object('trialGroupId', v_group, 'machineId', v_me.id, 'machineIds', v_ids, 'serials', v_sers, 'cleared', v_n));
  RETURN v_n;
END $$;
REVOKE ALL ON FUNCTION public.leave_trial_group(bigint) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.leave_trial_group(bigint) TO authenticated;

COMMIT;
