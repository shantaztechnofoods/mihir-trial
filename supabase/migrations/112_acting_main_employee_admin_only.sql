-- ════════════════════════════════════════════════════════════════════════════
-- 112 — SEC-003: only Admin / Super Admin may name SOMEONE ELSE as Main Employee
--       on a hand-over (the "Acting Main Employee"), enforced by the database
-- ════════════════════════════════════════════════════════════════════════════
-- *** RLS POLICY ADDITION on handover_events (Machine Tracker data) — own PR, human review
--     (CLAUDE.md §5). Not applied by the agent. ***
--
-- App rule mirrored (src/modules/machine-tracker/handlers.js:454-458, handleFinishTransfer):
--     if (actingMainEmployeeId) {
--       const isAdmin = currentUser?.role === "super_admin" || currentUser?.role === "Admin";
--       if (!isAdmin) return { ..."Only an admin can assign an Acting Main Employee." };
--       if (actingMainEmployeeId !== mainEmployeeId) return { ..."must be the Main Employee who signs." };
--     }
--   The acting employee is stored only as handover_events.main_employee_id (there is no
--   separate column). Every non-admin send path in the app stores the sender himself or
--   nothing: Finish & Transfer passes mainEmployeeId = currentUser.id (MachinePage.jsx
--   submitFinishTransfer), Trial → Ready passes mainEmployeeId = null (Trial Certificate
--   path, also the joined-trial group path in trialGroupHandlers.js). So, in the database,
--   "assigning an Acting Main Employee" == inserting a hand-over whose main_employee_id is
--   a login OTHER than the caller (sent_by = auth.uid() is already forced by
--   handover_events_insert_sender, migration 074).
--
-- Hole closed (security audit 2026-12-15, SEC-003): the rule lived only in the client.
-- A user with Machines → Finish & Transfer could POST a hand-over straight to the REST
-- API naming another worker as Main Employee, falsifying who is credited for the work.
--
-- What: ONE new RESTRICTIVE INSERT policy (pattern of 110's handover_events_accept_ready).
-- A new hand-over row passes when ANY of:
--   * main_employee_id IS NULL                       (Trial → Ready, legacy, emp-without-login)
--   * main_employee_id = auth.uid()                  (the sender is the Main Employee — every
--                                                      ordinary Finish & Transfer)
--   * the caller is an ACTIVE user whose role_key is 'super_admin' or 'Admin'
--                                                    (same test as handlers.js:455 and the
--                                                      DB pattern of 103 / 104 / 109)
-- The existing permissive policy handover_events_insert_sender is NOT touched, so who may
-- send at all (finishTransfer + own department) is unchanged.
-- UPDATE is already covered: 053's handover_events_update_guard refuses any change of
-- main_employee_id by a non-service caller (it is in none of the accept / cancel / release
-- column lists) — pinned by tests/db/112_acting_main_employee_admin_only_tests.sql.
-- Service role / SECURITY DEFINER owners bypass RLS as before (no SQL function in the repo
-- inserts hand-overs; the admin-* Edge Functions only read main_employee_id).
--
-- No change for allowed users: Admin / Super Admin may still name anyone; everyone else
-- may still send with themselves or nobody as Main Employee — the only values the app sends.
-- Not covered (out of the app rule's scope): main_employee_ref / main_employee_name (display
-- text of a Settings employee without a login).
-- Additive: one new policy; no table, function, data or existing policy change.
-- Rollback (documentation only, never run by us): 112_acting_main_employee_admin_only_rollback.sql
-- Tests: tests/db/112_acting_main_employee_admin_only_tests.sql, tests/actingMainEmployee112.test.mjs
-- ════════════════════════════════════════════════════════════════════════════
BEGIN;

DROP POLICY IF EXISTS handover_events_main_employee_admin ON public.handover_events;
CREATE POLICY handover_events_main_employee_admin ON public.handover_events
  AS RESTRICTIVE FOR INSERT TO authenticated
  WITH CHECK (
    main_employee_id IS NULL
    OR main_employee_id = (SELECT auth.uid())
    OR EXISTS (SELECT 1 FROM public.users u
                WHERE u.id = (SELECT auth.uid())
                  AND u.status = 'active'
                  AND u.role_key IN ('super_admin', 'Admin'))
  );

COMMIT;
