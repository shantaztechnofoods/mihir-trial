-- 086_vendor_extra_fields.sql — store the Vendor form fields that had no column.
-- Owner approval: 2026-12-11 10:19 "वेंडर की डिटेल हाँ सेव होनी चाहिए"
--
-- Bug: the Vendor form (src/modules/vendors/VendorModal.jsx) edits Location,
-- Payment Terms, Status, Vendor Priority, Lead Days and On-time Delivery %, but
-- public.vendors had no column for them, so vendorsStore dropped them and the
-- saved row came back without them (Vendor import lost Location / Payment Terms
-- the same way).
--
-- Additive only: six nullable columns, no default, so the 136 existing rows
-- read exactly as before (no badge or "Lead: 0d" appears on old vendors).
-- No data change, no policy change: vendors RLS is row-level
-- (vendors_select / vendors_insert / vendors_update / vendors_delete) and the
-- table grants are table-level, so the new columns follow the existing rules.
-- Triggers vendors_updated_at / vendors_no_hard_delete / vendors_no_truncate
-- are untouched. Rollback: 086_vendor_extra_fields_rollback.sql (not applied).
ALTER TABLE public.vendors ADD COLUMN IF NOT EXISTS location      text;
ALTER TABLE public.vendors ADD COLUMN IF NOT EXISTS payment_terms text;
ALTER TABLE public.vendors ADD COLUMN IF NOT EXISTS status        text;
ALTER TABLE public.vendors ADD COLUMN IF NOT EXISTS priority      text;
ALTER TABLE public.vendors ADD COLUMN IF NOT EXISTS lead_days     numeric;
ALTER TABLE public.vendors ADD COLUMN IF NOT EXISTS performance   numeric;

COMMENT ON COLUMN public.vendors.location      IS 'Vendor form: Location (City, State). Migration 086.';
COMMENT ON COLUMN public.vendors.payment_terms IS 'Vendor form: Payment Terms, e.g. "30 days". Migration 086.';
COMMENT ON COLUMN public.vendors.status        IS 'Vendor form: Status (preferred / active / review / poor). Archive still uses the notes marker. Migration 086.';
COMMENT ON COLUMN public.vendors.priority      IS 'Vendor form: Vendor Priority (Preferred / Approved / Backup). Migration 086.';
COMMENT ON COLUMN public.vendors.lead_days     IS 'Vendor form: Lead Days. Migration 086.';
COMMENT ON COLUMN public.vendors.performance   IS 'Vendor form: On-time Delivery %. Migration 086.';
