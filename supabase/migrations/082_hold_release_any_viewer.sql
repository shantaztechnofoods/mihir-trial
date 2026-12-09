-- ════════════════════════════════════════════════════════════════════════════
-- 082 — Release from ON HOLD: any active user who can see the machine,
--       with a written reason (owner rule 49, 2026-12-09)
-- ════════════════════════════════════════════════════════════════════════════
-- Owner, 2026-12-09 09:48 IST: a held machine can only be released, the person
-- who releases it writes the reason, and every user has that right. At 10:42
-- IST he said "HA" to making the database allow it too.
--
-- Before this migration three places refused a release by a user without
-- Finish & Transfer / Update Stage in the machine's department:
--   * trigger machine_hold_guard (055) — any hold_* change needs those rights;
--   * RPC machine_append_history (063) — permission + department check;
--   * RLS machine_update (058)         — permission + department check.
--
-- Narrow path instead of widening any of them:
--   1. NEW SECURITY DEFINER function machine_release_hold(machine, reason, date):
--        - caller is a signed-in, active ERP user;
--        - caller can SEE the machine under the read rule (machine_in_scope,
--          the same rule as the machine_select policy, 058 / 069);
--        - reason has at least 3 characters after trimming spaces, tabs and
--          newlines (max 500);
--        - machine is ON HOLD, not finished (status 'completed') and not Ready;
--        - under a row lock it changes ONLY hold_active (true -> false) and
--          hold_reason (-> NULL, as every release did before), appends ONE
--          history line it builds itself, and writes the audit_log row in the
--          same transaction. No other column can change through this path.
--   2. machine_hold_guard (055) is replaced with the same body plus ONE extra
--      way through the permission check: a release (true -> false, hold_by /
--      hold_at untouched) made inside machine_release_hold. The function sets
--      a transaction-local flag around its own UPDATE and the trigger also
--      requires that the UPDATE runs as the function owner, never as the
--      API roles (anon / authenticated / authenticator), so a direct UPDATE
--      through the API can never use this way. Putting ON hold keeps every
--      existing check (permission, reason, stamps, "already on hold").
--
-- NOT changed: machine_append_history (063), machine_update / machine_select
-- policies (058 / 069), every other trigger. A user who already may release
-- through machine_append_history still can.
--
-- Additive: one new function, one CREATE OR REPLACE of a trigger function.
-- Nothing is dropped; no table, column, policy or row changes.
-- Rollback (documentation only, never run): 082_hold_release_any_viewer_rollback.sql
-- ════════════════════════════════════════════════════════════════════════════
BEGIN;

-- ── 1. hold trigger: same as 055 + the release-RPC way through ─────────────
CREATE OR REPLACE FUNCTION public.machine_hold_guard() RETURNS trigger
LANGUAGE plpgsql SET search_path = public, pg_temp AS $$
DECLARE
  v_release_rpc boolean;
BEGIN
  IF NEW.hold_active IS DISTINCT FROM OLD.hold_active
     OR NEW.hold_reason IS DISTINCT FROM OLD.hold_reason
     OR NEW.hold_by IS DISTINCT FROM OLD.hold_by
     OR NEW.hold_at IS DISTINCT FROM OLD.hold_at THEN
    -- 082: a release made by machine_release_hold() (which has already checked
    -- the caller, the read scope, the reason and that the machine is held).
    v_release_rpc := COALESCE(current_setting('erp.hold_release_rpc', true), '') = 'on'
                     AND current_user NOT IN ('anon', 'authenticated', 'authenticator')
                     AND OLD.hold_active AND NOT NEW.hold_active
                     AND NEW.hold_by IS NOT DISTINCT FROM OLD.hold_by
                     AND NEW.hold_at IS NOT DISTINCT FROM OLD.hold_at;
    IF NOT (v_release_rpc
            OR public.is_service_caller()
            OR public.has_permission('machines', 'finishTransfer')
            OR public.has_permission('machines', 'updateStage')) THEN
      RAISE EXCEPTION 'You do not have permission to put a machine on hold or release it' USING ERRCODE = '42501';
    END IF;
    IF NEW.hold_active AND NOT OLD.hold_active THEN
      IF NEW.hold_reason IS NULL OR btrim(NEW.hold_reason) = '' THEN
        RAISE EXCEPTION 'Write why the machine is being put on hold' USING ERRCODE = '22023';
      END IF;
      IF NOT public.is_service_caller() THEN
        NEW.hold_by := auth.uid();
        NEW.hold_at := now();
      END IF;
    ELSIF NEW.hold_active AND OLD.hold_active THEN
      RAISE EXCEPTION 'This machine is already on hold' USING ERRCODE = '55000';
    END IF;
  END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.machine_hold_guard() FROM PUBLIC;
-- (trigger machine_hold_guard from 055 keeps pointing at this function)

-- ── 2. the release RPC ──────────────────────────────────────────────────────
CREATE OR REPLACE FUNCTION public.machine_release_hold(
  p_machine_id bigint,
  p_reason     text,
  p_date       text DEFAULT NULL   -- the app's display date for the history line (e.g. "9 Dec 2026")
) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $fn$
DECLARE
  v_uid    uuid := auth.uid();
  v_user   public.users%ROWTYPE;
  v_m      public.machine_log%ROWTYPE;
  v_new    public.machine_log%ROWTYPE;
  -- Trim every kind of whitespace (spaces, tabs, newlines), so "\t\t\t" is not a reason.
  v_why    text := regexp_replace(COALESCE(p_reason, ''), '^\s+|\s+$', '', 'g');
  v_name   text;
  v_now    timestamptz := now();
  v_date   text;
  v_entry  jsonb;
BEGIN
  IF v_uid IS NULL OR NOT public.is_active_user() THEN
    RAISE EXCEPTION 'Not allowed to release this machine' USING ERRCODE = '42501';
  END IF;
  -- Reason: required, at least 3 characters after trimming.
  IF char_length(v_why) < 3 THEN
    RAISE EXCEPTION 'Write why the hold is being released (at least 3 letters)' USING ERRCODE = '22023';
  END IF;
  IF char_length(v_why) > 500 THEN
    RAISE EXCEPTION 'The release reason is too long (500 letters at most)' USING ERRCODE = '22023';
  END IF;

  SELECT * INTO v_m FROM public.machine_log WHERE id = p_machine_id FOR UPDATE;
  -- Read scope: the same rule as the machine_select policy. A machine the
  -- caller cannot see is reported exactly like a missing one.
  IF NOT FOUND OR NOT public.machine_in_scope(p_machine_id) THEN
    RAISE EXCEPTION 'Machine not found' USING ERRCODE = 'P0002';
  END IF;
  -- Held check.
  IF NOT v_m.hold_active THEN
    RAISE EXCEPTION 'This machine is not on hold' USING ERRCODE = '55000';
  END IF;
  IF v_m.status = 'completed' OR v_m.stage = 'Ready' THEN
    RAISE EXCEPTION 'A finished or Ready machine cannot be released here' USING ERRCODE = '55000';
  END IF;

  SELECT * INTO v_user FROM public.users WHERE id = v_uid;
  v_name := COALESCE(NULLIF(btrim(v_user.full_name), ''), NULLIF(btrim(v_user.username), ''), 'User');
  v_date := COALESCE(NULLIF(left(btrim(COALESCE(p_date, '')), 40), ''),
                     to_char(v_now AT TIME ZONE 'Asia/Kolkata', 'FMDD Mon YYYY'));
  -- The history line is built here, from checked values only.
  v_entry := jsonb_build_object(
    'stage', v_m.stage,
    'date',  v_date,
    'note',  'Released from ON HOLD by ' || v_name || ': ' || v_why,
    'at',    to_char(v_now AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
    'kind',  'hold_released',
    'by',    v_uid::text)
    || CASE WHEN v_m.hold_at IS NOT NULL
            THEN jsonb_build_object('holdFrom', to_char(v_m.hold_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'))
            ELSE '{}'::jsonb END;

  -- Only the hold columns and one appended history line change.
  PERFORM set_config('erp.hold_release_rpc', 'on', true);
  UPDATE public.machine_log
     SET hold_active = false,
         hold_reason = NULL,
         history     = COALESCE(history, '[]'::jsonb) || jsonb_build_array(v_entry)
   WHERE id = p_machine_id
  RETURNING * INTO v_new;
  PERFORM set_config('erp.hold_release_rpc', 'off', true);

  INSERT INTO public.audit_log (user_id, user_name, user_role, type, module, action, ref, serial_no, details)
  VALUES (v_uid, v_name, v_user.role_key, 'machine_hold_released', 'Machine',
          'Released from ON HOLD: ' || COALESCE(v_m.bom_key, '')
            || COALESCE(' [' || NULLIF(v_m.serial_no, '') || ']', '') || ' — ' || v_why,
          v_m.bom_key, v_m.serial_no,
          jsonb_build_object('machine_id', p_machine_id, 'machineId', p_machine_id,
                             'department', COALESCE(v_m.current_department, v_m.stage),
                             'reason', v_why, 'previousReason', COALESCE(v_m.hold_reason, ''),
                             'via', 'machine_release_hold'));

  RETURN jsonb_build_object('ok', true, 'audited', true, 'machine', to_jsonb(v_new));
END;
$fn$;

REVOKE ALL ON FUNCTION public.machine_release_hold(bigint, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.machine_release_hold(bigint, text, text) TO authenticated;

COMMENT ON FUNCTION public.machine_release_hold(bigint, text, text) IS
  '082: release a held machine — any active user who can see it, reason >= 3 characters; changes only hold_active/hold_reason + one history line + audit row.';

COMMIT;
