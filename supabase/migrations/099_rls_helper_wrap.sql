-- 099 — RLS InitPlan wrap of argument-free / constant-argument helper calls.
-- *** RLS POLICY CHANGE: NEEDS OWNER / HUMAN REVIEW (CLAUDE.md §5). DO NOT APPLY OR MERGE WITHOUT IT. ***
--
-- Split out of PR #586 (098) on 2026-12-11 by the watcher so that 098 holds only
-- the additive indexes. Content is Section B of the original 098, unchanged except
-- for the migration number in messages. Apply after 098.
--
-- Source: Trial DB audit 2026-12-11 (06-dbperf). The advisor `auth_rls_initplan`
-- has 0 findings: every direct auth.uid() in a policy is already
-- `(select auth.uid())`, so no auth.uid() policy is touched.
--
-- What: `helper()` -> `(select helper())` for STABLE SECURITY DEFINER helpers
-- called with NO row-dependent argument (is_active_user(), is_super_admin(),
-- has_permission('<const>','<const>')). Postgres then evaluates each call once
-- per statement (InitPlan) instead of once per row. The boolean result is the
-- same (the helpers are STABLE and read only the caller's users/roles row), so
-- who can read or write which row does not change.
--
-- Safety: each ALTER runs only when the policy text in the database is EXACTLY
-- the expected pre-099 text (pg_policies deparse). If any policy has drifted,
-- the migration stops with an error and changes nothing. A policy already in
-- the wrapped form is skipped (re-run safe). ALTER POLICY changes only the
-- given clause: command, roles (TO ...) and the other clause stay as they are.
--
-- Scope: 29 policies on 11 non-locked tables. NOT touched (locked Machine
-- Tracker / Pending Jobs / BOM-issue flow, or row-dependent arguments):
-- machine_log, handover_events, pending_handover_items, pending_item_*,
-- machine_attachments, checklist_*, department_ratings, bom_definitions,
-- outward_log, pending_log, and every in_dept()/machine_in_scope()/
-- pending_can_act()/machine_can_act()/pending_raise_machine_scope() call.
DO $mig099$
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
      ('item_history','item_history_insert', NULL, 'is_active_user()',
        NULL, '(select public.is_active_user())'),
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
      RAISE EXCEPTION '099: policy %.% not found — nothing changed', r.tbl, r.pol;
    END IF;

    IF cur_using IS NOT DISTINCT FROM r.old_using AND cur_check IS NOT DISTINCT FROM r.old_check THEN
      IF r.new_using IS NOT NULL THEN
        EXECUTE format('ALTER POLICY %I ON public.%I USING (%s)', r.pol, r.tbl, r.new_using);
      END IF;
      IF r.new_check IS NOT NULL THEN
        EXECUTE format('ALTER POLICY %I ON public.%I WITH CHECK (%s)', r.pol, r.tbl, r.new_check);
      END IF;
    ELSE
      -- Already wrapped by an earlier run? Then every helper call is preceded by SELECT.
      unwrapped := regexp_replace(coalesce(cur_using, '') || ' ' || coalesce(cur_check, ''),
                                  'SELECT ' || helper_re, '', 'g') ~ helper_re;
      IF unwrapped
         OR (coalesce(cur_using, '') || ' ' || coalesce(cur_check, '')) !~ ('SELECT ' || helper_re)
         OR (cur_using IS NULL) <> (r.old_using IS NULL) OR (cur_check IS NULL) <> (r.old_check IS NULL) THEN
        RAISE EXCEPTION '099: policy %.% text differs from the expected pre-099 text (USING=%, CHECK=%) — nothing changed; review by hand',
          r.tbl, r.pol, cur_using, cur_check;
      END IF;
      RAISE NOTICE '099: %.% already wrapped, skipped', r.tbl, r.pol;
    END IF;
  END LOOP;
END
$mig099$;
