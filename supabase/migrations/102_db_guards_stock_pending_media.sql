-- ════════════════════════════════════════════════════════════════════════════
-- 102 — DB guards: stock movement sign, Pending Stock delete, item photos,
--       item_history inserts (roles audit 2026-12-11, findings #1 #3 #7 #9)
-- ════════════════════════════════════════════════════════════════════════════
-- Owner, 2026-12-14 11:18 (chat): "इफ आपको जो लगता है कि ऐसा होना चाहिए वैसा कर दो"
-- (PO items #2 #4 #5 #6 #8 postponed — not touched here). Also 2026-12-11 10:36:
-- "(e) stock goes up only via Inward/PO or Super Admin" (migration 087).
--
-- A. #1 stock_movement_allowed(): the SIGN must match the movement type for an
--    ordinary app user. Without inventory.adjust / Super Admin:
--      purchase_in, return_in            qty must be > 0
--      sales_out, return_out             qty must be < 0
--      production_issue                  qty < 0; a POSITIVE production_issue is
--                                        the undo path ("BOM rollback",
--                                        "Fulfill undone (not saved)") and stays
--                                        allowed here — 087's trigger
--                                        stock_movements_increase_guard bounds it
--                                        to the caller's own recent issues.
--    Before: a Purchase Manager (inward.submit) could send purchase_in -500 and
--    a Production user (outward.bom) return_in -500 to drain any item.
--    Every UI label was checked (stockMovementsStore.inferMovementType): no app
--    flow sends a negative purchase_in / return_in or a positive sales_out /
--    return_out. Server RPCs (receive_po, fulfil_pending_on_inward,
--    fit_pending_part, receive_pending_part, rack_remove_machine) already send
--    the right sign; most skip this check anyway (app.stock_rpc_caller).
--    The rest of the body is 074's, unchanged.
--
-- B. #3 pending_delete: a whole-row DELETE needs pending.clear (Super Admin
--    passes has_permission). A pending.fulfill holder may delete only a row that
--    is already at pending_qty <= 0 — the client's fulfil path now sets the row
--    to 0 (compare-and-set) and then deletes it (pendingStore.deletePending).
--    Before: any Give Material user could wipe the whole list with one DELETE.
--
-- C. #7 item-media storage: overwrite (UPDATE) and DELETE need inventory.edit,
--    or outward.editBOM for files under bom-photos/. Uploads (INSERT) and reads
--    are unchanged. The app never overwrites (upsert:false) and never deletes.
--
-- D. #9 item_history_insert: a direct client insert needs an Item Master
--    permission (inventory add / edit / delete / adjust) — the only client
--    inserts are create / archive / restore item, which need those anyway.
--    record_stock_movement and the other SECURITY DEFINER RPCs bypass RLS and
--    are unaffected.
--
-- Changes existing policy/function definitions (label owner-approved-logic).
-- No table, column or row changes. Rollback (documentation only, never run):
-- 102_db_guards_stock_pending_media_rollback.sql
-- Tests: tests/db/102_db_guards_tests.sql, tests/dbGuards102.test.mjs
-- ════════════════════════════════════════════════════════════════════════════
BEGIN;

-- ── A. sign by movement type ───────────────────────────────────────────────
CREATE OR REPLACE FUNCTION public.stock_movement_allowed(p_movement_type text, p_qty numeric)
RETURNS boolean
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
BEGIN
  -- 102: the sign must match the type unless the caller may adjust stock.
  IF NOT public.has_permission('inventory', 'adjust') THEN
    IF p_movement_type IN ('purchase_in', 'return_in') AND COALESCE(p_qty, 0) < 0 THEN
      RETURN false;
    END IF;
    IF p_movement_type IN ('sales_out', 'return_out') AND COALESCE(p_qty, 0) > 0 THEN
      RETURN false;
    END IF;
    -- production_issue > 0 = undo of the caller's own issue; bounded by the
    -- 087 trigger stock_movements_increase_guard.
  END IF;
  -- 074 body, unchanged.
  IF p_movement_type = 'purchase_in' AND COALESCE(p_qty, 0) < 0 THEN
    p_movement_type := 'production_issue';
  END IF;
  RETURN CASE p_movement_type
    WHEN 'purchase_in' THEN
         public.has_permission('inward', 'submit')
      OR public.has_permission('pipeline', 'receive')
      OR public.has_permission('inventory', 'adjust')
    WHEN 'production_issue' THEN
         public.has_permission('outward', 'bom')
      OR public.has_permission('outward', 'manual')
      OR public.has_permission('outward', 'delete')
      OR public.has_permission('pending', 'fulfill')
      OR public.has_permission('inventory', 'adjust')
      OR public.has_permission('inward', 'submit')
    WHEN 'return_in' THEN
         public.has_permission('outward', 'bom')
      OR public.has_permission('outward', 'delete')
      OR public.has_permission('inventory', 'adjust')
    WHEN 'manual_adjustment' THEN
         public.has_permission('inventory', 'adjust')
    ELSE public.has_permission('inventory', 'adjust')
  END;
END $$;
REVOKE ALL ON FUNCTION public.stock_movement_allowed(text, numeric) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.stock_movement_allowed(text, numeric) TO authenticated, service_role;

-- ── B. Pending Stock: whole-row delete needs pending.clear ─────────────────
ALTER POLICY pending_delete ON public.pending_log USING (
  (SELECT public.has_permission('pending', 'clear'))
  OR ((SELECT public.has_permission('pending', 'fulfill')) AND COALESCE(pending_qty, 0) <= 0)
);

-- ── C. item-media: overwrite / delete need Item Master edit ────────────────
ALTER POLICY item_media_auth_update ON storage.objects
  USING (
    bucket_id = 'item-media' AND (SELECT public.is_active_user())
    AND ((SELECT public.has_permission('inventory', 'edit'))
         OR (name LIKE 'bom-photos/%' AND (SELECT public.has_permission('outward', 'editBOM'))))
  )
  WITH CHECK (
    bucket_id = 'item-media' AND (SELECT public.is_active_user())
    AND ((SELECT public.has_permission('inventory', 'edit'))
         OR (name LIKE 'bom-photos/%' AND (SELECT public.has_permission('outward', 'editBOM'))))
  );
ALTER POLICY item_media_auth_delete ON storage.objects
  USING (
    bucket_id = 'item-media' AND (SELECT public.is_active_user())
    AND ((SELECT public.has_permission('inventory', 'edit'))
         OR (name LIKE 'bom-photos/%' AND (SELECT public.has_permission('outward', 'editBOM'))))
  );

-- ── D. item_history: direct inserts need an Item Master permission ─────────
ALTER POLICY item_history_insert ON public.item_history WITH CHECK (
  (SELECT public.is_active_user())
  AND (   (SELECT public.has_permission('inventory', 'add'))
       OR (SELECT public.has_permission('inventory', 'edit'))
       OR (SELECT public.has_permission('inventory', 'delete'))
       OR (SELECT public.has_permission('inventory', 'adjust')))
);

COMMIT;
