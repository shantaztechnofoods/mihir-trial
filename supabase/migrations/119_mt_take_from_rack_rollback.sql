-- Rollback for 119_mt_take_from_rack.sql — DOCUMENTATION ONLY, never run on Trial or Live without the
-- owner's yes. Afterwards the Mechanical staff see "Waiting for your head to take it" again (the app hides
-- the Take from rack button when the function is missing); Send off rack by the Production Head / Admin is
-- unchanged. Hand-overs already released stay released.
BEGIN;
DROP FUNCTION IF EXISTS public.mt_take_from_rack(bigint);
COMMIT;
