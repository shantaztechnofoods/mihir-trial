-- Reverses 087 (documentation only — never applied by us; the owner decides).
-- Removes only what 087 added: the stock-increase guard trigger and its two
-- functions. WARNING: this re-opens the hole where a department user could ADD
-- stock with a positive production_issue / return_in. No data changes: every
-- stock_movements / item_history row stays as it is.
BEGIN;
DROP TRIGGER IF EXISTS stock_movements_increase_guard ON public.stock_movements;
DROP FUNCTION IF EXISTS public.stock_movements_increase_guard();
DROP FUNCTION IF EXISTS public.stock_increase_allowed(text, text, numeric);
COMMIT;
