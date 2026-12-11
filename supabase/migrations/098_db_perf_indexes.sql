-- 098 — DB performance: covering indexes for every unindexed foreign key and one
-- hot-filter index. INDEXES ONLY. The RLS InitPlan wrap (former Section B) was
-- split out on 2026-12-11 into migration 099 (branch db/rls-helper-wrap-099),
-- which needs an owner / human review before it is applied (CLAUDE.md §5).
--
-- Source: Trial DB audit 2026-12-11 (06-dbperf), Supabase performance advisor
-- `unindexed_foreign_keys` = 25 findings on Trial (kneklzurkwayfpawtdvf).
-- The advisor `auth_rls_initplan` has 0 findings: every direct auth.uid() in a
-- policy is already `(select auth.uid())`, so no auth.uid() policy is touched.
--
-- Additive only: no table, column, row, function, policy or grant is created,
-- changed or dropped. Safe to run twice (IF NOT EXISTS). Plain CREATE INDEX (not CONCURRENTLY) because a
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
