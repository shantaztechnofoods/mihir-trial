-- 098 — DB performance: covering indexes for every unindexed foreign key, one
-- hot-filter index, and (SECTION B, separate, needs human review) the RLS
-- InitPlan wrap of argument-free / constant-argument helper calls.
--
-- Source: Trial DB audit 2026-12-11 (06-dbperf), Supabase performance advisor
-- `unindexed_foreign_keys` = 25 findings on Trial (kneklzurkwayfpawtdvf).
-- The advisor `auth_rls_initplan` has 0 findings: every direct auth.uid() in a
-- policy is already `(select auth.uid())`, so no auth.uid() policy is touched.
--
-- Additive only: no table, column, row, function or grant is created, changed
-- or dropped. Safe to run twice (IF NOT EXISTS; Section B skips policies that
-- are already wrapped). Plain CREATE INDEX (not CONCURRENTLY) because a
-- migration runs inside a transaction; the tables are tiny (<= 318 rows on
-- Trial) so the lock is instant.

-- ============================================================================
-- SECTION A — INDEXES (additive, no behaviour change)
-- ============================================================================

-- A1. Foreign keys on non-locked modules (Item Master, Inward, Outward log,
--     Order Pipeline, BOM, Settings) — public.users references.
CREATE INDEX IF NOT EXISTS bom_definitions_updated_by_idx   ON public.bom_definitions (updated_by);
CREATE INDEX IF NOT EXISTS settings_updated_by_idx          ON public.settings (updated_by);
CREATE INDEX IF NOT EXISTS purchase_orders_created_by_idx   ON public.purchase_orders (created_by);
CREATE INDEX IF NOT EXISTS inward_log_created_by_idx        ON public.inward_log (created_by);
CREATE INDEX IF NOT EXISTS outward_log_created_by_idx       ON public.outward_log (created_by);

-- A2. Foreign keys on Machine Tracker / Pending Jobs tables (LOCKED modules).
--     Index only: no policy, function, trigger, column or data of these tables
--     changes, so workflow behaviour is identical. Covers deletes of a user /
--     signature / template / handover row and joins on these columns.
CREATE INDEX IF NOT EXISTS machine_log_created_by_idx                     ON public.machine_log (created_by);
CREATE INDEX IF NOT EXISTS machine_log_hold_by_idx                        ON public.machine_log (hold_by);
CREATE INDEX IF NOT EXISTS handover_events_accepted_by_idx                ON public.handover_events (accepted_by);
CREATE INDEX IF NOT EXISTS handover_events_main_employee_id_idx           ON public.handover_events (main_employee_id);
CREATE INDEX IF NOT EXISTS handover_events_released_by_idx                ON public.handover_events (released_by);
CREATE INDEX IF NOT EXISTS handover_events_sent_by_idx                    ON public.handover_events (sent_by);
CREATE INDEX IF NOT EXISTS handover_events_accepted_by_signature_id_idx   ON public.handover_events (accepted_by_signature_id);
CREATE INDEX IF NOT EXISTS handover_events_main_employee_signature_id_idx ON public.handover_events (main_employee_signature_id);
CREATE INDEX IF NOT EXISTS handover_events_sent_by_signature_id_idx       ON public.handover_events (sent_by_signature_id);
CREATE INDEX IF NOT EXISTS checklist_templates_created_by_idx             ON public.checklist_templates (created_by);
CREATE INDEX IF NOT EXISTS checklist_responses_submitted_by_idx           ON public.checklist_responses (submitted_by);
CREATE INDEX IF NOT EXISTS checklist_responses_template_id_idx            ON public.checklist_responses (template_id);
CREATE INDEX IF NOT EXISTS pending_handover_items_raised_by_idx           ON public.pending_handover_items (raised_by);
CREATE INDEX IF NOT EXISTS pending_handover_items_received_by_idx         ON public.pending_handover_items (received_by);
CREATE INDEX IF NOT EXISTS pending_handover_items_resolved_by_idx         ON public.pending_handover_items (resolved_by);
CREATE INDEX IF NOT EXISTS machine_attachments_uploaded_by_idx            ON public.machine_attachments (uploaded_by);
CREATE INDEX IF NOT EXISTS department_ratings_handover_id_idx             ON public.department_ratings (handover_id);
CREATE INDEX IF NOT EXISTS department_ratings_overridden_by_idx           ON public.department_ratings (overridden_by);
CREATE INDEX IF NOT EXISTS pending_item_receipts_received_by_idx          ON public.pending_item_receipts (received_by);
CREATE INDEX IF NOT EXISTS pending_item_fits_fitted_by_idx                ON public.pending_item_fits (fitted_by);

-- A3. Hot filter: BOM rename updates pending_log by bom_key
--     (src/stores/pendingStore.js `.update(...).eq("bom_key", oldKey)`);
--     machine_log already has machine_log_bom_key_idx for the same rename.
CREATE INDEX IF NOT EXISTS pending_log_bom_key_idx ON public.pending_log (bom_key);

-- A4. Two FKs that migration 008 creates (so they exist on a database built from
--     the migrations, e.g. ERP LIVE) but that the Trial advisor does not list,
--     because Trial's item_history.created_by has no FK and Trial has no
--     items.deactivated_by column. Guarded so 098 runs on both.
CREATE INDEX IF NOT EXISTS item_history_created_by_idx ON public.item_history (created_by);
DO $a4$
BEGIN
  IF EXISTS (SELECT 1 FROM information_schema.columns
              WHERE table_schema = 'public' AND table_name = 'items' AND column_name = 'deactivated_by') THEN
    CREATE INDEX IF NOT EXISTS items_deactivated_by_idx ON public.items (deactivated_by);
  END IF;
END
$a4$;

-- ============================================================================
-- SECTION B — RLS InitPlan wrap  *** RLS CHANGE: NEEDS OWNER / HUMAN REVIEW ***
-- ============================================================================
-- What: `helper()` -> `(select helper())` for STABLE SECURITY DEFINER helpers
-- called with NO row-dependent argument (is_active_user(), is_super_admin(),
-- has_permission('<const>','<const>')). Postgres then evaluates each call once
-- per statement (InitPlan) instead of once per row. The boolean result is the
-- same (the helpers are STABLE and read only the caller's users/roles row), so
-- who can read or write which row does not change.
--
-- Safety: each ALTER runs only when the policy text in the database is EXACTLY
-- the expected pre-098 text (pg_policies deparse). If any policy has drifted,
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
DO $mig098$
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
      RAISE EXCEPTION '098: policy %.% not found — nothing changed', r.tbl, r.pol;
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
        RAISE EXCEPTION '098: policy %.% text differs from the expected pre-098 text (USING=%, CHECK=%) — nothing changed; review by hand',
          r.tbl, r.pol, cur_using, cur_check;
      END IF;
      RAISE NOTICE '098: %.% already wrapped, skipped', r.tbl, r.pol;
    END IF;
  END LOOP;
END
$mig098$;
