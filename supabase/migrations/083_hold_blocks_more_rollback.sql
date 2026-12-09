-- Reverses 083 (documentation only — never applied by us; the owner decides).
-- Removes only what 083 added: three triggers and their function. No data changes.
BEGIN;
DROP TRIGGER IF EXISTS pending_handover_items_hold_block ON public.pending_handover_items;
DROP TRIGGER IF EXISTS checklist_responses_hold_block    ON public.checklist_responses;
DROP TRIGGER IF EXISTS machine_attachments_hold_block    ON public.machine_attachments;
DROP FUNCTION IF EXISTS public.machine_hold_block_write();
COMMIT;
