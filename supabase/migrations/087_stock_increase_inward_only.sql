-- ════════════════════════════════════════════════════════════════════════════
-- 087 — stock goes UP only through Inward / PO (and Super Admin / adjust)
-- ════════════════════════════════════════════════════════════════════════════
-- Owner, 2026-12-11 10:36 IST: "फ्लोर पर छोटा यूजर चालाकी से ब्राउज़र की आइटम का
-- स्टॉक बढ़ा सकता है, वैसा नहीं होना चाहिए। हाँ, ये इसको आप ठीक करो। स्टॉक से
-- इनवर्टर प्ले से करे वो करो, और सुपर एडमिन कर सकता है।"
--
-- The hole (audit 2026-12-10 #1): stock_movement_allowed() (074) checks the
-- permission per movement type but not the SIGN. A department user holds
-- pending.fulfill, so record_stock_movement('X','production_issue', +1000)
-- from the browser console ADDED 1000 to the stock.
--
-- Fix: a BEFORE INSERT trigger on stock_movements (every stock change writes
-- exactly one ledger row inside record_stock_movement, in the same
-- transaction, so a refusal rolls back the items.stock update too). For a
-- POSITIVE qty from an app user it allows only:
--   * purchase_in        — inward.submit / pipeline.receive / inventory.adjust
--                          (Inward page, PO receive; unchanged from 074)
--   * manual_adjustment  — inventory.adjust (Item Master adjust / Correction;
--                          unchanged from 074)
--   * any type           — Super Admin, or a holder of inventory.adjust
--                          (Super Admin / Admin / Store Manager adjust path)
--   * return_in from rack_remove_machine() (Remove From Rack; it checks
--     outward.delete itself) and purchase_in from receive_pending_part()
--     (a department receives an owed part; bounded by the job qty) — the
--     existing return / receipt flows, matched by the calling function.
--   * an UNDO of the caller's own issue: a positive production_issue /
--     return_in is allowed only while the caller's own net non-purchase
--     movement on that item in the last 30 minutes stays <= 0 — i.e. it can
--     put back only what the same user took out moments ago (BOM rollback,
--     "Fulfill undone (not saved)", Pending Jobs "Issue now" undo). It can
--     never raise the stock above where it was before that user's issues.
-- RPCs that set app.stock_rpc_caller (receive_po, fulfil_pending_on_inward,
-- fit_pending_part) and the service role / SQL editor pass as before.
-- Negative quantities are not touched by this guard.
-- Additive: one helper function, one trigger function, one trigger. No table,
-- column, policy or row changes; record_stock_movement is unchanged.
-- Rollback (documentation only, never run): 087_stock_increase_inward_only_rollback.sql
-- Tests: tests/db/087_089_db_security_tests.sql
-- ════════════════════════════════════════════════════════════════════════════
BEGIN;

CREATE OR REPLACE FUNCTION public.stock_increase_allowed(p_item_code text, p_movement_type text, p_qty numeric)
RETURNS boolean
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_net numeric;
BEGIN
  IF COALESCE(p_qty, 0) <= 0 THEN
    RETURN true;                                   -- decreases are not this guard's business
  END IF;
  IF v_uid IS NULL OR NOT public.is_active_user() THEN
    RETURN false;
  END IF;
  IF public.is_super_admin() OR public.has_permission('inventory', 'adjust') THEN
    RETURN true;                                   -- Super Admin / Admin / Store Manager adjust path
  END IF;
  IF p_movement_type = 'purchase_in' THEN
    RETURN public.has_permission('inward', 'submit') OR public.has_permission('pipeline', 'receive');
  END IF;
  IF p_movement_type NOT IN ('production_issue', 'return_in') THEN
    RETURN false;                                  -- manual_adjustment, production_output, sales_out, return_out
  END IF;
  -- Undo of the caller's own recent issue only.
  SELECT COALESCE(sum(qty), 0) INTO v_net
    FROM public.stock_movements
   WHERE created_by = v_uid
     AND item_code = p_item_code
     AND created_at > now() - interval '30 minutes'
     AND movement_type <> 'manual_adjustment'
     AND NOT (movement_type = 'purchase_in' AND qty > 0);
  RETURN v_net + p_qty <= 0;
END $$;

REVOKE ALL ON FUNCTION public.stock_increase_allowed(text, text, numeric) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.stock_movements_increase_guard()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $$
DECLARE
  v_ctx text;
BEGIN
  IF COALESCE(NEW.qty, 0) <= 0 OR public.is_service_caller() THEN
    RETURN NEW;
  END IF;
  IF COALESCE(current_setting('app.stock_rpc_caller', true), '') = 'on' THEN
    RETURN NEW;                                    -- receive_po / fulfil_pending_on_inward / fit_pending_part
  END IF;
  GET DIAGNOSTICS v_ctx = PG_CONTEXT;
  IF NEW.movement_type = 'purchase_in' AND v_ctx ~ 'function (public\.)?receive_pending_part\(' THEN
    RETURN NEW;                                    -- department receives an owed part (checks its own permission)
  END IF;
  IF NEW.movement_type = 'return_in' AND NEW.reference_type = 'rack_remove'
     AND v_ctx ~ 'function (public\.)?rack_remove_machine\(' THEN
    RETURN NEW;                                    -- Remove From Rack (checks outward.delete itself)
  END IF;
  IF NOT public.stock_increase_allowed(NEW.item_code, NEW.movement_type, NEW.qty) THEN
    RAISE EXCEPTION 'Stock can only be added through Inward / PO receipt (or by Super Admin) — % +% refused',
      NEW.movement_type, NEW.qty USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END $$;

REVOKE ALL ON FUNCTION public.stock_movements_increase_guard() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS stock_movements_increase_guard ON public.stock_movements;
CREATE TRIGGER stock_movements_increase_guard
  BEFORE INSERT ON public.stock_movements
  FOR EACH ROW EXECUTE FUNCTION public.stock_movements_increase_guard();

COMMIT;
