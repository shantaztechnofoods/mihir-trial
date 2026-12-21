-- ════════════════════════════════════════════════════════════════════════════
-- 115 — Paired BOMs ("Always joins with BOM") + join Active Builds machines in any department
-- ════════════════════════════════════════════════════════════════════════════
-- Owner, chat 2026-12-18 19:08 IST: "बाद में जाके एक ही मशीन बनते, TM और TR, वो अलग से ट्रायल में मर्ज
-- होके जाना चाहिए". 2026-12-21 11:38 IST: "एडिट BOM में अगर मैंने ज्वाइन किया है तो ऑप्शन नहीं होना
-- चाहिए। अगर नहीं ज्वाइन किए हुए ना तो वो मैं एक्टिव बिल्ड वाला कोई भी मशीन ज्वाइन कर सकता हूँ".
--
-- 1. bom_definitions.join_pair_group text NULL (NEW column). Two paired BOMs (TM15 + TR15) carry the
--    SAME value, so the pairing is mirrored on both sides by construction and survives a BOM rename.
--    Written ONLY by bom_set_join_pair (guard trigger bom_join_pair_guard; the normal BOM save never
--    sends the column; the service role may).
-- 2. bom_set_join_pair(p_key, p_partner)  p_key and p_partner get one new pair id; NULL / '' partner
--    = unpair. The old pairs of both BOMs are dissolved first (a BOM is in at most one pair).
--    Who: an ACTIVE user with outward.editBOM (bom_trial_caller(), migration 105). Audit:
--    bom_join_pair_updated.
-- 3. auto_join_paired_machine(p_machine_id)  joins a machine of a paired BOM with the partner BOM's
--    machine that has the SAME serial (trim, case-insensitive; lowest id), both not Ready / completed
--    and neither joined yet. Rack machines (BOM Issued) count: the join happens at issue. Returns the
--    group id, or NULL when there is nothing to join (idempotent: an already joined machine returns its
--    group, no new audit row). Who: any ACTIVE signed-in user — the BOM pairing an admin set decides
--    everything, the caller chooses nothing. Audit: machine_pair_auto_joined.
-- 4. join_machine_group(p_machine_id, p_partner_id)  "Join machine" for Active Builds machines of
--    UNPAIRED BOMs in ANY department (not only Trial): both started (stage <> 'BOM Issued'), not
--    Ready / completed, not already sent on from Trial to Ready; group of at most 3; two groups are
--    never merged. Who: trial_group_caller() (migration 104: Admin, Super Admin, or Finish & Transfer
--    in Trial). Audit: machine_pair_joined (details.anyDepartment = true).
-- 5. leave_machine_group(p_machine_id)  "Unjoin" of a group that is not all in Trial: allowed while no
--    machine of the group is sent on to Ready / Ready / completed; never for a paired-BOM machine
--    (remove the BOM pairing first). A group left with one machine is dissolved. Same caller as 4.
--    Audit: machine_pair_unjoined.
-- 6. trial_group_members(p_machine_id)  READ for scoped users: the members of the machine's join group (id, model,
--    serial, stage, department, hand-over, hold) when the caller may see that machine (machine_in_scope). Department
--    RLS hides a partner that is in another department; the screen needs it for "Joined with … — now in Mechanical",
--    the wait message and the group send.
-- 7. GUARD joined_group_ready_guard (BEFORE INSERT on handover_events Trial → Ready, and BEFORE UPDATE on machine_log to
--    stage Ready / status completed): refused (55000) while ANY other member of the machine's join group is neither
--    accepted in Trial nor already sent on to Ready / Ready. So no screen — whatever it can see — can send one member
--    to Ready alone while its partner is still in Mechanical / Electrical. The group send (finishTrialWithGroup) then
--    sends every member with the one certificate. The service role is not checked (repairs).
-- 8. A join group with ONE machine left (its partner was deleted / removed from the rack) counts as NOT joined:
--    auto-join and Join machine join it again (a re-issued partner joins its survivor).
-- join_trial_group / leave_trial_group (104 / 109) are NOT changed: the screen still uses them when every
-- machine is accepted in Trial. A joined group still gets ONE Trial Certificate and goes to Ready together:
-- the app refuses Trial → Ready of a group until every machine is accepted in Trial (joinedGroupWaitMessage).
-- All functions: SECURITY DEFINER, search_path pinned, rows locked in id / key order, audit row in the
-- same transaction, trial_group_id written through the 104 guard flag erp.trial_group_rpc. Additive only:
-- one nullable column, three triggers (one guard on bom_definitions, the Trial → Ready guard on handover_events and
-- machine_log), five RPCs; no existing row, policy, stage, hand-over, stock or
-- certificate is changed by applying this file.
-- Rollback (documentation only, never run): 115_mt_bom_join_pair_rollback.sql
-- Tests: tests/db/115_mt_bom_join_pair_tests.sql, tests/mtBomJoin115.test.mjs, tests/e2e/mt-bom-join.mjs
-- Apply: Trial first, later Live, by the owner's flow (MIGRATION NOT APPLIED BY THE PR).
-- ════════════════════════════════════════════════════════════════════════════
BEGIN;

ALTER TABLE public.bom_definitions ADD COLUMN IF NOT EXISTS join_pair_group text;
CREATE INDEX IF NOT EXISTS bom_definitions_join_pair_group_idx ON public.bom_definitions (join_pair_group) WHERE join_pair_group IS NOT NULL;
COMMENT ON COLUMN public.bom_definitions.join_pair_group IS
  'Always joins with BOM: the two paired BOMs share this id (migration 115, owner 2026-12-18 19:08). Written only by bom_set_join_pair.';

CREATE OR REPLACE FUNCTION public.bom_join_pair_guard() RETURNS trigger
LANGUAGE plpgsql SET search_path = public, pg_temp AS $$
BEGIN
  IF (TG_OP = 'INSERT' AND NEW.join_pair_group IS NOT NULL)
     OR (TG_OP = 'UPDATE' AND NEW.join_pair_group IS DISTINCT FROM OLD.join_pair_group) THEN
    IF NOT public.is_service_caller()
       AND coalesce(current_setting('erp.bom_join_pair_rpc', true), '') <> 'on' THEN
      RAISE EXCEPTION 'Use BOM edit → Always joins with BOM to pair BOMs' USING ERRCODE = '42501';
    END IF;
  END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.bom_join_pair_guard() FROM PUBLIC;
DROP TRIGGER IF EXISTS bom_join_pair_guard ON public.bom_definitions;
CREATE TRIGGER bom_join_pair_guard BEFORE INSERT OR UPDATE ON public.bom_definitions
  FOR EACH ROW EXECUTE FUNCTION public.bom_join_pair_guard();

-- ── 2. bom_set_join_pair ─────────────────────────────────────────────────────
CREATE OR REPLACE FUNCTION public.bom_set_join_pair(p_key text, p_partner text)
RETURNS text
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
  v_user    public.users;
  v_partner text := nullif(btrim(coalesce(p_partner, '')), '');
  v_me      public.bom_definitions;
  v_old     text[];
  v_before  text;
  v_new     text;
BEGIN
  v_user := public.bom_trial_caller();
  IF v_partner = p_key THEN RAISE EXCEPTION 'A BOM cannot join with itself' USING ERRCODE = '22023'; END IF;
  SELECT * INTO v_me FROM public.bom_definitions WHERE key = p_key;
  IF v_me.key IS NULL THEN RAISE EXCEPTION 'BOM not found' USING ERRCODE = 'P0002'; END IF;
  IF v_partner IS NOT NULL AND NOT EXISTS (SELECT 1 FROM public.bom_definitions WHERE key = v_partner AND retired_at IS NULL) THEN
    RAISE EXCEPTION 'The paired BOM was not found or is archived' USING ERRCODE = 'P0002';
  END IF;
  SELECT array_agg(DISTINCT join_pair_group) INTO v_old FROM public.bom_definitions
   WHERE (key = p_key OR key = v_partner) AND join_pair_group IS NOT NULL;
  v_old := coalesce(v_old, '{}');
  PERFORM 1 FROM public.bom_definitions
   WHERE key = p_key OR key = v_partner OR join_pair_group = ANY (v_old) ORDER BY key FOR UPDATE;
  SELECT key INTO v_before FROM public.bom_definitions
   WHERE key <> p_key AND join_pair_group IS NOT NULL
     AND join_pair_group = (SELECT join_pair_group FROM public.bom_definitions WHERE key = p_key)
   ORDER BY key LIMIT 1;

  PERFORM set_config('erp.bom_join_pair_rpc', 'on', true);
  UPDATE public.bom_definitions SET join_pair_group = NULL WHERE join_pair_group = ANY (v_old);
  IF v_partner IS NOT NULL THEN
    v_new := gen_random_uuid()::text;
    UPDATE public.bom_definitions SET join_pair_group = v_new WHERE key IN (p_key, v_partner);
  END IF;
  PERFORM set_config('erp.bom_join_pair_rpc', '', true);

  INSERT INTO public.audit_log (user_id, user_name, user_role, type, module, action, ref, old_value, new_value, details)
  VALUES (v_user.id, coalesce(v_user.full_name, v_user.username, 'User'), v_user.role_key,
          'bom_join_pair_updated', 'BOM',
          CASE WHEN v_new IS NULL THEN 'BOM join pairing removed: ' || p_key || coalesce(' (was with ' || v_before || ')', '')
               ELSE 'BOMs always join: ' || p_key || ' + ' || v_partner END,
          p_key, jsonb_build_object('partner', v_before),
          jsonb_build_object('partner', v_partner, 'pairGroup', v_new),
          jsonb_build_object('key', p_key, 'partner', v_partner, 'previousPartner', v_before, 'oldGroups', to_jsonb(v_old)));
  RETURN v_new;
END $$;
REVOKE ALL ON FUNCTION public.bom_set_join_pair(text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.bom_set_join_pair(text, text) TO authenticated;

-- Internal: the partner BOM key of a BOM (same join_pair_group, not archived), or NULL.
CREATE OR REPLACE FUNCTION public.bom_join_partner_key(p_key text) RETURNS text
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT b.key FROM public.bom_definitions a
    JOIN public.bom_definitions b ON b.join_pair_group = a.join_pair_group AND b.key <> a.key AND b.retired_at IS NULL
   WHERE a.key = p_key AND a.join_pair_group IS NOT NULL
   ORDER BY b.key LIMIT 1
$$;
REVOKE ALL ON FUNCTION public.bom_join_partner_key(text) FROM PUBLIC, anon, authenticated;

-- Internal: the machine's join group id, or NULL when it is alone in it (a group of one is not joined).
CREATE OR REPLACE FUNCTION public.machine_join_eff_group(p_group uuid) RETURNS uuid
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT CASE WHEN p_group IS NOT NULL AND (SELECT count(*) FROM public.machine_log WHERE trial_group_id = p_group) > 1 THEN p_group END
$$;
REVOKE ALL ON FUNCTION public.machine_join_eff_group(uuid) FROM PUBLIC, anon, authenticated;

-- Internal: a machine that is done for joining (Ready, completed).
CREATE OR REPLACE FUNCTION public.machine_join_done(v_m public.machine_log) RETURNS boolean
LANGUAGE sql IMMUTABLE SET search_path = public, pg_temp AS $$
  SELECT coalesce(v_m.status = 'completed', false) OR coalesce(v_m.stage = 'Ready', false)
      OR coalesce(coalesce(v_m.current_department, v_m.stage) = 'Ready', false)
$$;
REVOKE ALL ON FUNCTION public.machine_join_done(public.machine_log) FROM PUBLIC, anon, authenticated;

-- Internal: sent on from Trial to Ready (the Trial → Ready hand-over is waiting), or done.
CREATE OR REPLACE FUNCTION public.machine_join_sent_on(v_m public.machine_log) RETURNS boolean
LANGUAGE sql IMMUTABLE SET search_path = public, pg_temp AS $$
  SELECT public.machine_join_done(v_m)
      OR (v_m.pending_handover_id IS NOT NULL AND coalesce(coalesce(v_m.current_department, v_m.stage) = 'Trial', false))
$$;
REVOKE ALL ON FUNCTION public.machine_join_sent_on(public.machine_log) FROM PUBLIC, anon, authenticated;

-- ── 3. auto_join_paired_machine ──────────────────────────────────────────────
CREATE OR REPLACE FUNCTION public.auto_join_paired_machine(p_machine_id bigint)
RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
  v_user  public.users;
  v_m     public.machine_log;
  v_p     public.machine_log;
  v_pkey  text;
  v_pid   bigint;
  v_group uuid;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Not signed in' USING ERRCODE = '42501'; END IF;
  SELECT * INTO v_user FROM public.users WHERE id = auth.uid() AND status = 'active';
  IF v_user.id IS NULL THEN RAISE EXCEPTION 'Your account is not active' USING ERRCODE = '42501'; END IF;

  SELECT * INTO v_m FROM public.machine_log WHERE id = p_machine_id;
  IF v_m.id IS NULL THEN RAISE EXCEPTION 'Machine not found' USING ERRCODE = 'P0002'; END IF;
  IF public.machine_join_eff_group(v_m.trial_group_id) IS NOT NULL THEN RETURN v_m.trial_group_id; END IF;
  v_pkey := public.bom_join_partner_key(v_m.bom_key);
  IF v_pkey IS NULL OR nullif(btrim(coalesce(v_m.serial_no, '')), '') IS NULL OR public.machine_join_sent_on(v_m) THEN RETURN NULL; END IF;
  SELECT id INTO v_pid FROM public.machine_log x
   WHERE x.bom_key = v_pkey AND x.id <> v_m.id AND public.machine_join_eff_group(x.trial_group_id) IS NULL
     AND upper(btrim(coalesce(x.serial_no, ''))) = upper(btrim(v_m.serial_no))
     AND NOT public.machine_join_sent_on(x)   -- a machine already sent on to Ready is never joined (it would be stuck)
   ORDER BY x.id LIMIT 1;
  IF v_pid IS NULL THEN RETURN NULL; END IF;

  PERFORM 1 FROM public.machine_log WHERE id IN (v_m.id, v_pid) ORDER BY id FOR UPDATE;
  SELECT * INTO v_m FROM public.machine_log WHERE id = p_machine_id;
  SELECT * INTO v_p FROM public.machine_log WHERE id = v_pid;
  IF public.machine_join_eff_group(v_m.trial_group_id) IS NOT NULL THEN RETURN v_m.trial_group_id; END IF;   -- joined by someone else meanwhile
  IF public.machine_join_eff_group(v_p.trial_group_id) IS NOT NULL OR public.machine_join_sent_on(v_m) OR public.machine_join_sent_on(v_p) THEN RETURN NULL; END IF;

  v_group := gen_random_uuid();
  PERFORM set_config('erp.trial_group_rpc', 'on', true);
  UPDATE public.machine_log SET trial_group_id = v_group WHERE id IN (v_m.id, v_p.id);   -- a lone old group id is replaced
  PERFORM set_config('erp.trial_group_rpc', '', true);

  INSERT INTO public.audit_log (user_id, user_name, user_role, type, module, action, ref, serial_no, new_value, details)
  VALUES (v_user.id, coalesce(v_user.full_name, v_user.username, 'User'), v_user.role_key,
          'machine_pair_auto_joined', 'Machine',
          'Paired machines joined automatically: ' || v_m.bom_key || ' + ' || v_p.bom_key || ' (' || v_m.serial_no || ')',
          v_m.bom_key, v_m.serial_no, jsonb_build_object('trialGroupId', v_group),
          jsonb_build_object('trialGroupId', v_group, 'machineId', v_m.id, 'partnerId', v_p.id,
                             'machineIds', jsonb_build_array(least(v_m.id, v_p.id), greatest(v_m.id, v_p.id)),
                             'serials', jsonb_build_array(coalesce(v_m.serial_no, ''), coalesce(v_p.serial_no, '')),
                             'bomKeys', jsonb_build_array(v_m.bom_key, v_p.bom_key)));
  RETURN v_group;
END $$;
REVOKE ALL ON FUNCTION public.auto_join_paired_machine(bigint) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.auto_join_paired_machine(bigint) TO authenticated;

-- Internal: refuse a machine that may not be joined by hand (any department).
CREATE OR REPLACE FUNCTION public.machine_join_check(v_m public.machine_log) RETURNS void
LANGUAGE plpgsql SET search_path = public, pg_temp AS $$
DECLARE
  v_lbl text := v_m.bom_key || ' ' || coalesce(nullif(v_m.serial_no, ''), '#' || v_m.id);
BEGIN
  IF public.bom_join_partner_key(v_m.bom_key) IS NOT NULL THEN
    RAISE EXCEPTION '% joins its paired BOM automatically — it cannot be joined by hand', v_lbl USING ERRCODE = '55000';
  END IF;
  IF v_m.stage = 'BOM Issued' THEN
    RAISE EXCEPTION '% is still on the rack — release it to production first', v_lbl USING ERRCODE = '55000';
  END IF;
  IF public.machine_join_sent_on(v_m) THEN
    RAISE EXCEPTION '% is not in Active Builds any more', v_lbl USING ERRCODE = '55000';
  END IF;
END $$;
REVOKE ALL ON FUNCTION public.machine_join_check(public.machine_log) FROM PUBLIC, anon, authenticated;

-- ── 4. join_machine_group ────────────────────────────────────────────────────
CREATE OR REPLACE FUNCTION public.join_machine_group(p_machine_id bigint, p_partner_id bigint)
RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
  v_user  public.users;
  v_a     public.machine_log;
  v_b     public.machine_log;
  v_m     public.machine_log;
  v_group uuid;
  v_new   boolean := false;
  v_size  integer;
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
  PERFORM 1 FROM public.machine_log
   WHERE id IN (v_a.id, v_b.id)
      OR (trial_group_id IS NOT NULL AND trial_group_id IN (v_a.trial_group_id, v_b.trial_group_id))
   ORDER BY id FOR UPDATE;
  SELECT * INTO v_a FROM public.machine_log WHERE id = p_machine_id;
  SELECT * INTO v_b FROM public.machine_log WHERE id = p_partner_id;
  PERFORM public.machine_join_check(v_a);
  PERFORM public.machine_join_check(v_b);
  v_a.trial_group_id := public.machine_join_eff_group(v_a.trial_group_id);   -- a group of one is not joined
  v_b.trial_group_id := public.machine_join_eff_group(v_b.trial_group_id);
  IF v_a.trial_group_id IS NOT NULL AND v_b.trial_group_id IS NOT NULL THEN
    IF v_a.trial_group_id = v_b.trial_group_id THEN
      RAISE EXCEPTION 'These machines are already joined' USING ERRCODE = '55000';
    END IF;
    RAISE EXCEPTION 'Both machines are already joined with other machines — unjoin one first' USING ERRCODE = '55000';
  END IF;
  v_group := coalesce(v_a.trial_group_id, v_b.trial_group_id);
  IF v_group IS NULL THEN
    v_group := gen_random_uuid(); v_new := true;
  ELSE
    SELECT count(*) INTO v_size FROM public.machine_log WHERE trial_group_id = v_group;
    IF v_size + 1 > 3 THEN RAISE EXCEPTION 'At most 3 machines can be joined' USING ERRCODE = '55000'; END IF;
    FOR v_m IN SELECT * FROM public.machine_log WHERE trial_group_id = v_group ORDER BY id LOOP
      IF public.machine_join_sent_on(v_m) THEN
        RAISE EXCEPTION 'The joined machines were already sent on to Ready' USING ERRCODE = '55000';
      END IF;
    END LOOP;
  END IF;

  PERFORM set_config('erp.trial_group_rpc', 'on', true);
  UPDATE public.machine_log SET trial_group_id = v_group WHERE id IN (v_a.id, v_b.id) AND trial_group_id IS DISTINCT FROM v_group;
  PERFORM set_config('erp.trial_group_rpc', '', true);

  FOR v_m IN SELECT * FROM public.machine_log WHERE trial_group_id = v_group ORDER BY id LOOP
    v_ids  := v_ids  || to_jsonb(v_m.id);
    v_sers := v_sers || to_jsonb(coalesce(v_m.serial_no, ''));
    v_lbl  := v_lbl || CASE WHEN v_lbl = '' THEN '' ELSE ' + ' END || v_m.bom_key || ' ' || coalesce(nullif(v_m.serial_no, ''), '#' || v_m.id);
  END LOOP;
  INSERT INTO public.audit_log (user_id, user_name, user_role, type, module, action, ref, serial_no, new_value, details)
  VALUES (v_user.id, coalesce(v_user.full_name, v_user.username, 'User'), v_user.role_key,
          'machine_pair_joined', 'Machine', 'Machines joined: ' || v_lbl,
          v_a.bom_key, v_a.serial_no,
          jsonb_build_object('trialGroupId', v_group),
          jsonb_build_object('trialGroupId', v_group, 'newGroup', v_new, 'machineId', v_a.id, 'partnerId', v_b.id,
                             'machineIds', v_ids, 'serials', v_sers, 'anyDepartment', true));
  RETURN v_group;
END $$;
REVOKE ALL ON FUNCTION public.join_machine_group(bigint, bigint) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.join_machine_group(bigint, bigint) TO authenticated;

-- ── 5. leave_machine_group ───────────────────────────────────────────────────
CREATE OR REPLACE FUNCTION public.leave_machine_group(p_machine_id bigint)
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
    IF public.machine_join_sent_on(v_m) THEN
      RAISE EXCEPTION 'Already sent on to Ready — the join can no longer be removed' USING ERRCODE = '55000';
    END IF;
    IF v_m.id = p_machine_id THEN v_me := v_m; END IF;
    v_ids  := v_ids  || to_jsonb(v_m.id);
    v_sers := v_sers || to_jsonb(coalesce(v_m.serial_no, ''));
    v_lbl  := v_lbl || CASE WHEN v_lbl = '' THEN '' ELSE ' + ' END || v_m.bom_key || ' ' || coalesce(nullif(v_m.serial_no, ''), '#' || v_m.id);
  END LOOP;
  IF v_me.id IS NULL THEN RAISE EXCEPTION 'This machine is not joined' USING ERRCODE = '55000'; END IF;
  IF public.bom_join_partner_key(v_me.bom_key) IS NOT NULL THEN
    RAISE EXCEPTION 'This machine joins its paired BOM automatically — remove Always joins with BOM in BOM edit first' USING ERRCODE = '55000';
  END IF;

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
          format('Machine unjoined: %s %s (group was %s)', v_me.bom_key, coalesce(nullif(v_me.serial_no, ''), '#' || v_me.id), v_lbl),
          v_me.bom_key, v_me.serial_no, jsonb_build_object('trialGroupId', v_group),
          jsonb_build_object('trialGroupId', v_group, 'machineId', v_me.id, 'machineIds', v_ids, 'serials', v_sers, 'cleared', v_n, 'anyDepartment', true));
  RETURN v_n;
END $$;
REVOKE ALL ON FUNCTION public.leave_machine_group(bigint) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.leave_machine_group(bigint) TO authenticated;

-- ── 6. trial_group_members (read for scoped users) ───────────────────────────
CREATE OR REPLACE FUNCTION public.trial_group_members(p_machine_id bigint)
RETURNS TABLE (id bigint, bom_key text, bom_label text, serial_no text, stage text, status text,
               current_department text, pending_handover_id bigint, hold_active boolean, trial_group_id uuid)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
  v_group uuid;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Not signed in' USING ERRCODE = '42501'; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.users u WHERE u.id = auth.uid() AND u.status = 'active') THEN
    RAISE EXCEPTION 'Your account is not active' USING ERRCODE = '42501';
  END IF;
  IF NOT public.machine_in_scope(p_machine_id) THEN
    RAISE EXCEPTION 'This machine is not in your departments' USING ERRCODE = '42501';
  END IF;
  SELECT m.trial_group_id INTO v_group FROM public.machine_log m WHERE m.id = p_machine_id;
  RETURN QUERY
    SELECT m.id, m.bom_key, m.bom_label, m.serial_no, m.stage, m.status, m.current_department,
           m.pending_handover_id, coalesce(m.hold_active, false), m.trial_group_id
      FROM public.machine_log m
     WHERE m.id = p_machine_id OR (v_group IS NOT NULL AND m.trial_group_id = v_group)
     ORDER BY m.id;
END $$;
REVOKE ALL ON FUNCTION public.trial_group_members(bigint) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.trial_group_members(bigint) TO authenticated;

-- ── 7. Trial → Ready guard for joined groups ─────────────────────────────────
-- Internal: the first OTHER member of p_machine_id's group that is neither accepted in Trial nor sent on to Ready
-- / Ready, as "<model> <serial> is still in <dept>", or NULL when the group may go.
CREATE OR REPLACE FUNCTION public.joined_group_ready_block(p_machine_id bigint) RETURNS text
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
  v_group uuid;
  v_m     public.machine_log;
  v_dept  text;
BEGIN
  SELECT trial_group_id INTO v_group FROM public.machine_log WHERE id = p_machine_id;
  IF v_group IS NULL THEN RETURN NULL; END IF;
  FOR v_m IN SELECT * FROM public.machine_log WHERE trial_group_id = v_group AND id <> p_machine_id ORDER BY id LOOP
    v_dept := coalesce(v_m.current_department, v_m.stage);
    CONTINUE WHEN public.machine_join_sent_on(v_m);                                     -- sent on to Ready / Ready
    CONTINUE WHEN v_dept = 'Trial' AND v_m.pending_handover_id IS NULL;                 -- accepted in Trial
    RETURN v_m.bom_key || ' ' || coalesce(nullif(v_m.serial_no, ''), '#' || v_m.id) || ' is still in '
           || coalesce(v_dept, 'another department')
           || CASE WHEN v_m.pending_handover_id IS NOT NULL THEN ' (hand-over not accepted yet)' ELSE '' END;
  END LOOP;
  RETURN NULL;
END $$;
REVOKE ALL ON FUNCTION public.joined_group_ready_block(bigint) FROM PUBLIC, anon, authenticated;

-- SECURITY DEFINER: it must see every member of the group, also the ones department RLS hides from the caller.
CREATE OR REPLACE FUNCTION public.joined_group_ready_guard() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
  v_block text;
  v_mid   bigint;
BEGIN
  IF public.is_service_caller() THEN RETURN NEW; END IF;
  IF TG_TABLE_NAME = 'handover_events' THEN
    IF NOT (NEW.from_department = 'Trial' AND NEW.to_department = 'Ready') THEN RETURN NEW; END IF;
    v_mid := NEW.machine_id;
  ELSE
    IF NOT ((NEW.stage = 'Ready' AND OLD.stage IS DISTINCT FROM 'Ready')
         OR (NEW.status = 'completed' AND OLD.status IS DISTINCT FROM 'completed')) THEN RETURN NEW; END IF;
    IF NEW.trial_group_id IS NULL THEN RETURN NEW; END IF;
    -- Already sent on (its Trial → Ready hand-over passed this guard, or existed before 115) or already Ready:
    -- accepting it in Ready / dispatching it is never blocked.
    IF public.machine_join_sent_on(OLD) THEN RETURN NEW; END IF;
    v_mid := NEW.id;
  END IF;
  v_block := public.joined_group_ready_block(v_mid);
  IF v_block IS NOT NULL THEN
    RAISE EXCEPTION 'Joined machines go to Ready together: %. Finish it and accept it in Trial first.', v_block USING ERRCODE = '55000';
  END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.joined_group_ready_guard() FROM PUBLIC;
DROP TRIGGER IF EXISTS joined_group_ready_guard ON public.handover_events;
CREATE TRIGGER joined_group_ready_guard BEFORE INSERT ON public.handover_events
  FOR EACH ROW EXECUTE FUNCTION public.joined_group_ready_guard();
DROP TRIGGER IF EXISTS joined_group_ready_guard ON public.machine_log;
CREATE TRIGGER joined_group_ready_guard BEFORE UPDATE OF stage, status ON public.machine_log
  FOR EACH ROW EXECUTE FUNCTION public.joined_group_ready_guard();

COMMIT;
