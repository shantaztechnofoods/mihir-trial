-- Rollback for 078: remove fit_pending_part() and its fit table.
-- Stock movements, outward rows and audit rows written by earlier fits stay
-- (they are the real history); only the pending_item_fits link rows go.
-- Before running: make sure the deployed app no longer calls fit_pending_part.
BEGIN;

DROP FUNCTION IF EXISTS public.fit_pending_part(bigint, numeric, bigint, text, text);
DROP TRIGGER IF EXISTS pending_item_fits_guard ON public.pending_item_fits;
DROP FUNCTION IF EXISTS public.pending_item_fits_guard();
DROP TABLE IF EXISTS public.pending_item_fits;

COMMIT;
