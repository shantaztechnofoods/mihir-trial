-- ════════════════════════════════════════════════════════════════════════════
-- 125 — Machine Tracker: ONE server call for Accept and for Finish & Transfer
-- ════════════════════════════════════════════════════════════════════════════
-- Owner, chat 2027-01-01 16:08 IST: "बटन तेज करने में ... कंफर्म दबाते ही हो गए ... सेव पीछे चलता रहेगा।
-- सर्वर पर 6 से 10 बार की जगह एक ही बार सेव होगा ... आपको जो जैसे सही लगे वैसे करो, बस सब बहुत अच्छे
-- से ऑर्गेनाइज होना चाहिए।"  Part 1 (#770) made the sheet close at once; this is part 2.
--
-- Today one Finish & Transfer makes 6–10 separate requests (lock read, signature save, hand-over insert,
-- machine link, checklist, each pending job, one audit row per step) and one Accept makes 6–9 (hand-over
-- update, machine read + move, checklist, jobs, rating, audit rows). The database is in Sydney, ~300 ms per
-- request from India. These two functions do the SAME writes in ONE request and ONE transaction:
--
--   public.mt_finish_transfer_v1(p jsonb) → jsonb
--     lock check (machine already has a pending hand-over → {ok:false, code:'busy'}; the machine moved on →
--     {ok:false, code:'stale', stage}), the sender's signature save, the hand-over insert, the machine link +
--     history line (through the existing public.machine_append_history, 063), the audit rows, the Before
--     Transfer checklist response and the owed pending jobs.
--   public.mt_accept_handover_v1(p jsonb) → jsonb
--     the pending → accepted update (0 rows → {ok:false, code:'not_pending'}), the machine move (through
--     public.machine_append_history with the stage compare-and-set; a machine another device already moved is
--     reported already_moved and not moved twice), the acceptance audit row, the receiver's pending jobs, the
--     Before Receive checklist response and the department rating.
--
-- PERMISSIONS — NEVER WIDER THAN TODAY. Both functions are SECURITY INVOKER on purpose: every write runs as
-- the signed-in caller, so exactly the same RLS policies (handover_events_insert_sender / _accept /
-- _accept_ready / _main_employee_admin, checklist_responses_insert, pending_handover_items_insert,
-- department_ratings_insert, employee_signatures_*_self, audit_insert), the same triggers (hold guards,
-- update guards, joined-group Ready guard, audit stamp) and the same CHECK constraints decide, as when the app
-- sends the rows one by one. The machine move goes through machine_append_history (SECURITY DEFINER, 063) with
-- its own permission + department checks, exactly as today. Nothing is re-implemented, so nothing can drift
-- when a policy changes later (e.g. migration 124). Extra guards on top: auth.uid() must be set and the user
-- active (is_active_user()), search_path is fixed, EXECUTE is revoked from PUBLIC and anon.
--
-- PARTIAL SAVES KEEP TODAY'S MEANING. The core (hand-over + machine link, or accept + machine move) is all or
-- nothing. Each follow-up row (checklist, each job, rating, each audit row) runs in its own sub-transaction:
-- a refused one (e.g. a sender without machines.accept cannot save pending jobs — RLS) is reported back
-- {ok:false, error} and the send itself still succeeds, so the app shows the same "Sent, but 1 job not saved —
-- tap to retry" / red "not saved" message as before.
--
-- Rows are passed in the same snake_case shape the stores send today; a key the table does not have is
-- ignored (the stores' "missing column" retry did the same). Helpers live in schema mt_rpc (not exposed by the
-- REST API): mt_rpc.insert_row (whitelisted tables only, INVOKER) and mt_rpc.audit (INVOKER).
--
-- The app calls these when they exist and falls back to today's request-by-request path when they do not
-- (function missing → remembered once per session), so the code is safe to ship before this migration.
-- Additive: one schema, four functions. No table, column, policy, trigger or row is changed.
-- Rollback (documentation only, never run without the owner's yes): 125_mt_one_save_rpc_rollback.sql
-- Tests: tests/db/125_mt_one_save_rpc_tests.sql, tests/mtOneSaveRpc.test.mjs
-- ════════════════════════════════════════════════════════════════════════════
BEGIN;

CREATE SCHEMA IF NOT EXISTS mt_rpc;
REVOKE ALL ON SCHEMA mt_rpc FROM PUBLIC;
GRANT USAGE ON SCHEMA mt_rpc TO authenticated;

-- Insert one row given as jsonb: only the keys present are written (defaults fill the rest), exactly like a
-- REST insert. INVOKER: the caller's RLS applies. Whitelisted tables only.
CREATE OR REPLACE FUNCTION mt_rpc.insert_row(p_table text, p_row jsonb, p_return boolean DEFAULT true)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_cols text;
  v_out  jsonb;
BEGIN
  IF p_table IS NULL OR p_table NOT IN ('handover_events', 'checklist_responses', 'pending_handover_items', 'department_ratings', 'audit_log') THEN
    RAISE EXCEPTION 'Table % cannot be written here', p_table USING ERRCODE = '42501';
  END IF;
  IF p_row IS NULL OR jsonb_typeof(p_row) <> 'object' THEN
    RAISE EXCEPTION 'Row must be an object' USING ERRCODE = '22023';
  END IF;
  SELECT string_agg(quote_ident(a.attname), ', ' ORDER BY a.attnum) INTO v_cols
    FROM pg_attribute a
   WHERE a.attrelid = ('public.' || quote_ident(p_table))::regclass
     AND a.attnum > 0 AND NOT a.attisdropped AND a.attgenerated = ''
     AND a.attname <> 'id'
     AND p_row ? a.attname::text;
  IF v_cols IS NULL THEN
    RAISE EXCEPTION 'Row has no known column' USING ERRCODE = '22023';
  END IF;
  IF p_return THEN
    EXECUTE format('INSERT INTO public.%I (%s) SELECT %s FROM jsonb_populate_record(NULL::public.%I, $1) RETURNING to_jsonb(%I.*)',
                   p_table, v_cols, v_cols, p_table, p_table)
      USING p_row INTO v_out;
  ELSE
    -- audit_log: no RETURNING, like the app's insert (no read-back policy check).
    EXECUTE format('INSERT INTO public.%I (%s) SELECT %s FROM jsonb_populate_record(NULL::public.%I, $1)',
                   p_table, v_cols, v_cols, p_table)
      USING p_row;
  END IF;
  RETURN v_out;
END;
$$;

-- One audit row, in its own sub-transaction: true = written, false = refused, NULL = none given.
-- details.handoverId / details.itemId placeholders (key present) get the new ids; '{{handoverId}}' in the
-- action text too. user_id / user_name / user_role / ts are stamped by audit_log_stamp_user (117).
CREATE OR REPLACE FUNCTION mt_rpc.audit(p_row jsonb, p_hid bigint DEFAULT NULL, p_item_id bigint DEFAULT NULL)
RETURNS boolean
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public, pg_temp
AS $$
DECLARE
  v   jsonb := p_row;
  v_d jsonb;
BEGIN
  IF v IS NULL OR jsonb_typeof(v) <> 'object' THEN RETURN NULL; END IF;
  IF jsonb_typeof(v -> 'details') = 'object' THEN
    v_d := v -> 'details';
    IF p_hid IS NOT NULL AND v_d ? 'handoverId' THEN v_d := v_d || jsonb_build_object('handoverId', p_hid); END IF;
    IF p_item_id IS NOT NULL AND v_d ? 'itemId' THEN v_d := v_d || jsonb_build_object('itemId', p_item_id); END IF;
    v := v || jsonb_build_object('details', v_d);
  END IF;
  IF p_hid IS NOT NULL AND v ? 'action' THEN
    v := v || jsonb_build_object('action', replace(v ->> 'action', '{{handoverId}}', p_hid::text));
  END IF;
  v := v || jsonb_build_object('user_id', auth.uid());
  BEGIN
    PERFORM mt_rpc.insert_row('audit_log', v, false);
    RETURN true;
  EXCEPTION WHEN OTHERS THEN
    RETURN false;
  END;
END;
$$;

-- ── Finish & Transfer ───────────────────────────────────────────────────────
-- p: { machine_id, from_department, expected_stage, handover:{row}, signature_svg?, history_entry:{…},
--      trial_certificate?, audits:[row…], checklist?:{row, audit}, jobs?:[{row, audit}] }
CREATE OR REPLACE FUNCTION public.mt_finish_transfer_v1(p jsonb)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_uid     uuid := auth.uid();
  v_mid     bigint;
  v_from    text;
  v_exp     text;
  v_m       record;
  v_h       jsonb;
  v_hrow    jsonb;
  v_hid     bigint;
  v_sig_id  bigint;
  v_sig_err text;
  v_link    jsonb;
  v_upd     jsonb;
  v_a       jsonb;
  v_audits  jsonb := '[]'::jsonb;
  v_chk     jsonb := NULL;
  v_jobs    jsonb := '[]'::jsonb;
  v_row     jsonb;
  v_job     jsonb;
BEGIN
  IF v_uid IS NULL OR NOT public.is_active_user() THEN
    RAISE EXCEPTION 'You are signed out or your login is not active' USING ERRCODE = '42501';
  END IF;
  IF p IS NULL OR jsonb_typeof(p) <> 'object' THEN
    RAISE EXCEPTION 'Nothing to save' USING ERRCODE = '22023';
  END IF;
  v_mid  := (p ->> 'machine_id')::bigint;
  v_from := p ->> 'from_department';
  v_exp  := p ->> 'expected_stage';
  v_h    := p -> 'handover';
  IF v_mid IS NULL OR v_from IS NULL OR v_h IS NULL OR jsonb_typeof(v_h) <> 'object' OR jsonb_typeof(p -> 'history_entry') <> 'object' THEN
    RAISE EXCEPTION 'Hand-over details are missing' USING ERRCODE = '22023';
  END IF;
  IF (v_h ->> 'machine_id')::bigint IS DISTINCT FROM v_mid OR (v_h ->> 'from_department') IS DISTINCT FROM v_from THEN
    RAISE EXCEPTION 'The hand-over does not match the machine' USING ERRCODE = '22023';
  END IF;

  -- The app's fresh lock read (fetchMachineLockState), under the caller's RLS. Not visible → no check here
  -- (same as a null lock read); the link below then refuses.
  SELECT id, stage, pending_handover_id INTO v_m FROM public.machine_log WHERE id = v_mid;
  IF FOUND THEN
    IF v_m.pending_handover_id IS NOT NULL THEN
      RETURN jsonb_build_object('ok', false, 'code', 'busy');
    END IF;
    IF v_m.stage IS NOT NULL AND v_m.stage <> v_from AND v_m.stage IS DISTINCT FROM v_exp THEN
      RETURN jsonb_build_object('ok', false, 'code', 'stale', 'stage', v_m.stage);
    END IF;
  END IF;

  -- The Main Employee is the caller: keep their stored signature fresh (saveMySignature). A failure never
  -- stops the send (as today); the inline SVG on the hand-over row is enough.
  IF NULLIF(btrim(COALESCE(p ->> 'signature_svg', '')), '') IS NOT NULL THEN
    BEGIN
      UPDATE public.employee_signatures SET signature_svg = p ->> 'signature_svg' WHERE user_id = v_uid RETURNING id INTO v_sig_id;
      IF v_sig_id IS NULL THEN
        INSERT INTO public.employee_signatures (user_id, signature_svg) VALUES (v_uid, p ->> 'signature_svg') RETURNING id INTO v_sig_id;
      END IF;
    EXCEPTION WHEN OTHERS THEN
      v_sig_id := NULL; v_sig_err := SQLERRM;
    END;
    IF v_sig_id IS NOT NULL THEN
      v_h := v_h || jsonb_build_object('main_employee_signature_id', v_sig_id);
    END IF;
  END IF;

  -- Core, all or nothing: the hand-over row + the machine link and history line.
  v_hrow := mt_rpc.insert_row('handover_events', v_h, true);
  v_hid  := (v_hrow ->> 'id')::bigint;
  v_upd  := jsonb_build_object('pending_handover_id', v_hid);
  IF jsonb_typeof(p -> 'trial_certificate') = 'object' THEN
    v_upd := v_upd || jsonb_build_object('trial_certificate', p -> 'trial_certificate');
  END IF;
  v_link := public.machine_append_history(v_mid, jsonb_build_array(p -> 'history_entry'), v_upd, NULL, NULL);
  IF v_link IS NULL OR (v_link ->> 'ok')::boolean IS NOT TRUE THEN
    RAISE EXCEPTION 'The machine could not be linked to this hand-over' USING ERRCODE = 'P0001';
  END IF;

  -- Audit rows of the send (handover_sent, overrun narration, acting Main Employee), one sub-transaction each.
  FOR v_a IN SELECT value FROM jsonb_array_elements(CASE WHEN jsonb_typeof(p -> 'audits') = 'array' THEN p -> 'audits' ELSE '[]'::jsonb END) LOOP
    v_audits := v_audits || jsonb_build_array(mt_rpc.audit(v_a, v_hid));
  END LOOP;

  -- Before Transfer checklist response (own sub-transaction).
  IF jsonb_typeof(p -> 'checklist') = 'object' AND jsonb_typeof(p -> 'checklist' -> 'row') = 'object' THEN
    BEGIN
      v_row := mt_rpc.insert_row('checklist_responses', (p -> 'checklist' -> 'row') || jsonb_build_object('handover_id', v_hid), true);
      v_chk := jsonb_build_object('ok', true, 'row', v_row, 'audit_ok', mt_rpc.audit(p -> 'checklist' -> 'audit', v_hid));
    EXCEPTION WHEN OTHERS THEN
      v_chk := jsonb_build_object('ok', false, 'error', SQLERRM, 'code', SQLSTATE);
    END;
  END IF;

  -- Owed pending jobs (each its own sub-transaction), answers in the same order.
  FOR v_job IN SELECT value FROM jsonb_array_elements(CASE WHEN jsonb_typeof(p -> 'jobs') = 'array' THEN p -> 'jobs' ELSE '[]'::jsonb END) LOOP
    BEGIN
      v_row := mt_rpc.insert_row('pending_handover_items', (v_job -> 'row') || jsonb_build_object('raised_in_handover_id', v_hid), true);
      v_jobs := v_jobs || jsonb_build_array(jsonb_build_object('ok', true, 'row', v_row,
                  'audit_ok', mt_rpc.audit(v_job -> 'audit', v_hid, (v_row ->> 'id')::bigint)));
    EXCEPTION WHEN OTHERS THEN
      v_jobs := v_jobs || jsonb_build_array(jsonb_build_object('ok', false, 'error', SQLERRM, 'code', SQLSTATE));
    END;
  END LOOP;

  RETURN jsonb_build_object('ok', true, 'handover', v_hrow, 'machine', v_link -> 'machine',
    'signature_id', v_sig_id, 'signature_error', v_sig_err,
    'audits', v_audits, 'checklist', v_chk, 'jobs', v_jobs);
END;
$$;

-- ── Accept ──────────────────────────────────────────────────────────────────
-- p: { handover_id, accept:{accepted_by, accepted_by_signature_id, accepted_at, accepted_by_team_snapshot,
--      accepted_signature_svg, accepted_by_name, accepted_in_department}, history_entry:{…},
--      machine_updates:{stage,status,completed_date,current_department,department_entered_at,pending_handover_id},
--      audit?:row, jobs?:[{key,row,audit}], checklist?:{row,audit}, rating?:{row,audit} }
CREATE OR REPLACE FUNCTION public.mt_accept_handover_v1(p jsonb)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_uid     uuid := auth.uid();
  v_hid     bigint;
  v_a       jsonb;
  v_hrow    jsonb;
  v_mid     bigint;
  v_to      text;
  v_m       record;
  v_move    boolean;
  v_res     jsonb;
  v_machine jsonb := NULL;
  v_already boolean := false;
  v_aud     boolean := NULL;
  v_jobs    jsonb := '[]'::jsonb;
  v_chk     jsonb := NULL;
  v_rat     jsonb := NULL;
  v_job     jsonb;
  v_row     jsonb;
BEGIN
  IF v_uid IS NULL OR NOT public.is_active_user() THEN
    RAISE EXCEPTION 'You are signed out or your login is not active' USING ERRCODE = '42501';
  END IF;
  IF p IS NULL OR jsonb_typeof(p) <> 'object' THEN
    RAISE EXCEPTION 'Nothing to save' USING ERRCODE = '22023';
  END IF;
  v_hid := (p ->> 'handover_id')::bigint;
  v_a   := p -> 'accept';
  IF v_hid IS NULL OR v_a IS NULL OR jsonb_typeof(v_a) <> 'object' OR jsonb_typeof(p -> 'history_entry') <> 'object' THEN
    RAISE EXCEPTION 'Acceptance details are missing' USING ERRCODE = '22023';
  END IF;

  -- The app's race-safe accept (acceptHandover): status must still be pending; RLS decides who may.
  UPDATE public.handover_events SET
    status                    = 'accepted',
    accepted_by               = (v_a ->> 'accepted_by')::uuid,
    accepted_by_signature_id  = (v_a ->> 'accepted_by_signature_id')::bigint,
    accepted_at               = COALESCE((v_a ->> 'accepted_at')::timestamptz, now()),
    accepted_by_team_snapshot = NULLIF(v_a -> 'accepted_by_team_snapshot', 'null'::jsonb),
    accepted_signature_svg    = v_a ->> 'accepted_signature_svg',
    accepted_by_name          = v_a ->> 'accepted_by_name',
    accepted_in_department    = v_a ->> 'accepted_in_department'
  WHERE id = v_hid AND status = 'pending'
  RETURNING to_jsonb(handover_events.*) INTO v_hrow;
  IF v_hrow IS NULL THEN
    RETURN jsonb_build_object('ok', false, 'code', 'not_pending');
  END IF;

  -- The machine half (moveAcceptedMachineOnce): move only while the machine still points at this hand-over
  -- (or was never linked and is not yet in the receiving department); compare-and-set on the stage just read.
  v_mid := (v_hrow ->> 'machine_id')::bigint;
  v_to  := v_hrow ->> 'to_department';
  SELECT id, stage, pending_handover_id INTO v_m FROM public.machine_log WHERE id = v_mid;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Machine not found' USING ERRCODE = 'P0002';
  END IF;
  v_move := CASE WHEN v_m.pending_handover_id = v_hid THEN true
                 WHEN v_m.pending_handover_id IS NOT NULL THEN false
                 WHEN v_m.stage IS NOT DISTINCT FROM v_to THEN false
                 ELSE true END;
  IF v_move THEN
    v_res := public.machine_append_history(v_mid, jsonb_build_array(p -> 'history_entry'),
               COALESCE(p -> 'machine_updates', '{}'::jsonb), v_m.stage, NULL);
    IF v_res IS NULL OR (v_res ->> 'ok')::boolean IS NOT TRUE THEN
      SELECT id, stage, pending_handover_id INTO v_m FROM public.machine_log WHERE id = v_mid;
      IF FOUND AND (v_m.pending_handover_id IS DISTINCT FROM v_hid) AND (v_m.pending_handover_id IS NOT NULL OR v_m.stage IS NOT DISTINCT FROM v_to) THEN
        v_already := true;
      ELSE
        RAISE EXCEPTION 'The machine could not be moved' USING ERRCODE = 'P0001';
      END IF;
    ELSE
      v_machine := v_res -> 'machine';
    END IF;
  ELSE
    v_already := true;
  END IF;

  -- The acceptance audit row — not when another device already moved (and logged) it.
  IF NOT v_already THEN
    v_aud := mt_rpc.audit(p -> 'audit', v_hid);
  END IF;

  -- Receiver's pending jobs (fault + After Acceptance owed), each its own sub-transaction.
  FOR v_job IN SELECT value FROM jsonb_array_elements(CASE WHEN jsonb_typeof(p -> 'jobs') = 'array' THEN p -> 'jobs' ELSE '[]'::jsonb END) LOOP
    BEGIN
      v_row := mt_rpc.insert_row('pending_handover_items', (v_job -> 'row') || jsonb_build_object('raised_in_handover_id', v_hid), true);
      v_jobs := v_jobs || jsonb_build_array(jsonb_build_object('key', v_job -> 'key', 'ok', true, 'row', v_row,
                  'audit_ok', mt_rpc.audit(v_job -> 'audit', v_hid, (v_row ->> 'id')::bigint)));
    EXCEPTION WHEN OTHERS THEN
      v_jobs := v_jobs || jsonb_build_array(jsonb_build_object('key', v_job -> 'key', 'ok', false, 'error', SQLERRM, 'code', SQLSTATE));
    END;
  END LOOP;

  -- Before Receive checklist response.
  IF jsonb_typeof(p -> 'checklist') = 'object' AND jsonb_typeof(p -> 'checklist' -> 'row') = 'object' THEN
    BEGIN
      v_row := mt_rpc.insert_row('checklist_responses', (p -> 'checklist' -> 'row') || jsonb_build_object('handover_id', v_hid), true);
      v_chk := jsonb_build_object('ok', true, 'row', v_row, 'audit_ok', mt_rpc.audit(p -> 'checklist' -> 'audit', v_hid));
    EXCEPTION WHEN OTHERS THEN
      v_chk := jsonb_build_object('ok', false, 'error', SQLERRM, 'code', SQLSTATE);
    END;
  END IF;

  -- Department rating of the sender's work.
  IF jsonb_typeof(p -> 'rating') = 'object' AND jsonb_typeof(p -> 'rating' -> 'row') = 'object' THEN
    BEGIN
      v_row := mt_rpc.insert_row('department_ratings', (p -> 'rating' -> 'row') || jsonb_build_object('handover_id', v_hid), true);
      v_rat := jsonb_build_object('ok', true, 'row', v_row, 'audit_ok', mt_rpc.audit(p -> 'rating' -> 'audit', v_hid));
    EXCEPTION WHEN OTHERS THEN
      v_rat := jsonb_build_object('ok', false, 'error', SQLERRM, 'code', SQLSTATE);
    END;
  END IF;

  RETURN jsonb_build_object('ok', true, 'handover', v_hrow, 'machine', v_machine, 'already_moved', v_already,
    'audit_ok', v_aud, 'jobs', v_jobs, 'checklist', v_chk, 'rating', v_rat);
END;
$$;

REVOKE ALL ON FUNCTION mt_rpc.insert_row(text, jsonb, boolean) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION mt_rpc.audit(jsonb, bigint, bigint) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.mt_finish_transfer_v1(jsonb) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.mt_accept_handover_v1(jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION mt_rpc.insert_row(text, jsonb, boolean) TO authenticated;
GRANT EXECUTE ON FUNCTION mt_rpc.audit(jsonb, bigint, bigint) TO authenticated;
GRANT EXECUTE ON FUNCTION public.mt_finish_transfer_v1(jsonb) TO authenticated;
GRANT EXECUTE ON FUNCTION public.mt_accept_handover_v1(jsonb) TO authenticated;

COMMENT ON FUNCTION public.mt_finish_transfer_v1(jsonb) IS
  '125: Finish & Transfer in one call/transaction (hand-over + link + audits + checklist + owed jobs). SECURITY INVOKER: caller''s RLS decides.';
COMMENT ON FUNCTION public.mt_accept_handover_v1(jsonb) IS
  '125: Accept in one call/transaction (accept + machine move + audit + jobs + checklist + rating). SECURITY INVOKER: caller''s RLS decides.';

COMMIT;
