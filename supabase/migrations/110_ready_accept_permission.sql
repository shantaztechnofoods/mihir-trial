-- ════════════════════════════════════════════════════════════════════════════
-- 110 — Accept into Ready needs Machines → "Accept into Ready" (acceptReady)
-- ════════════════════════════════════════════════════════════════════════════
-- Owner, chat 2026-12-15 16:01 IST: "ready-made machine accepts सिर्फ admin ... मैं किसी को
-- देना चाहूँ तो वो दे सकता हूँ" — accepting a machine INTO Ready is Admin / Super Admin only by
-- default; the owner can give the right to any role in Settings → Role Management.
--
-- 1. roles 'Admin': machines.acceptReady = true (only when the key is not set yet). Super Admin is
--    always allowed by has_permission(). No other role and no other permission is changed: a
--    missing key reads as false.
-- 2. handover_events: one NEW RESTRICTIVE UPDATE policy. A row may only end as
--    status 'accepted' with to_department 'Ready' when has_permission('machines','acceptReady').
--    The existing permissive policies (handover_events_accept / _release / _admin_cancel) are not
--    touched, so every other department's Accept, Release and Cancel are unchanged.
-- Additive: one jsonb key on one role row, one new policy.
-- Rollback (documentation only, never run): 110_ready_accept_permission_rollback.sql
-- Tests: tests/db/110_ready_accept_permission_tests.sql, tests/readyAcceptPermission.test.mjs
-- ════════════════════════════════════════════════════════════════════════════
BEGIN;

UPDATE public.roles
   SET actions = jsonb_set(actions, '{machines,acceptReady}', 'true'::jsonb, true)
 WHERE key = 'Admin'
   AND jsonb_typeof(actions -> 'machines') = 'object'
   AND (actions -> 'machines' -> 'acceptReady') IS NULL;

DROP POLICY IF EXISTS handover_events_accept_ready ON public.handover_events;
CREATE POLICY handover_events_accept_ready ON public.handover_events
  AS RESTRICTIVE FOR UPDATE TO authenticated
  USING (true)
  WITH CHECK (
    status IS DISTINCT FROM 'accepted'
    OR to_department IS DISTINCT FROM 'Ready'
    OR (SELECT public.has_permission('machines', 'acceptReady'))
  );

COMMIT;
