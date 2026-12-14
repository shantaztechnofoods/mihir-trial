-- ════════════════════════════════════════════════════════════════════════════
-- 108 — when did a rack unit become empty? (Fill Rack red after 2 days)
-- ════════════════════════════════════════════════════════════════════════════
-- Owner, chat 2026-12-14 17:56 / 17:58 IST: a rack unit that shows "Fill Rack" for more than
-- 2 days (48 h) turns red with "Not filled for N days".
-- Until now nothing stored WHEN a unit was emptied: clearing machine_log.rack_slot loses the slot,
-- and the history notes carry a date only. This migration stamps it on the machine that left:
--
-- 1. machine_log.rack_left_slot text NULL         (NEW) the rack unit the machine last left
-- 2. machine_log.rack_left_at   timestamptz NULL  (NEW) when it left (server clock)
--    Written ONLY by the trigger below. A machine "is on the rack" while it has a rack_slot, is
--    not completed and its stage is BOM Issued or Assembly (same rule as utils/rackSlots.js
--    rackViewLog). An UPDATE that ends that (slot cleared or moved, stage past Assembly,
--    completed) stamps the OLD slot with now(). Any other write keeps the old values, so a client
--    can never forge them. INSERT always starts with NULL.
-- 3. Backfill: the latest 'rack_slot_released' audit row of each machine (old_value.slotId, ts).
--
-- The app reads the newest stamp per unit (display only). A unit with no stamp at all is never
-- shown red. A removed set (rack_remove_machine — undo of a wrong BOM issue) leaves no stamp:
-- the unit counts from the machine that left before it, as the fill was undone.
-- Additive: two nullable columns, one trigger, one backfill of the new columns only. No policy,
-- no existing column, no existing trigger is changed.
-- Rollback (documentation only, never run): 108_rack_left_stamp_rollback.sql
-- Tests: tests/db/108_rack_left_stamp_tests.sql, tests/partArrivedRackRed.test.mjs
-- ════════════════════════════════════════════════════════════════════════════
BEGIN;

ALTER TABLE public.machine_log ADD COLUMN IF NOT EXISTS rack_left_slot text;
ALTER TABLE public.machine_log ADD COLUMN IF NOT EXISTS rack_left_at timestamptz;

CREATE OR REPLACE FUNCTION public.machine_rack_left_stamp() RETURNS trigger
LANGUAGE plpgsql SET search_path = public, pg_temp AS $$
DECLARE
  v_was_on boolean;
  v_now_on boolean;
BEGIN
  IF TG_OP = 'INSERT' THEN
    NEW.rack_left_slot := NULL;
    NEW.rack_left_at   := NULL;
    RETURN NEW;
  END IF;
  v_was_on := OLD.rack_slot IS NOT NULL AND coalesce(OLD.status, '') <> 'completed'
              AND OLD.stage IN ('BOM Issued', 'Assembly');
  v_now_on := NEW.rack_slot IS NOT DISTINCT FROM OLD.rack_slot AND NEW.rack_slot IS NOT NULL
              AND coalesce(NEW.status, '') <> 'completed' AND NEW.stage IN ('BOM Issued', 'Assembly');
  IF v_was_on AND NOT v_now_on THEN
    NEW.rack_left_slot := OLD.rack_slot;
    NEW.rack_left_at   := now();
  ELSE
    NEW.rack_left_slot := OLD.rack_left_slot;
    NEW.rack_left_at   := OLD.rack_left_at;
  END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.machine_rack_left_stamp() FROM PUBLIC, anon, authenticated;
-- "zz": BEFORE triggers run in name order, so this one sees the final rack_slot / stage.
DROP TRIGGER IF EXISTS machine_log_zz_rack_left_stamp ON public.machine_log;
CREATE TRIGGER machine_log_zz_rack_left_stamp BEFORE INSERT OR UPDATE ON public.machine_log
  FOR EACH ROW EXECUTE FUNCTION public.machine_rack_left_stamp();

-- Backfill from the audit trail. The trigger keeps OLD values on an UPDATE that does not take a
-- machine off the rack, so it is switched off for this one statement.
ALTER TABLE public.machine_log DISABLE TRIGGER machine_log_zz_rack_left_stamp;
UPDATE public.machine_log m
   SET rack_left_slot = a.slot, rack_left_at = a.ts
  FROM (SELECT DISTINCT ON ((details->>'machineId')) (details->>'machineId') AS mid,
               old_value->>'slotId' AS slot, ts
          FROM public.audit_log
         WHERE type = 'rack_slot_released'
           AND coalesce(old_value->>'slotId', '') <> ''
           AND coalesce(details->>'machineId', '') ~ '^[0-9]+$'
         ORDER BY (details->>'machineId'), ts DESC) a
 WHERE m.id = a.mid::bigint AND m.rack_left_at IS NULL;
ALTER TABLE public.machine_log ENABLE TRIGGER machine_log_zz_rack_left_stamp;

COMMIT;
