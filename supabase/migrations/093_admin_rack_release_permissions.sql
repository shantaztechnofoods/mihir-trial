-- ════════════════════════════════════════════════════════════════════════════
-- 093 — Admin role row gets outward.delete + machines.release (data only)
-- ════════════════════════════════════════════════════════════════════════════
-- Owner, 2026-12-11 11:47 IST: "हाँ, तो आपको जो भी करने जैसा लग रहा है ना, सब कर
-- दो" (items 4 and 9 of the 11:45 list).
--
-- * outward.delete — Remove From Rack (rack_remove_machine checks
--   has_permission('outward','delete')). Archive BOM and Clear Demo Data on a
--   BOM with machines on its rack go through the same step, so for Admin they
--   stopped with "Archive stopped…". Added to DEFAULT_ROLES.Admin in the same PR.
-- * machines.release — already in DEFAULT_ROLES.Admin since Phase A but never
--   backfilled into the database row (the Release button worked only because
--   handover_events_release also accepts configDept).
--
-- Trial row BEFORE (read 2026-12-11):
--   outward  {"bom":true,"manual":true,"editBOM":true}
--   machines {"accept":true,"configDept":true,"updateStage":true,"finishTransfer":true}
-- AFTER:
--   outward  {"bom":true,"manual":true,"editBOM":true,"delete":true}
--   machines {... same ..., "release":true}
--
-- Merges into the existing objects (jsonb ||), so no other key changes. Only the
-- row key = 'Admin'. No policy, function or column changes. Safe to re-run.
-- Rollback (documentation only): 093_admin_rack_release_permissions_rollback.sql
-- ════════════════════════════════════════════════════════════════════════════
BEGIN;

UPDATE public.roles
   SET actions = jsonb_set(
                   jsonb_set(actions, '{outward}',
                     COALESCE(actions->'outward', '{}'::jsonb) || '{"delete": true}'::jsonb),
                   '{machines}',
                   COALESCE(actions->'machines', '{}'::jsonb) || '{"release": true}'::jsonb)
 WHERE key = 'Admin'
   AND jsonb_typeof(actions) = 'object';

COMMIT;
