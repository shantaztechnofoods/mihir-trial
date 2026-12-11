-- Reverses 092 (documentation only — never applied by us; the owner decides).
-- Puts "machines" back and removes "reports" for the Store Manager row, i.e. the
-- Trial row as read on 2026-12-11 before 092. WARNING: the store keeper sees
-- Machine Tracker again, against the owner decision of 2026-11-04.
BEGIN;
UPDATE public.roles
   SET pages = '["dashboard","inventory","inward","outward","pending","machines","history"]'::jsonb
 WHERE key = 'Store Manager';
COMMIT;
