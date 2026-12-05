-- ─────────────────────────────────────────────────────────────────────────────
-- 076_lock_po_vendor_read.sql — purchase_orders and vendors are readable only
-- by users whose pages need them.
-- >>> RLS CHANGE — owner reviews and runs this file. <<<
--
-- Before: pos_select and vendors_select were `is_active_user()`, so ANY active
-- login (department staff, Production) could read every PO rate and every
-- vendor straight through the REST API, even though their UI hides those pages.
-- Owner approved locking both at DB level (2026-12-05).
--
-- After: SELECT is allowed to super_admin, or to anyone who can view at least
-- one page that shows that data (can_view_page = the same role.pages / user
-- overrides.pages the sidebar uses), or who holds a write permission on the
-- table (so INSERT/UPDATE … RETURNING keeps working for writers).
--
-- Pages that read `pos` (client map, PR body has the file/line list):
--   dashboard (PO KPIs), inventory (active PO / price history / price changes),
--   outward (BOM cost panel: receivedPoRates), pending (order chip #380),
--   pipeline, vendors (on-time stars), analytics, ai, history (purchase rows).
--   NOT: inward, machines, reports (ReportCenterPage takes `pos` but never reads it),
--   whatsapp, settings, audit, users, roles.
-- Pages that read `vendorList`:
--   dashboard, inventory (vendor field), inward (vendor picker), pipeline,
--   vendors, analytics, ai, history (vendor filter).
--   NOT: outward, pending, machines, reports.
-- Global search only searches what the page data already holds (same rows).
-- The AI Edge Function reads with the service role and its own page gate — unaffected.
--
-- Writes are unchanged (pos_insert/update/delete, vendors_insert/update/delete
-- are not touched). SECURITY DEFINER RPCs (receive_po, next_po_number) are
-- unaffected. items and inward_log are NOT changed (Machine Tracker / BOM need items).
--
-- Constant-argument helpers are wrapped in (SELECT …) so they run once per
-- statement (initplan), as in 074 section H.
-- Guard: aborts if either policy is not in the expected 006 form (or already 076).
-- Rollback: 076_lock_po_vendor_read_rollback.sql.
-- ─────────────────────────────────────────────────────────────────────────────
BEGIN;

DO $$
DECLARE r record; q text;
BEGIN
  FOR r IN SELECT * FROM (VALUES ('purchase_orders','pos_select'), ('vendors','vendors_select')) AS e(tbl, pol) LOOP
    SELECT regexp_replace(COALESCE(p.qual, ''), '\s+', '', 'g') INTO q
      FROM pg_policies p
     WHERE p.schemaname = 'public' AND p.tablename = r.tbl AND p.policyname = r.pol AND p.cmd = 'SELECT';
    IF q IS NULL OR (q <> 'is_active_user()' AND q !~ 'can_view_page') THEN
      RAISE EXCEPTION '076 aborted: policy %.% is not in the expected form (%) — nothing was applied.', r.tbl, r.pol, q;
    END IF;
  END LOOP;
END $$;

-- ── purchase_orders ─────────────────────────────────────────────────────────
DROP POLICY IF EXISTS pos_select ON public.purchase_orders;
CREATE POLICY pos_select ON public.purchase_orders FOR SELECT USING (
     (SELECT public.is_super_admin())
  OR (SELECT public.can_view_page('pipeline'))
  OR (SELECT public.can_view_page('vendors'))
  OR (SELECT public.can_view_page('inventory'))
  OR (SELECT public.can_view_page('dashboard'))
  OR (SELECT public.can_view_page('history'))
  OR (SELECT public.can_view_page('analytics'))
  OR (SELECT public.can_view_page('ai'))
  OR (SELECT public.can_view_page('pending'))
  OR (SELECT public.can_view_page('outward'))
  OR (SELECT public.has_permission('pipeline', 'create'))
  OR (SELECT public.has_permission('pipeline', 'approve'))
  OR (SELECT public.has_permission('pipeline', 'reject'))
  OR (SELECT public.has_permission('pipeline', 'ordered'))
  OR (SELECT public.has_permission('pipeline', 'receive'))
  OR (SELECT public.has_permission('pipeline', 'delete'))
);

-- ── vendors ─────────────────────────────────────────────────────────────────
DROP POLICY IF EXISTS vendors_select ON public.vendors;
CREATE POLICY vendors_select ON public.vendors FOR SELECT USING (
     (SELECT public.is_super_admin())
  OR (SELECT public.can_view_page('vendors'))
  OR (SELECT public.can_view_page('pipeline'))
  OR (SELECT public.can_view_page('inventory'))
  OR (SELECT public.can_view_page('inward'))
  OR (SELECT public.can_view_page('dashboard'))
  OR (SELECT public.can_view_page('history'))
  OR (SELECT public.can_view_page('analytics'))
  OR (SELECT public.can_view_page('ai'))
  OR (SELECT public.has_permission('vendors', 'add'))
  OR (SELECT public.has_permission('vendors', 'edit'))
  OR (SELECT public.has_permission('vendors', 'delete'))
);

COMMIT;
