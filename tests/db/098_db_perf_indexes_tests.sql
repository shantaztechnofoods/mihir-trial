-- Tests for migration 098 (FK / hot-filter indexes ONLY; the RLS wrap moved to 099).
-- Run against a database built with 001..097 (this file applies 098 itself):
--   bash tests/db/build_local_db.sh 097
--   su postgres -c "psql -q -d erp_test -f tests/db/098_db_perf_indexes_tests.sql" 2>&1 | grep -E 'FAIL|PASSED|FAILED'
-- Without 098 the index / FK-coverage checks FAIL.
\set ON_ERROR_STOP off
\pset format unaligned
\pset tuples_only on
CREATE TEMP TABLE t_results (name text, ok boolean);
GRANT ALL ON t_results TO PUBLIC;
CREATE OR REPLACE FUNCTION pg_temp.chk(p_name text, p_ok boolean) RETURNS void LANGUAGE plpgsql AS $$
BEGIN INSERT INTO t_results VALUES (p_name, coalesce(p_ok,false));
      RAISE NOTICE '%  %', CASE WHEN coalesce(p_ok,false) THEN 'PASS' ELSE 'FAIL' END, p_name; END $$;
CREATE OR REPLACE FUNCTION pg_temp.explain_lines(p_sql text) RETURNS SETOF text LANGUAGE plpgsql AS $$
DECLARE r text;
BEGIN FOR r IN EXECUTE 'EXPLAIN ' || p_sql LOOP RETURN NEXT r; END LOOP; END $$;
CREATE TEMP TABLE t_pol_before AS SELECT tablename, policyname, cmd, roles, permissive, qual, with_check FROM pg_policies WHERE schemaname = 'public';

-- ---- apply 098 -------------------------------------------------------------
\o /dev/null
\i supabase/migrations/098_db_perf_indexes.sql
\o

-- 1. Indexes
SELECT pg_temp.chk('28 new indexes exist (26 + 2 FKs from migration 008)',
  (SELECT count(*) FROM pg_indexes WHERE schemaname = 'public' AND indexname IN (
    'bom_definitions_updated_by_idx','settings_updated_by_idx','purchase_orders_created_by_idx','inward_log_created_by_idx',
    'outward_log_created_by_idx','machine_log_created_by_idx','machine_log_hold_by_idx','handover_events_accepted_by_idx',
    'handover_events_main_employee_id_idx','handover_events_released_by_idx','handover_events_sent_by_idx',
    'handover_events_accepted_by_signature_id_idx','handover_events_main_employee_signature_id_idx',
    'handover_events_sent_by_signature_id_idx','checklist_templates_created_by_idx','checklist_responses_submitted_by_idx',
    'checklist_responses_template_id_idx','pending_handover_items_raised_by_idx','pending_handover_items_received_by_idx',
    'pending_handover_items_resolved_by_idx','machine_attachments_uploaded_by_idx','department_ratings_handover_id_idx',
    'department_ratings_overridden_by_idx','pending_item_receipts_received_by_idx','pending_item_fits_fitted_by_idx',
    'pending_log_bom_key_idx','item_history_created_by_idx','items_deactivated_by_idx')) = 28);
SELECT pg_temp.chk('every public foreign key now has a covering index (advisor 0001 = 0)',
  NOT EXISTS (SELECT 1 FROM pg_constraint c WHERE c.contype = 'f' AND c.connamespace = 'public'::regnamespace
              AND NOT EXISTS (SELECT 1 FROM pg_index i WHERE i.indrelid = c.conrelid AND i.indkey[0] = c.conkey[1])));
SELECT pg_temp.chk('BOM rename on pending_log can use pending_log_bom_key_idx',
  (SELECT bool_or(l LIKE '%pending_log_bom_key_idx%') FROM (SELECT 1) d,
     LATERAL (SELECT set_config('enable_seqscan', 'off', true)) s,
     LATERAL pg_temp.explain_lines($q$UPDATE public.pending_log SET bom_label = 'x' WHERE bom_key = 'k'$q$) l));


-- 2. Indexes only: no policy changed, added or removed
SELECT pg_temp.chk('098 changes no RLS policy (byte-for-byte identical)',
  NOT EXISTS ((SELECT * FROM t_pol_before EXCEPT
               SELECT tablename, policyname, cmd, roles, permissive, qual, with_check FROM pg_policies WHERE schemaname = 'public')
              UNION ALL
              (SELECT tablename, policyname, cmd, roles, permissive, qual, with_check FROM pg_policies WHERE schemaname = 'public'
               EXCEPT SELECT * FROM t_pol_before)));
\set bad_stmts `grep -ciE '^[[:space:]]*(ALTER|DROP|GRANT|REVOKE|CREATE[[:space:]]+POLICY|UPDATE|DELETE|INSERT|TRUNCATE)[[:space:]]' supabase/migrations/098_db_perf_indexes.sql || true`
SELECT pg_temp.chk('the migration file has no ALTER / DROP / GRANT / REVOKE / POLICY / DML statement (indexes only)',
  :'bad_stmts' = '0');
CREATE TEMP TABLE t_idx_after AS SELECT indexname, indexdef FROM pg_indexes WHERE schemaname = 'public';

-- 3. Re-run is a no-op
\o /dev/null
\i supabase/migrations/098_db_perf_indexes.sql
\o
SELECT pg_temp.chk('re-running 098 is a no-op (same index set)',
  NOT EXISTS ((SELECT indexname, indexdef FROM pg_indexes WHERE schemaname = 'public' EXCEPT SELECT * FROM t_idx_after)
              UNION ALL (SELECT * FROM t_idx_after EXCEPT SELECT indexname, indexdef FROM pg_indexes WHERE schemaname = 'public')));

SELECT CASE WHEN bool_and(ok) THEN 'ALL ' || count(*) || ' PASSED'
            ELSE 'FAILED ' || count(*) FILTER (WHERE NOT ok) || ' of ' || count(*) END FROM t_results;
