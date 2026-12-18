-- ════════════════════════════════════════════════════════════════════════════
-- 114 — Machine dispatch + gate pass (after Ready)
-- ════════════════════════════════════════════════════════════════════════════
-- Owner, chat 2026-12-18 11:18 IST (item 11): "11 NUMBER WALA KAM KAR DO … PROFESSNOL KI TARAH OPRATE HO VESE
-- BANA NA YE 11 NUMBER WALI SYSTUMMM" — a Ready machine gets a Dispatch step (vehicle number, date, driver,
-- transporter, invoice, address, photo, notes, signature) and a gate pass GP-<year>-NNNN prints.
--
-- Additive only. Nothing existing changes: the machine keeps status 'completed' and stage 'Ready'.
--   1. machine_log.dispatch jsonb NULL (NEW column) — the ACTIVE dispatch summary (no photo). NULL = not dispatched.
--      Written only by the two functions below (guard trigger machine_log_dispatch_guard; the service role may).
--   2. public.machine_dispatches (NEW table) — every dispatch, undone ones too, with the photo (data URL, ≤ ~1 MB).
--      RLS on; SELECT like the machine rows (machine_in_scope); no INSERT / UPDATE / DELETE policy (functions only).
--   3. public.gate_pass_counters (NEW table) — last gate pass number per year. RLS on, no policy, no grant:
--      only dispatch_machine() touches it, with INSERT … ON CONFLICT DO UPDATE … RETURNING (row lock: two
--      dispatches at the same moment can never get the same number; a number is never reused, even after undo).
--   4. dispatch_machine(p_machine_id, p_details, p_photo) — needs has_permission('machines','dispatch'); locks the
--      machine row; only a Ready ('completed') machine not already dispatched; vehicle number required.
--   5. undo_machine_dispatch(p_machine_id, p_reason) — active Admin / Super Admin only; reason of 3+ letters.
--      Both write an audit_log row in the same transaction (machine_dispatched / machine_dispatch_undone).
--   6. roles 'Admin' and 'Production Head': machines.dispatch = true (only when the key is not set yet).
--      Super Admin is always allowed by has_permission(). No other role or permission changes.
-- Rollback (documentation only, never run): 114_mt_dispatch_rollback.sql
-- Tests: tests/mtDispatch.test.mjs, tests/db/114_mt_dispatch_tests.sql, tests/e2e/mt-dispatch.mjs
-- Apply: Trial first, later Live, by the owner's flow (MIGRATION NOT APPLIED BY THE PR).
-- ════════════════════════════════════════════════════════════════════════════
BEGIN;

ALTER TABLE public.machine_log ADD COLUMN IF NOT EXISTS dispatch jsonb;
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'machine_log_dispatch_object') THEN
    ALTER TABLE public.machine_log ADD CONSTRAINT machine_log_dispatch_object
      CHECK (dispatch IS NULL OR jsonb_typeof(dispatch) = 'object');
  END IF;
END $$;
COMMENT ON COLUMN public.machine_log.dispatch IS
  'Active dispatch + gate pass of a Ready machine (no photo), written by dispatch_machine / undo_machine_dispatch (migration 114, owner 2026-12-18 11:18)';

CREATE TABLE IF NOT EXISTS public.gate_pass_counters (
  year     integer PRIMARY KEY CHECK (year BETWEEN 2000 AND 2999),
  last_no  integer NOT NULL DEFAULT 0 CHECK (last_no >= 0)
);
ALTER TABLE public.gate_pass_counters ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.gate_pass_counters FROM PUBLIC, anon, authenticated;

CREATE TABLE IF NOT EXISTS public.machine_dispatches (
  id                 bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  machine_id         bigint NOT NULL,              -- no FK: a Super Admin machine delete (060) must never be blocked
  gate_pass_no       text   NOT NULL UNIQUE,
  gate_pass_year     integer NOT NULL,
  gate_pass_seq      integer NOT NULL,
  details            jsonb  NOT NULL DEFAULT '{}'::jsonb CHECK (jsonb_typeof(details) = 'object'),
  photo              text   CHECK (photo IS NULL OR (photo LIKE 'data:image/%' AND length(photo) <= 1400000)),
  dispatched_by      uuid,
  dispatched_by_name text,
  dispatched_at      timestamptz NOT NULL DEFAULT now(),
  undone_at          timestamptz,
  undone_by          uuid,
  undo_reason        text,
  UNIQUE (gate_pass_year, gate_pass_seq)
);
CREATE INDEX IF NOT EXISTS machine_dispatches_machine_idx ON public.machine_dispatches (machine_id);
ALTER TABLE public.machine_dispatches ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.machine_dispatches FROM PUBLIC, anon;
GRANT SELECT ON public.machine_dispatches TO authenticated;
DROP POLICY IF EXISTS machine_dispatches_select ON public.machine_dispatches;
CREATE POLICY machine_dispatches_select ON public.machine_dispatches
  FOR SELECT TO authenticated
  USING ((SELECT public.machine_in_scope(machine_id)));

-- machine_log.dispatch changes only inside the two functions below (or by the service role).
CREATE OR REPLACE FUNCTION public.machine_log_dispatch_guard()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $$
BEGIN
  IF (TG_OP = 'INSERT' AND NEW.dispatch IS NOT NULL)
     OR (TG_OP = 'UPDATE' AND NEW.dispatch IS DISTINCT FROM OLD.dispatch) THEN
    IF coalesce(current_setting('app.mt_dispatch_fn', true), '') <> 'on' AND NOT public.is_service_caller() THEN
      RAISE EXCEPTION 'Dispatch is saved only through Dispatch / Undo dispatch' USING ERRCODE = '42501';
    END IF;
  END IF;
  RETURN NEW;
END
$$;
REVOKE ALL ON FUNCTION public.machine_log_dispatch_guard() FROM PUBLIC;
DROP TRIGGER IF EXISTS machine_log_dispatch_guard ON public.machine_log;
CREATE TRIGGER machine_log_dispatch_guard BEFORE INSERT OR UPDATE ON public.machine_log
  FOR EACH ROW EXECUTE FUNCTION public.machine_log_dispatch_guard();

CREATE OR REPLACE FUNCTION public.dispatch_machine(p_machine_id bigint, p_details jsonb, p_photo text DEFAULT NULL)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $fn$
DECLARE
  v_uid     uuid := auth.uid();
  v_name    text;
  v_role    text;
  v_m       public.machine_log%ROWTYPE;
  v_d       jsonb := CASE WHEN jsonb_typeof(p_details) = 'object' THEN p_details ELSE '{}'::jsonb END;
  v_vehicle text;
  v_year    integer := extract(year FROM (now() AT TIME ZONE 'Asia/Kolkata'))::integer;
  v_seq     integer;
  v_no      text;
  v_id      bigint;
  v_rec     jsonb;
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'Sign in again' USING ERRCODE = '42501'; END IF;
  IF NOT public.has_permission('machines', 'dispatch') THEN
    RAISE EXCEPTION 'You do not have the Dispatch permission' USING ERRCODE = '42501';
  END IF;
  SELECT coalesce(nullif(btrim(full_name), ''), username), role_key INTO v_name, v_role FROM public.users WHERE id = v_uid;

  SELECT * INTO v_m FROM public.machine_log WHERE id = p_machine_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Machine not found' USING ERRCODE = 'P0002'; END IF;
  IF v_m.status IS DISTINCT FROM 'completed' THEN RAISE EXCEPTION 'Only a Ready machine can be dispatched' USING ERRCODE = 'P0001'; END IF;
  IF v_m.dispatch IS NOT NULL THEN
    RAISE EXCEPTION 'Already dispatched (%)', v_m.dispatch->>'gatePassNo' USING ERRCODE = 'P0001';
  END IF;

  v_vehicle := upper(regexp_replace(btrim(coalesce(v_d->>'vehicleNo', '')), '\s+', ' ', 'g'));
  IF length(regexp_replace(v_vehicle, '[^A-Z0-9]', '', 'g')) < 5 THEN
    RAISE EXCEPTION 'Vehicle number is required' USING ERRCODE = '22023';
  END IF;
  IF coalesce(v_d->>'signatureSvg', '') = '' THEN RAISE EXCEPTION 'Signature is required' USING ERRCODE = '22023'; END IF;
  IF p_photo IS NOT NULL AND (p_photo NOT LIKE 'data:image/%' OR length(p_photo) > 1400000) THEN
    RAISE EXCEPTION 'Photo is too large' USING ERRCODE = '22023';
  END IF;

  INSERT INTO public.gate_pass_counters AS g (year, last_no) VALUES (v_year, 1)
  ON CONFLICT (year) DO UPDATE SET last_no = g.last_no + 1
  RETURNING last_no INTO v_seq;
  v_no := 'GP-' || v_year || '-' || lpad(v_seq::text, 4, '0');

  v_d := v_d - 'photo' || jsonb_build_object('vehicleNo', v_vehicle);
  INSERT INTO public.machine_dispatches (machine_id, gate_pass_no, gate_pass_year, gate_pass_seq, details, photo, dispatched_by, dispatched_by_name)
  VALUES (p_machine_id, v_no, v_year, v_seq, v_d, p_photo, v_uid, v_name)
  RETURNING id INTO v_id;

  v_rec := v_d || jsonb_build_object('id', v_id, 'gatePassNo', v_no, 'dispatchedAt', now(), 'dispatchedBy', v_uid,
                                     'dispatchedByName', v_name, 'hasPhoto', p_photo IS NOT NULL);
  PERFORM set_config('app.mt_dispatch_fn', 'on', true);
  UPDATE public.machine_log SET dispatch = v_rec WHERE id = p_machine_id;
  PERFORM set_config('app.mt_dispatch_fn', '', true);

  INSERT INTO public.audit_log (user_name, user_role, type, module, action, ref, serial_no, user_id, new_value, details)
  VALUES (coalesce(v_name, 'User'), v_role, 'machine_dispatched', 'Machine',
          'Machine dispatched: ' || v_m.bom_key || coalesce(' [' || nullif(v_m.serial_no, '') || ']', '') || ' · ' || v_no || ' · vehicle ' || v_vehicle,
          v_m.bom_key, v_m.serial_no, v_uid,
          jsonb_build_object('gatePassNo', v_no, 'vehicleNo', v_vehicle),
          jsonb_build_object('machineId', p_machine_id, 'dispatchId', v_id, 'gatePassNo', v_no, 'source', 'dispatch_machine'));
  RETURN v_rec;
END
$fn$;
REVOKE ALL ON FUNCTION public.dispatch_machine(bigint, jsonb, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.dispatch_machine(bigint, jsonb, text) TO authenticated;

CREATE OR REPLACE FUNCTION public.undo_machine_dispatch(p_machine_id bigint, p_reason text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $fn$
DECLARE
  v_uid uuid := auth.uid();
  v_m   public.machine_log%ROWTYPE;
  v_why text := btrim(coalesce(p_reason, ''));
  v_name text;
  v_role text;
BEGIN
  IF v_uid IS NULL OR NOT EXISTS (SELECT 1 FROM public.users u WHERE u.id = v_uid AND u.status = 'active' AND u.role_key IN ('super_admin', 'Admin')) THEN
    RAISE EXCEPTION 'Only an admin can undo a dispatch' USING ERRCODE = '42501';
  END IF;
  SELECT coalesce(nullif(btrim(full_name), ''), username), role_key INTO v_name, v_role FROM public.users WHERE id = v_uid;
  IF length(v_why) < 3 THEN RAISE EXCEPTION 'Write the reason for undoing the dispatch' USING ERRCODE = '22023'; END IF;
  SELECT * INTO v_m FROM public.machine_log WHERE id = p_machine_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Machine not found' USING ERRCODE = 'P0002'; END IF;
  IF v_m.dispatch IS NULL THEN RAISE EXCEPTION 'This machine is not dispatched' USING ERRCODE = 'P0001'; END IF;

  UPDATE public.machine_dispatches SET undone_at = now(), undone_by = v_uid, undo_reason = v_why
   WHERE id = nullif(v_m.dispatch->>'id', '')::bigint AND undone_at IS NULL;
  PERFORM set_config('app.mt_dispatch_fn', 'on', true);
  UPDATE public.machine_log SET dispatch = NULL WHERE id = p_machine_id;
  PERFORM set_config('app.mt_dispatch_fn', '', true);

  INSERT INTO public.audit_log (user_name, user_role, type, module, action, ref, serial_no, user_id, old_value, details)
  VALUES (coalesce(v_name, 'User'), v_role, 'machine_dispatch_undone', 'Machine',
          'Dispatch undone: ' || v_m.bom_key || coalesce(' [' || nullif(v_m.serial_no, '') || ']', '') || ' · ' || coalesce(v_m.dispatch->>'gatePassNo', '') || ': ' || v_why,
          v_m.bom_key, v_m.serial_no, v_uid,
          jsonb_build_object('gatePassNo', v_m.dispatch->>'gatePassNo', 'vehicleNo', v_m.dispatch->>'vehicleNo'),
          jsonb_build_object('machineId', p_machine_id, 'dispatchId', v_m.dispatch->>'id', 'reason', v_why, 'source', 'undo_machine_dispatch'));
  RETURN v_m.dispatch;
END
$fn$;
REVOKE ALL ON FUNCTION public.undo_machine_dispatch(bigint, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.undo_machine_dispatch(bigint, text) TO authenticated;

UPDATE public.roles
   SET actions = jsonb_set(actions, '{machines,dispatch}', 'true'::jsonb, true)
 WHERE key IN ('Admin', 'Production Head')
   AND jsonb_typeof(actions -> 'machines') = 'object'
   AND (actions -> 'machines' -> 'dispatch') IS NULL;

COMMIT;
