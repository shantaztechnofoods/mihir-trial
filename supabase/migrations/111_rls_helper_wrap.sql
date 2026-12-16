-- ════════════════════════════════════════════════════════════════════════════
-- 111 — RLS InitPlan wrap of argument-free / constant-argument helper calls (speed only)
-- ════════════════════════════════════════════════════════════════════════════
-- *** RLS POLICY TEXT CHANGE — own PR, human review (CLAUDE.md §5). Not applied by the agent. ***
--
-- Renumbered from branch db/rls-helper-wrap-099 (PR #593, written 2026-12-11) onto
-- origin/main @ 1bd136b (highest migration 110). One correction against 099:
--   item_history.item_history_insert is DROPPED from the list. Migration 102 (D, #9)
--   already replaced its WITH CHECK with an already-wrapped, stricter predicate
--   ((SELECT is_active_user()) AND an Item Master permission). 099 would have skipped it
--   at apply time, but 099's ROLLBACK would have put it back to bare is_active_user()
--   — silently undoing 102's guard. 111 and its rollback leave that policy alone.
-- => 28 policies on 11 tables (099 had 29).
--
-- Source: Trial DB review 2026-12-15 (notes/db/advisors.md F3). The advisor
-- `auth_rls_initplan` has 0 findings (it only checks bare auth.uid()), so it does
-- not catch these helper calls.
--
-- What: `helper()` -> `(select helper())` for STABLE SECURITY DEFINER helpers
-- called with NO row-dependent argument (is_active_user(), is_super_admin(),
-- has_permission('<const>','<const>')). Postgres then evaluates each call once
-- per statement (InitPlan) instead of once per row. The boolean result is the
-- same (the helpers are STABLE and read only the caller's users/roles row), so
-- who can read or write which row does not change. Same predicates, same roles
-- (TO ...), same command, same PERMISSIVE flag: ALTER POLICY changes only the
-- given clause.
--
-- Safety: each ALTER runs only when the policy text in the database is EXACTLY
-- the expected pre-111 text (pg_policies deparse). If any policy has drifted,
-- the migration stops with an error and changes nothing (one DO block = one
-- statement). A policy already in the wrapped form is skipped (re-run safe).
-- The 28 expected texts were checked read-only against Trial
-- (kneklzurkwayfpawtdvf, pg_policies, 2026-12-16): all 28 match.
--
-- Scope: 28 policies on 11 non-locked tables. NOT touched (locked Machine
-- Tracker / Pending Jobs / BOM-issue flow, or row-dependent arguments):
-- machine_log, handover_events, pending_handover_items, pending_item_*,
-- machine_attachments, checklist_*, department_ratings, bom_definitions,
-- outward_log, pending_log, storage.objects, item_history.item_history_insert
-- (already wrapped by 102), and every in_dept()/machine_in_scope()/
-- pending_can_act()/machine_can_act()/pending_raise_machine_scope() call.
--
-- Rollback (documentation only, never run by us): 111_rls_helper_wrap_rollback.sql
-- Tests: tests/db/111_rls_helper_wrap_tests.sql (behaviour per caller + stripped-text
--        equivalence), tests/rlsHelperWrap111.test.mjs (pins the SQL).
-- ════════════════════════════════════════════════════════════════════════════
DO $mig111$
DECLARE
  r record;
  cur_using text;
  cur_check text;
  helper_re constant text := '(is_active_user|is_super_admin|has_permission)\(';
  unwrapped boolean;
BEGIN
  FOR r IN
    SELECT * FROM (VALUES
      -- table, policy, expected old USING, expected old WITH CHECK, new USING, new WITH CHECK
      ('audit_log','audit_insert', NULL, 'is_active_user()',
        NULL, '(select public.is_active_user())'),
      ('follow_ups','fu_delete', '(has_permission(''pipeline''::text, ''receive''::text) OR has_permission(''pipeline''::text, ''delete''::text))', NULL,
        '((select public.has_permission(''pipeline'', ''receive'')) OR (select public.has_permission(''pipeline'', ''delete'')))', NULL),
      ('follow_ups','fu_insert', NULL, 'has_permission(''pipeline''::text, ''ordered''::text)',
        NULL, '(select public.has_permission(''pipeline'', ''ordered''))'),
      ('follow_ups','fu_select', 'is_active_user()', NULL,
        '(select public.is_active_user())', NULL),
      ('follow_ups','fu_update', 'has_permission(''pipeline''::text, ''ordered''::text)', NULL,
        '(select public.has_permission(''pipeline'', ''ordered''))', NULL),
      ('inward_log','inward_insert', NULL, '(has_permission(''inward''::text, ''submit''::text) OR has_permission(''pipeline''::text, ''receive''::text))',
        NULL, '((select public.has_permission(''inward'', ''submit'')) OR (select public.has_permission(''pipeline'', ''receive'')))'),
      ('inward_log','inward_select', 'is_active_user()', NULL,
        '(select public.is_active_user())', NULL),
      ('item_history','item_history_select', 'is_active_user()', NULL,
        '(select public.is_active_user())', NULL),
      ('items','items_delete', 'has_permission(''inventory''::text, ''delete''::text)', NULL,
        '(select public.has_permission(''inventory'', ''delete''))', NULL),
      ('items','items_insert', NULL, 'has_permission(''inventory''::text, ''add''::text)',
        NULL, '(select public.has_permission(''inventory'', ''add''))'),
      ('items','items_select', 'is_active_user()', NULL,
        '(select public.is_active_user())', NULL),
      ('items','items_update', '(has_permission(''inventory''::text, ''edit''::text) OR has_permission(''inventory''::text, ''adjust''::text))', NULL,
        '((select public.has_permission(''inventory'', ''edit'')) OR (select public.has_permission(''inventory'', ''adjust'')))', NULL),
      ('purchase_orders','pos_delete', '(is_super_admin() OR has_permission(''pipeline''::text, ''delete''::text))', NULL,
        '((select public.is_super_admin()) OR (select public.has_permission(''pipeline'', ''delete'')))', NULL),
      ('purchase_orders','pos_insert', NULL, 'has_permission(''pipeline''::text, ''create''::text)',
        NULL, '(select public.has_permission(''pipeline'', ''create''))'),
      ('purchase_orders','pos_update', '(has_permission(''pipeline''::text, ''approve''::text) OR has_permission(''pipeline''::text, ''reject''::text) OR has_permission(''pipeline''::text, ''ordered''::text) OR has_permission(''pipeline''::text, ''receive''::text) OR has_permission(''pipeline''::text, ''create''::text))', NULL,
        '((select public.has_permission(''pipeline'', ''approve'')) OR (select public.has_permission(''pipeline'', ''reject'')) OR (select public.has_permission(''pipeline'', ''ordered'')) OR (select public.has_permission(''pipeline'', ''receive'')) OR (select public.has_permission(''pipeline'', ''create'')))', NULL),
      ('roles','roles_delete', '(is_super_admin() AND (is_system = false))', NULL,
        '((select public.is_super_admin()) AND (is_system = false))', NULL),
      ('roles','roles_insert', NULL, 'is_super_admin()',
        NULL, '(select public.is_super_admin())'),
      ('roles','roles_select', 'is_active_user()', NULL,
        '(select public.is_active_user())', NULL),
      ('roles','roles_update', 'is_super_admin()', NULL,
        '(select public.is_super_admin())', NULL),
      ('settings','settings_select', 'is_super_admin()', NULL,
        '(select public.is_super_admin())', NULL),
      ('settings','settings_update', 'is_super_admin()', NULL,
        '(select public.is_super_admin())', NULL),
      ('settings','settings_upsert', NULL, 'is_super_admin()',
        NULL, '(select public.is_super_admin())'),
      ('stock_movements','stock_movements_select', 'is_active_user()', NULL,
        '(select public.is_active_user())', NULL),
      ('users','users_delete', 'is_super_admin()', NULL,
        '(select public.is_super_admin())', NULL),
      ('users','users_insert', NULL, 'is_super_admin()',
        NULL, '(select public.is_super_admin())'),
      ('vendors','vendors_delete', 'has_permission(''vendors''::text, ''delete''::text)', NULL,
        '(select public.has_permission(''vendors'', ''delete''))', NULL),
      ('vendors','vendors_insert', NULL, 'has_permission(''vendors''::text, ''add''::text)',
        NULL, '(select public.has_permission(''vendors'', ''add''))'),
      ('vendors','vendors_update', 'has_permission(''vendors''::text, ''edit''::text)', NULL,
        '(select public.has_permission(''vendors'', ''edit''))', NULL)
    ) AS v(tbl, pol, old_using, old_check, new_using, new_check)
  LOOP
    SELECT p.qual, p.with_check INTO cur_using, cur_check
      FROM pg_policies p
     WHERE p.schemaname = 'public' AND p.tablename = r.tbl AND p.policyname = r.pol;
    IF NOT FOUND THEN
      RAISE EXCEPTION '111: policy %.% not found — nothing changed', r.tbl, r.pol;
    END IF;

    IF cur_using IS NOT DISTINCT FROM r.old_using AND cur_check IS NOT DISTINCT FROM r.old_check THEN
      IF r.new_using IS NOT NULL THEN
        EXECUTE format('ALTER POLICY %I ON public.%I USING (%s)', r.pol, r.tbl, r.new_using);
      END IF;
      IF r.new_check IS NOT NULL THEN
        EXECUTE format('ALTER POLICY %I ON public.%I WITH CHECK (%s)', r.pol, r.tbl, r.new_check);
      END IF;
    ELSE
      -- Already wrapped by an earlier run of this file? Then every helper call is preceded by SELECT.
      unwrapped := regexp_replace(coalesce(cur_using, '') || ' ' || coalesce(cur_check, ''),
                                  'SELECT ' || helper_re, '', 'g') ~ helper_re;
      IF unwrapped
         OR (coalesce(cur_using, '') || ' ' || coalesce(cur_check, '')) !~ ('SELECT ' || helper_re)
         OR (cur_using IS NULL) <> (r.old_using IS NULL) OR (cur_check IS NULL) <> (r.old_check IS NULL) THEN
        RAISE EXCEPTION '111: policy %.% text differs from the expected pre-111 text (USING=%, CHECK=%) — nothing changed; review by hand',
          r.tbl, r.pol, cur_using, cur_check;
      END IF;
      RAISE NOTICE '111: %.% already wrapped, skipped', r.tbl, r.pol;
    END IF;
  END LOOP;
END
$mig111$;
