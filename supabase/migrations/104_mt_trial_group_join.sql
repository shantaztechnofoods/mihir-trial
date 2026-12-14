-- ════════════════════════════════════════════════════════════════════════════
-- 104 — Trial: join machines (M + R, later a 3rd) so ONE Trial Certificate covers them
-- ════════════════════════════════════════════════════════════════════════════
-- Owner, chat 2026-12-14 13:48 + 13:54 IST: machines come as M + R pairs (M10 makes
-- khakhra, R10 roasts). They are built separately, but at TRIAL they are trialled
-- together as one line: "ट्रायल वाला डिपार्टमेंट दोनों को अलग अलग एक्सेप्ट कर लेगा ...
-- अटैच ... ट्रायल रिपोर्ट भर देगा तो हो जाएगा". 13:57: a GROUP, not a strict pair, so a
-- 3rd machine (dough-ball cutting) can join later (the screen allows up to 3).
--
-- 1. machine_log.trial_group_id uuid NULL (NEW column, safe default NULL). Every machine of
--    a joined Trial group carries the same id. Written ONLY by the two functions below
--    (guard trigger machine_trial_group_guard refuses every direct write by an app user).
-- 2. join_trial_group(p_machine_id, p_partner_id)  joins two machines that are BOTH in the
--    Trial department, accepted (no hand-over waiting), not Ready. When one of them is
--    already in a group the other joins THAT group; two different groups are refused.
-- 3. leave_trial_group(p_machine_id)  takes one machine out ("Unjoin") while every machine
--    of the group is still in Trial with no hand-over waiting. A group left with one
--    machine is dissolved (that machine is single again).
-- Who: an ACTIVE Super Admin or Admin, or an active user with machines.finishTransfer who
-- works in Trial (in_dept('Trial')). Everyone else, a disabled account and anon: 42501.
-- Both: SECURITY DEFINER, search_path pinned, rows locked in id order, one audit_log row
-- (machine_pair_joined / machine_pair_unjoined) in the same transaction. No stage,
-- hand-over, stock or certificate is changed; no existing row is changed by applying this file.
-- Rollback (documentation only, never run): 104_mt_trial_group_join_rollback.sql
-- Tests: tests/db/104_mt_trial_group_join_tests.sql, tests/mtTrialGroup104.test.mjs
-- ════════════════════════════════════════════════════════════════════════════
BEGIN;

ALTER TABLE public.machine_log ADD COLUMN IF NOT EXISTS trial_group_id uuid;
CREATE INDEX IF NOT EXISTS machine_log_trial_group_id_idx ON public.machine_log (trial_group_id) WHERE trial_group_id IS NOT NULL;

-- Direct writes of trial_group_id are refused for app users; only the two functions below
-- (which set the transaction-local flag erp.trial_group_rpc) and the service role write it.
CREATE OR REPLACE FUNCTION public.machine_trial_group_guard() RETURNS trigger
LANGUAGE plpgsql SET search_path = public, pg_temp AS $$
BEGIN
  IF (TG_OP = 'INSERT' AND NEW.trial_group_id IS NOT NULL)
     OR (TG_OP = 'UPDATE' AND NEW.trial_group_id IS DISTINCT FROM OLD.trial_group_id) THEN
    IF NOT public.is_service_caller()
       AND coalesce(current_setting('erp.trial_group_rpc', true), '') <> 'on' THEN
      RAISE EXCEPTION 'Use Join machine / Unjoin to link Trial machines' USING ERRCODE = '42501';
    END IF;
  END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.machine_trial_group_guard() FROM PUBLIC;
DROP TRIGGER IF EXISTS machine_trial_group_guard ON public.machine_log;
CREATE TRIGGER machine_trial_group_guard BEFORE INSERT OR UPDATE ON public.machine_log
  FOR EACH ROW EXECUTE FUNCTION public.machine_trial_group_guard();

-- Internal: may the caller join / unjoin Trial machines? Returns the caller's users row or raises 42501.
CREATE OR REPLACE FUNCTION public.trial_group_caller() RETURNS public.users
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
  v_user public.users;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Not signed in' USING ERRCODE = '42501'; END IF;
  SELECT * INTO v_user FROM public.users WHERE id = auth.uid() AND status = 'active';
  IF v_user.id IS NULL THEN RAISE EXCEPTION 'Your account is not active' USING ERRCODE = '42501'; END IF;
  IF v_user.role_key IN ('super_admin', 'Admin') THEN RETURN v_user; END IF;
  IF public.has_permission('machines', 'finishTransfer') AND public.in_dept('Trial') THEN RETURN v_user; END IF;
  RAISE EXCEPTION 'Only Trial (Finish & Transfer), Admin or Super Admin can join machines' USING ERRCODE = '42501';
END $$;
REVOKE ALL ON FUNCTION public.trial_group_caller() FROM PUBLIC, anon, authenticated;

-- Internal: refuse a machine that is not accepted in Trial (or is Ready / has a hand-over waiting).
CREATE OR REPLACE FUNCTION public.trial_group_check_machine(v_m public.machine_log, p_msg_sent text) RETURNS void
LANGUAGE plpgsql SET search_path = public, pg_temp AS $$
DECLARE
  v_lbl text := v_m.bom_key || ' ' || coalesce(nullif(v_m.serial_no, ''), '#' || v_m.id);
BEGIN
  IF v_m.status = 'completed' OR v_m.stage = 'Ready' OR coalesce(v_m.current_department, v_m.stage) <> 'Trial' THEN
    RAISE EXCEPTION '%', coalesce(p_msg_sent, v_lbl || ' is not in the Trial department') USING ERRCODE = '55000';
  END IF;
  IF v_m.pending_handover_id IS NOT NULL THEN
    RAISE EXCEPTION '%', coalesce(p_msg_sent, v_lbl || ' has a hand-over waiting — accept it in Trial first') USING ERRCODE = '55000';
  END IF;
END $$;
REVOKE ALL ON FUNCTION public.trial_group_check_machine(public.machine_log, text) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.join_trial_group(p_machine_id bigint, p_partner_id bigint)
RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
  v_user  public.users;
  v_a     public.machine_log;
  v_b     public.machine_log;
  v_m     public.machine_log;
  v_group uuid;
  v_new   boolean := false;
  v_ids   jsonb := '[]'::jsonb;
  v_sers  jsonb := '[]'::jsonb;
  v_lbl   text  := '';
BEGIN
  v_user := public.trial_group_caller();
  IF p_machine_id IS NULL OR p_partner_id IS NULL OR p_machine_id = p_partner_id THEN
    RAISE EXCEPTION 'Pick another machine to join' USING ERRCODE = '22023';
  END IF;
  SELECT * INTO v_a FROM public.machine_log WHERE id = p_machine_id;
  SELECT * INTO v_b FROM public.machine_log WHERE id = p_partner_id;
  IF v_a.id IS NULL OR v_b.id IS NULL THEN RAISE EXCEPTION 'Machine not found' USING ERRCODE = 'P0002'; END IF;
  -- Lock the two machines and every machine of their groups, in id order (no deadlock).
  PERFORM 1 FROM public.machine_log
   WHERE id IN (v_a.id, v_b.id)
      OR (trial_group_id IS NOT NULL AND trial_group_id IN (v_a.trial_group_id, v_b.trial_group_id))
   ORDER BY id FOR UPDATE;
  SELECT * INTO v_a FROM public.machine_log WHERE id = p_machine_id;
  SELECT * INTO v_b FROM public.machine_log WHERE id = p_partner_id;
  PERFORM public.trial_group_check_machine(v_a, NULL);
  PERFORM public.trial_group_check_machine(v_b, NULL);
  IF v_a.trial_group_id IS NOT NULL AND v_b.trial_group_id IS NOT NULL THEN
    IF v_a.trial_group_id = v_b.trial_group_id THEN
      RAISE EXCEPTION 'These machines are already joined' USING ERRCODE = '55000';
    END IF;
    RAISE EXCEPTION 'Both machines are already joined with other machines — unjoin one first' USING ERRCODE = '55000';
  END IF;
  v_group := coalesce(v_a.trial_group_id, v_b.trial_group_id);
  IF v_group IS NULL THEN v_group := gen_random_uuid(); v_new := true; END IF;
  -- Every machine already in the group must still be in Trial with no hand-over waiting.
  FOR v_m IN SELECT * FROM public.machine_log WHERE trial_group_id = v_group ORDER BY id LOOP
    PERFORM public.trial_group_check_machine(v_m, 'The joined machines were already sent on from Trial');
  END LOOP;

  PERFORM set_config('erp.trial_group_rpc', 'on', true);
  UPDATE public.machine_log SET trial_group_id = v_group WHERE id IN (v_a.id, v_b.id) AND trial_group_id IS NULL;
  PERFORM set_config('erp.trial_group_rpc', '', true);

  FOR v_m IN SELECT * FROM public.machine_log WHERE trial_group_id = v_group ORDER BY id LOOP
    v_ids  := v_ids  || to_jsonb(v_m.id);
    v_sers := v_sers || to_jsonb(coalesce(v_m.serial_no, ''));
    v_lbl  := v_lbl || CASE WHEN v_lbl = '' THEN '' ELSE ' + ' END || v_m.bom_key || ' ' || coalesce(nullif(v_m.serial_no, ''), '#' || v_m.id);
  END LOOP;
  INSERT INTO public.audit_log (user_id, user_name, user_role, type, module, action, ref, serial_no, new_value, details)
  VALUES (v_user.id, coalesce(v_user.full_name, v_user.username, 'User'), v_user.role_key,
          'machine_pair_joined', 'Machine', 'Trial machines joined: ' || v_lbl,
          v_a.bom_key, v_a.serial_no,
          jsonb_build_object('trialGroupId', v_group),
          jsonb_build_object('trialGroupId', v_group, 'newGroup', v_new, 'machineId', v_a.id, 'partnerId', v_b.id,
                             'machineIds', v_ids, 'serials', v_sers));
  RETURN v_group;
END $$;
REVOKE ALL ON FUNCTION public.join_trial_group(bigint, bigint) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.join_trial_group(bigint, bigint) TO authenticated;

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
