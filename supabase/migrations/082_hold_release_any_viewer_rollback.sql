-- ════════════════════════════════════════════════════════════════════════════
-- 082 ROLLBACK — DOCUMENTATION ONLY. NEVER RUN THIS FILE.
-- ════════════════════════════════════════════════════════════════════════════
-- Shows what undoing 082 would mean: the release RPC goes away and the hold
-- trigger goes back to its exact 055 body (release again needs Finish &
-- Transfer or Update Stage). Undoing it would take the "every user may
-- release" right (owner rule 49) away from the database again, so it needs the
-- owner's yes and a human review first, like any policy change.
-- ════════════════════════════════════════════════════════════════════════════
BEGIN;

DROP FUNCTION IF EXISTS public.machine_release_hold(bigint, text, text);

CREATE OR REPLACE FUNCTION public.machine_hold_guard() RETURNS trigger
LANGUAGE plpgsql SET search_path = public, pg_temp AS $$
BEGIN
  IF NEW.hold_active IS DISTINCT FROM OLD.hold_active
     OR NEW.hold_reason IS DISTINCT FROM OLD.hold_reason
     OR NEW.hold_by IS DISTINCT FROM OLD.hold_by
     OR NEW.hold_at IS DISTINCT FROM OLD.hold_at THEN
    IF NOT (public.is_service_caller()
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

COMMIT;
