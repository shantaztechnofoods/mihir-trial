-- 124_prodhead_full_mt_rollback.sql — DOCUMENTATION ONLY (never run on Live without the owner).
-- Puts the Production Head role back to release + dispatch only and restores fit_pending_part() from 078 (re-run the
-- CREATE OR REPLACE FUNCTION block of supabase/migrations/078_pending_part_fit.sql, or the live definition saved before 124).
UPDATE public.roles
   SET actions = jsonb_set(jsonb_set(jsonb_set(jsonb_set(COALESCE(actions, '{}'::jsonb),
         '{machines,accept}', 'false'::jsonb, true),
         '{machines,finishTransfer}', 'false'::jsonb, true),
         '{pending,fulfill}', 'false'::jsonb, true),
         '{outward,bom}', 'false'::jsonb, true)
 WHERE key = 'Production Head';
