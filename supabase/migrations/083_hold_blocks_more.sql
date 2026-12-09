-- ════════════════════════════════════════════════════════════════════════════
-- 083 — A machine ON HOLD also refuses Report Issue, the During-Work /
--       Before-Starting checklist and adding / removing files (database layer)
-- ════════════════════════════════════════════════════════════════════════════
-- Owner, 2026-12-09 12:09 IST ("4 हाँ"): a held machine also blocks Report
-- Issue, the During-Work / Before-Starting checklist and file upload / delete
-- (app layer: PR #548, utils/holdRule.js refuseIfHeld). At 12:26 IST he gave
-- the authority for the same blocks in the database ("मैंने बोल ही दिया आपको
-- सबको कि आपको क्या क्या करना है").
--
-- The app refuses first; these triggers are the backstop for a direct API
-- write. Hold state is read from the same source of truth that
-- machine_hold_guard (055 / 082) protects: public.machine_log.hold_active.
--
-- Guarded (refused while machine_log.hold_active = true for the row's machine):
--   * INSERT INTO pending_handover_items  WHEN raised_in_handover_id IS NULL
--       AND source IS NULL  — the Report Issue job (handleRaisePendingItem)
--       and the Before-Starting owed jobs. NOT the Accept / Finish & Transfer
--       jobs (they carry raised_in_handover_id) and NOT the BOM Outward jobs
--       (source 'not_issued' / 'bom_outward').
--   * INSERT INTO checklist_responses     WHEN handover_id IS NULL
--       — the During-Work / Before-Starting checklist. NOT the Accept /
--       Finish & Transfer checklist (it carries handover_id).
--   * INSERT INTO machine_attachments     — file / photo / voice upload.
--   * DELETE FROM machine_attachments     — file removal.
--
-- NOT guarded: every UPDATE (Part received / Work completed on a pending job,
-- the 082 release RPC, attachment captions), every SELECT, the RPCs
-- receive_pending_part / fit_pending_part (they write pending_item_receipts),
-- rows that already exist, machines that are not on hold, and the service
-- role / SQL editor (public.is_service_caller(), same exception as 055 / 082).
-- A cascade from deleting a machine_log row is not refused either: the parent
-- row is already gone when the child DELETE runs, so it is "not on hold".
--
-- SECURITY DEFINER (search_path pinned) so the hold lookup is not hidden by
-- the machine_select RLS policy: a user who cannot SEE a held machine must not
-- get round the block by writing a row for it. The function only reads
-- hold_active and returns trigger, so it cannot be called through the API.
--
-- Additive: one new trigger function, three new triggers. Nothing is dropped;
-- no table, column, policy, existing function or row changes.
-- Rollback (documentation only, never run): 083_hold_blocks_more_rollback.sql
-- Check: supabase/ops/083_hold_blocks_more_check.sql (read-only)
-- ════════════════════════════════════════════════════════════════════════════
BEGIN;

CREATE OR REPLACE FUNCTION public.machine_hold_block_write() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $fn$
DECLARE
  v_machine_id bigint;
  v_held       boolean;
BEGIN
  IF public.is_service_caller() THEN
    RETURN CASE WHEN TG_OP = 'DELETE' THEN OLD ELSE NEW END;
  END IF;
  IF TG_OP = 'DELETE' THEN
    v_machine_id := OLD.machine_id;
  ELSE
    v_machine_id := NEW.machine_id;
  END IF;
  SELECT m.hold_active INTO v_held FROM public.machine_log m WHERE m.id = v_machine_id;
  IF COALESCE(v_held, false) THEN
    RAISE EXCEPTION 'Machine is on hold — release it first'
      USING ERRCODE = '55000',
            HINT = 'Release the hold (with a reason) first; only Release is allowed on a held machine.';
  END IF;
  RETURN CASE WHEN TG_OP = 'DELETE' THEN OLD ELSE NEW END;
END;
$fn$;

REVOKE ALL ON FUNCTION public.machine_hold_block_write() FROM PUBLIC, anon, authenticated;

COMMENT ON FUNCTION public.machine_hold_block_write() IS
  '083: refuses Report Issue / During-Work + Before-Starting checklist / attachment upload + delete rows while machine_log.hold_active (owner 2026-12-09 12:09 + 12:26 IST).';

-- Report Issue + Before-Starting owed jobs only (no hand-over, no Outward source).
CREATE TRIGGER pending_handover_items_hold_block
  BEFORE INSERT ON public.pending_handover_items
  FOR EACH ROW
  WHEN (NEW.raised_in_handover_id IS NULL AND NEW.source IS NULL)
  EXECUTE FUNCTION public.machine_hold_block_write();

-- During-Work / Before-Starting checklist only (no hand-over).
CREATE TRIGGER checklist_responses_hold_block
  BEFORE INSERT ON public.checklist_responses
  FOR EACH ROW
  WHEN (NEW.handover_id IS NULL)
  EXECUTE FUNCTION public.machine_hold_block_write();

-- File upload and file removal.
CREATE TRIGGER machine_attachments_hold_block
  BEFORE INSERT OR DELETE ON public.machine_attachments
  FOR EACH ROW
  EXECUTE FUNCTION public.machine_hold_block_write();

COMMIT;
