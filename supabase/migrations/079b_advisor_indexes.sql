-- ════════════════════════════════════════════════════════════════════════════
-- 079b_advisor_indexes.sql — two missing indexes behind real app queries
-- ════════════════════════════════════════════════════════════════════════════
-- From the 2026-12-06 Supabase advisor review (MIHIR TRIAL). Only the indexes
-- that serve a query the app actually runs are added here:
--
--  1. pending_handover_items(raised_in_handover_id)
--     * FK pending_handover_items_raised_in_handover_id_fkey -> handover_events
--       (ON DELETE SET NULL) had no covering index (advisor 0001), so every
--       delete of a handover row scans the whole pending table.
--     * src/stores/pendingItemsStore.js loads the pending items of one handover
--       with .eq("raised_in_handover_id", handoverId) — a full scan today.
--
--  2. audit_log(type, ts DESC)
--     * src/auth/auditStore.js reads .eq("type", t).gte("ts", since)
--       .order("ts", desc).limit(500). Only separate (type) and (ts) indexes
--       exist; the composite serves filter + order in one index range scan.
--
-- Not added on purpose: the other advisor "unindexed FK" findings are
-- *_by / *_signature_id columns pointing at users / auth.users /
-- employee_signatures. No app query filters on them and those parent rows are
-- never deleted (no-hard-delete rule), so an index would only cost writes.
--
-- Additive: two indexes, nothing else. No table, row, policy, grant or
-- function changes. Plain CREATE INDEX (tables are small; brief write lock).
-- Rollback: 079b_advisor_indexes_rollback.sql
-- ════════════════════════════════════════════════════════════════════════════
BEGIN;

CREATE INDEX IF NOT EXISTS pending_handover_items_raised_in_handover_idx
  ON public.pending_handover_items (raised_in_handover_id);

CREATE INDEX IF NOT EXISTS audit_log_type_ts_idx
  ON public.audit_log (type, ts DESC);

COMMIT;
