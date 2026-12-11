-- ════════════════════════════════════════════════════════════════════════════
-- 092 — Store Manager pages = code DEFAULT_ROLES (data only)
-- ════════════════════════════════════════════════════════════════════════════
-- Owner, 2026-12-11 11:47 IST: "हाँ, तो आपको जो भी करने जैसा लग रहा है ना, सब कर
-- दो" (item 5 of the 11:45 list). Owner decision 2026-11-04: the store keeper
-- does NOT see Machine Tracker.
--
-- The code default (src/auth/authStore.js DEFAULT_ROLES["Store Manager"].pages)
-- dropped "machines" on 2026-12-05 and lists "reports", but the database row
-- was never changed. In Supabase mode the database row wins, so a Store Manager
-- still opened Machine Tracker and had no Reports page.
--
-- Trial row BEFORE (read 2026-12-11):
--   ["dashboard","inventory","inward","outward","pending","machines","history"]
-- AFTER:
--   ["dashboard","inventory","inward","outward","pending","history","reports"]
--
-- Changes ONLY roles.pages of the one row key = 'Store Manager': removes
-- "machines", adds "reports" when missing, keeps every other page and the order.
-- No policy, function, column, action or other row changes. Page names are not
-- read by any RLS policy for machine_log (only pipeline / vendors / items read
-- can_view_page), so BOM issue to the rack keeps working (migration 089).
-- Safe to re-run. Rollback (documentation only): 092_store_manager_pages_align_rollback.sql
-- ════════════════════════════════════════════════════════════════════════════
BEGIN;

UPDATE public.roles
   SET pages = (
         SELECT COALESCE(jsonb_agg(p ORDER BY o), '[]'::jsonb)
           FROM jsonb_array_elements(pages) WITH ORDINALITY AS t(p, o)
          WHERE p <> '"machines"'::jsonb
       ) || CASE WHEN pages @> '["reports"]'::jsonb THEN '[]'::jsonb ELSE '["reports"]'::jsonb END
 WHERE key = 'Store Manager'
   AND jsonb_typeof(pages) = 'array'
   AND (pages @> '["machines"]'::jsonb OR NOT pages @> '["reports"]'::jsonb);

COMMIT;
