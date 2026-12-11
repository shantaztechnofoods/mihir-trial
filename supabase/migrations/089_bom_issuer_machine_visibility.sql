-- ════════════════════════════════════════════════════════════════════════════
-- 089 — Store Manager BOM issue works in Supabase mode
-- ════════════════════════════════════════════════════════════════════════════
-- Owner, 2026-12-11 10:36 IST: "आप अपने हिसाब से बेस्ट कर दो".
--
-- The bug (audit 2026-12-10 #2): a Store Manager (outward.bom, no departments)
-- issues a BOM. machinesStore.createMachine() does INSERT … RETURNING on
-- machine_log; the SELECT policy machine_select (dept_unscoped() OR my scope)
-- hides the new row from him, so Postgres refuses the insert (42501) and the
-- drawer shows "Machine not saved". The serial-duplicate check runs on the
-- machines he can see — none — so it is blind.
--
-- Fix (additive, smallest safe):
--   1. machine_log_stamp_creator: BEFORE INSERT, created_by := auth.uid() for
--      app users (the column existed but was never filled; never spoofable).
--   2. machine_select_bom_issuer: a second PERMISSIVE select policy. A holder
--      of outward.bom sees (a) the machines he created himself, and (b) when he
--      has no departments (store keeper), the sets in 'BOM Issued' (the rack he
--      fills). Department-scoped users (Production) gain only their own new
--      machines; machine_select is unchanged.
--   3. machine_log_serial_guard: BEFORE INSERT, refuses a second machine with
--      the same BOM key and serial (trimmed, any case) — the same rule as the
--      screen's activeSerialClash, now enforced by the database for every
--      role, so it is no longer blind for a user who cannot see every machine.
--      An advisory lock per (BOM, serial) closes the two-clicks race. Empty
--      serials are not checked. The service role / SQL editor is not checked.
-- No table, column, existing policy or row changes.
-- Rollback (documentation only, never run): 089_bom_issuer_machine_visibility_rollback.sql
-- Tests: tests/db/087_089_db_security_tests.sql
-- ════════════════════════════════════════════════════════════════════════════
BEGIN;

CREATE OR REPLACE FUNCTION public.machine_log_stamp_creator()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $$
BEGIN
  IF auth.uid() IS NOT NULL AND NOT public.is_service_caller() THEN
    NEW.created_by := auth.uid();
  END IF;
  RETURN NEW;
END $$;

REVOKE ALL ON FUNCTION public.machine_log_stamp_creator() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS machine_log_stamp_creator ON public.machine_log;
CREATE TRIGGER machine_log_stamp_creator
  BEFORE INSERT ON public.machine_log
  FOR EACH ROW EXECUTE FUNCTION public.machine_log_stamp_creator();

CREATE OR REPLACE FUNCTION public.machine_log_serial_guard()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_sn    text := lower(btrim(COALESCE(NEW.serial_no, '')));
  v_ready boolean;
BEGIN
  IF v_sn = '' OR public.is_service_caller() THEN
    RETURN NEW;
  END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended('machine_serial:' || COALESCE(NEW.bom_key, '') || '::' || v_sn, 0));
  SELECT bool_or(status = 'completed' OR stage = 'Ready') INTO v_ready
    FROM public.machine_log
   WHERE bom_key IS NOT DISTINCT FROM NEW.bom_key
     AND lower(btrim(COALESCE(serial_no, ''))) = v_sn
     AND id IS DISTINCT FROM NEW.id;
  IF v_ready IS NOT NULL THEN
    IF v_ready THEN
      RAISE EXCEPTION 'Serial "%" is a READY % machine — a finished machine cannot go back to the rack. Use a new serial.',
        btrim(NEW.serial_no), NEW.bom_key USING ERRCODE = '23505';
    END IF;
    RAISE EXCEPTION 'Serial "%" is already active for % (rack or in production).',
      btrim(NEW.serial_no), NEW.bom_key USING ERRCODE = '23505';
  END IF;
  RETURN NEW;
END $$;

REVOKE ALL ON FUNCTION public.machine_log_serial_guard() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS machine_log_serial_guard ON public.machine_log;
CREATE TRIGGER machine_log_serial_guard
  BEFORE INSERT ON public.machine_log
  FOR EACH ROW EXECUTE FUNCTION public.machine_log_serial_guard();

DROP POLICY IF EXISTS machine_select_bom_issuer ON public.machine_log;
CREATE POLICY machine_select_bom_issuer ON public.machine_log
  FOR SELECT
  TO authenticated
  USING (
    (SELECT public.has_permission('outward', 'bom'))
    AND (created_by = (SELECT auth.uid())
         OR (stage = 'BOM Issued' AND cardinality((SELECT public.my_departments())) = 0))
  );

COMMIT;
