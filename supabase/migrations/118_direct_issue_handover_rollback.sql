-- Rollback for 118_direct_issue_handover.sql — DOCUMENTATION ONLY, never run on Trial or Live without the
-- owner's yes. Afterwards a Direct Production issue no longer opens the BOM Issued → Assembly hand-over: the
-- app warns and the machine is workable in Assembly at once (the old behaviour). Hand-overs already written stay.
BEGIN;
DROP FUNCTION IF EXISTS public.mt_direct_issue_handover(bigint, integer);
COMMIT;
