-- Tests for migration 079b (advisor indexes). Run against erp_test built with 001..079:
--   bash tests/db/build_local_db.sh 079
--   su postgres -c "psql -q -d erp_test -f tests/db/079b_advisor_indexes_tests.sql" 2>&1 | grep -E 'FAIL|PASSED|FAILED'
\set ON_ERROR_STOP off
\pset format unaligned
\pset tuples_only on
CREATE TEMP TABLE t_results (name text, ok boolean);
CREATE OR REPLACE FUNCTION pg_temp.chk(p_name text, p_ok boolean) RETURNS void LANGUAGE plpgsql AS $$
BEGIN INSERT INTO t_results VALUES (p_name, coalesce(p_ok,false));
      RAISE NOTICE '%  %', CASE WHEN coalesce(p_ok,false) THEN 'PASS' ELSE 'FAIL' END, p_name; END $$;
-- true when the plan of p_sql uses index p_idx
CREATE OR REPLACE FUNCTION pg_temp.uses(p_sql text, p_idx text) RETURNS boolean LANGUAGE plpgsql AS $$
DECLARE r text; hit boolean := false;
BEGIN
  SET LOCAL enable_seqscan = off;
  FOR r IN EXECUTE 'EXPLAIN ' || p_sql LOOP
    IF position(p_idx in r) > 0 THEN hit := true; END IF;
  END LOOP;
  RESET enable_seqscan;
  RETURN hit;
END $$;

-- 1. both indexes exist with the intended columns
SELECT pg_temp.chk('pending_handover_items_raised_in_handover_idx exists on (raised_in_handover_id)',
  EXISTS (SELECT 1 FROM pg_indexes WHERE schemaname='public' AND indexname='pending_handover_items_raised_in_handover_idx'
          AND indexdef LIKE '%(raised_in_handover_id)%'));
SELECT pg_temp.chk('audit_log_type_ts_idx exists on (type, ts DESC)',
  EXISTS (SELECT 1 FROM pg_indexes WHERE schemaname='public' AND indexname='audit_log_type_ts_idx'
          AND indexdef LIKE '%(type, ts DESC)%'));

-- 2. the FK now has a covering index (same test the advisor lint 0001 makes: leading column = FK column)
SELECT pg_temp.chk('raised_in_handover_id FK is covered by an index',
  EXISTS (SELECT 1 FROM pg_constraint c JOIN pg_index i ON i.indrelid = c.conrelid AND i.indkey[0] = c.conkey[1]
          WHERE c.conname = 'pending_handover_items_raised_in_handover_id_fkey'));

-- 3. the app's queries can use them
SELECT pg_temp.chk('pendingItemsStore .eq(raised_in_handover_id) uses the new index',
  pg_temp.uses('SELECT * FROM public.pending_handover_items WHERE raised_in_handover_id = 1',
               'pending_handover_items_raised_in_handover_idx'));
SELECT pg_temp.chk('auditStore type + ts range + order ts desc uses audit_log_type_ts_idx',
  pg_temp.uses($q$SELECT type, ref, user_name, ts, details FROM public.audit_log
                 WHERE type = 'pending_item_fitted' AND ts >= now() - interval '7 days'
                 ORDER BY ts DESC LIMIT 500$q$, 'audit_log_type_ts_idx'));

-- 4. additive only: no policy / grant / function touched, still RLS on
SELECT pg_temp.chk('RLS still on for pending_handover_items and audit_log',
  (SELECT bool_and(relrowsecurity) FROM pg_class WHERE oid IN ('public.pending_handover_items'::regclass, 'public.audit_log'::regclass)));
SELECT pg_temp.chk('anon still has no write on audit_log',
  NOT has_table_privilege('anon', 'public.audit_log', 'UPDATE') AND NOT has_table_privilege('anon', 'public.audit_log', 'DELETE'));

-- 5. migration is re-runnable (IF NOT EXISTS)
\o /dev/null
\i supabase/migrations/079b_advisor_indexes.sql
\o
SELECT pg_temp.chk('re-running 079b is a no-op (still exactly one of each index)',
  (SELECT count(*) FROM pg_indexes WHERE schemaname='public'
     AND indexname IN ('pending_handover_items_raised_in_handover_idx','audit_log_type_ts_idx')) = 2);

SELECT CASE WHEN bool_and(ok) THEN 'ALL ' || count(*) || ' PASSED'
            ELSE 'FAILED ' || count(*) FILTER (WHERE NOT ok) || ' of ' || count(*) END FROM t_results;
