-- Tests for migration 098 (FK / hot-filter indexes + RLS InitPlan wrap).
-- Run against a database built with 001..096 (this file applies 098 itself, so it can
-- record every policy's result BEFORE and AFTER and prove nothing changed in meaning):
--   bash tests/db/build_local_db.sh 096
--   su postgres -c "psql -q -d erp_test -f tests/db/098_db_perf_indexes_tests.sql" 2>&1 | grep -E 'FAIL|PASSED|FAILED'
-- Without 098 the index / FK-coverage / wrapped-form checks FAIL.
\set ON_ERROR_STOP off
\pset format unaligned
\pset tuples_only on
CREATE TEMP TABLE t_results (name text, ok boolean);
GRANT ALL ON t_results TO PUBLIC;
CREATE OR REPLACE FUNCTION pg_temp.chk(p_name text, p_ok boolean) RETURNS void LANGUAGE plpgsql AS $$
BEGIN INSERT INTO t_results VALUES (p_name, coalesce(p_ok,false));
      RAISE NOTICE '%  %', CASE WHEN coalesce(p_ok,false) THEN 'PASS' ELSE 'FAIL' END, p_name; END $$;
-- Runs p_sql as an API caller (anon when p_uid = ''), returns the text result or the error.
-- Writes are always rolled back (the block raises after the statement and reports the row count).
CREATE OR REPLACE FUNCTION pg_temp.q_user(p_uid text, p_sql text, p_write boolean DEFAULT false) RETURNS text LANGUAGE plpgsql AS $$
DECLARE v text; n bigint;
BEGIN
  PERFORM set_config('request.jwt.claim.sub', p_uid, true);
  PERFORM set_config('request.jwt.claim.role', CASE WHEN p_uid = '' THEN 'anon' ELSE 'authenticated' END, true);
  IF p_uid = '' THEN SET LOCAL ROLE anon; ELSE SET LOCAL ROLE authenticated; END IF;
  BEGIN
    IF p_write THEN
      EXECUTE p_sql; GET DIAGNOSTICS n = ROW_COUNT;
      RAISE EXCEPTION USING ERRCODE = 'P0098', MESSAGE = 'rows=' || n;
    ELSE
      EXECUTE p_sql INTO v;
    END IF;
  EXCEPTION WHEN OTHERS THEN
    v := CASE WHEN SQLSTATE = 'P0098' THEN SQLERRM ELSE 'ERR ' || SQLSTATE END;
  END;
  RESET ROLE; PERFORM set_config('request.jwt.claim.sub', '', true); PERFORM set_config('request.jwt.claim.role', '', true);
  RETURN v;
END $$;

\set SA    '''e0000000-0000-0000-0000-000000000001'''
\set ADM   '''e0000000-0000-0000-0000-000000000002'''
\set STORE '''e0000000-0000-0000-0000-000000000003'''
\set PM    '''e0000000-0000-0000-0000-000000000004'''
\set PRD   '''e0000000-0000-0000-0000-000000000005'''
\set DEPT  '''e0000000-0000-0000-0000-000000000006'''
\set OFF   '''e0000000-0000-0000-0000-000000000010'''
INSERT INTO auth.users (id, email) VALUES (:SA,'sa@t'),(:ADM,'adm@t'),(:STORE,'st@t'),(:PM,'pm@t'),(:PRD,'prd@t'),(:DEPT,'dept@t'),(:OFF,'off@t');
UPDATE public.users SET role_key='super_admin',      status='active',   departments='{}'           WHERE id=:SA;
UPDATE public.users SET role_key='Admin',            status='active',   departments='{}'           WHERE id=:ADM;
UPDATE public.users SET role_key='Store Manager',    status='active',   departments='{}'           WHERE id=:STORE;
UPDATE public.users SET role_key='Purchase Manager', status='active',   departments='{}'           WHERE id=:PM;
UPDATE public.users SET role_key='Production',       status='active',   departments='{Mechanical}' WHERE id=:PRD;
UPDATE public.users SET role_key='dept_staff',       status='active',   departments='{Mechanical}' WHERE id=:DEPT;
UPDATE public.users SET role_key='Admin',            status='disabled', departments='{}'           WHERE id=:OFF;
INSERT INTO public.settings (key, value) VALUES ('t098_probe', '{}'::jsonb) ON CONFLICT (key) DO NOTHING;

CREATE TEMP TABLE t_callers (uid text);
INSERT INTO t_callers VALUES (:SA),(:ADM),(:STORE),(:PM),(:PRD),(:DEPT),(:OFF),('');
GRANT ALL ON t_callers TO PUBLIC;

-- The 29 policies 098 rewrites.
CREATE TEMP TABLE t_target (tbl text, pol text);
INSERT INTO t_target VALUES
 ('audit_log','audit_insert'),('follow_ups','fu_delete'),('follow_ups','fu_insert'),('follow_ups','fu_select'),
 ('follow_ups','fu_update'),('inward_log','inward_insert'),('inward_log','inward_select'),
 ('item_history','item_history_insert'),('item_history','item_history_select'),('items','items_delete'),
 ('items','items_insert'),('items','items_select'),('items','items_update'),('purchase_orders','pos_delete'),
 ('purchase_orders','pos_insert'),('purchase_orders','pos_update'),('roles','roles_delete'),('roles','roles_insert'),
 ('roles','roles_select'),('roles','roles_update'),('settings','settings_select'),('settings','settings_update'),
 ('settings','settings_upsert'),('stock_movements','stock_movements_select'),('users','users_delete'),
 ('users','users_insert'),('vendors','vendors_delete'),('vendors','vendors_insert'),('vendors','vendors_update');
GRANT ALL ON t_target TO PUBLIC;

-- Evaluate every clause of every target policy for every caller; real RLS probes on top.
CREATE OR REPLACE FUNCTION pg_temp.snapshot(p_phase text) RETURNS void LANGUAGE plpgsql AS $$
DECLARE r record; c record; expr text; sql text; i int;
BEGIN
  FOR r IN SELECT p.tablename, p.policyname, p.qual, p.with_check FROM pg_policies p
           JOIN t_target t ON t.tbl = p.tablename AND t.pol = p.policyname WHERE p.schemaname = 'public' LOOP
    FOR c IN SELECT uid FROM t_callers LOOP
      FOR i IN 1..2 LOOP
        expr := CASE i WHEN 1 THEN r.qual ELSE r.with_check END;
        CONTINUE WHEN expr IS NULL;
        sql := CASE WHEN r.tablename = 'roles'   -- roles_delete reads the row column is_system
                    THEN format('SELECT coalesce(string_agg((%s)::text, %L ORDER BY key), %L) FROM public.roles', expr, ',', '-')
                    ELSE format('SELECT (%s)::text', expr) END;
        INSERT INTO t_snap VALUES (p_phase, r.tablename || '.' || r.policyname || ' / ' || CASE i WHEN 1 THEN 'using' ELSE 'check' END || ' / ' || c.uid,
                                   pg_temp.q_user(c.uid, sql));
      END LOOP;
    END LOOP;
  END LOOP;
  -- Real RLS on the tables (reads and rolled-back writes).
  FOR c IN SELECT uid FROM t_callers LOOP
    INSERT INTO t_snap VALUES
     (p_phase, 'rls roles count / '    || c.uid, pg_temp.q_user(c.uid, 'SELECT count(*)::text FROM public.roles')),
     (p_phase, 'rls settings count / ' || c.uid, pg_temp.q_user(c.uid, 'SELECT count(*)::text FROM public.settings')),
     (p_phase, 'rls users count / '    || c.uid, pg_temp.q_user(c.uid, 'SELECT count(*)::text FROM public.users')),
     (p_phase, 'rls roles insert / '   || c.uid, pg_temp.q_user(c.uid,
        $q$INSERT INTO public.roles (key, label, is_system) VALUES ('t098_role', 't098', false)$q$, true)),
     (p_phase, 'rls settings update / '|| c.uid, pg_temp.q_user(c.uid,
        $q$UPDATE public.settings SET value = '{"x":1}'::jsonb WHERE key = 't098_probe'$q$, true));
  END LOOP;
END $$;
CREATE OR REPLACE FUNCTION pg_temp.explain_lines(p_sql text) RETURNS SETOF text LANGUAGE plpgsql AS $$
DECLARE r text;
BEGIN FOR r IN EXECUTE 'EXPLAIN ' || p_sql LOOP RETURN NEXT r; END LOOP; END $$;
CREATE TEMP TABLE t_snap (phase text, k text, v text);
GRANT ALL ON t_snap TO PUBLIC;
CREATE TEMP TABLE t_pol_before AS SELECT tablename, policyname, cmd, roles, permissive, qual, with_check FROM pg_policies WHERE schemaname = 'public';

SELECT pg_temp.snapshot('before');

-- ---- apply 098 -------------------------------------------------------------
\o /dev/null
\i supabase/migrations/098_db_perf_indexes.sql
\o
SELECT pg_temp.snapshot('after');
CREATE TEMP TABLE t_pol_after AS SELECT tablename, policyname, cmd, roles, permissive, qual, with_check FROM pg_policies WHERE schemaname = 'public';

-- 1. Section A: indexes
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

-- 2. Section B: meaning is identical for every caller
SELECT pg_temp.chk('same number of policy-clause / RLS probes before and after',
  (SELECT count(*) FROM t_snap WHERE phase = 'before') = (SELECT count(*) FROM t_snap WHERE phase = 'after')
  AND (SELECT count(*) FROM t_snap WHERE phase = 'before') > 29 * 8);
SELECT pg_temp.chk('every RLS read/write probe gives the same result after 098 (8 callers incl. disabled + anon)',
  NOT EXISTS (SELECT 1 FROM t_snap b JOIN t_snap a ON a.k = b.k AND a.phase = 'after'
              WHERE b.phase = 'before' AND b.k LIKE 'rls %' AND a.v IS DISTINCT FROM b.v));
SELECT pg_temp.chk('every rewritten clause evaluates to the same value as before, per caller',
  NOT EXISTS (SELECT 1 FROM (SELECT * FROM t_snap WHERE phase = 'before') b
                       FULL JOIN (SELECT * FROM t_snap WHERE phase = 'after') a USING (k)
              WHERE k NOT LIKE 'rls %' AND a.v IS DISTINCT FROM b.v)
  AND NOT EXISTS (SELECT 1 FROM t_snap WHERE k NOT LIKE 'rls %' AND v LIKE 'ERR%'));
SELECT pg_temp.chk('sanity: probes really differ by caller (super admin vs disabled vs anon)',
  (SELECT v FROM t_snap WHERE phase = 'after' AND k = 'rls settings count / ' || :SA) = (SELECT count(*)::text FROM public.settings)
  AND (SELECT v FROM t_snap WHERE phase = 'after' AND k = 'rls settings count / ' || :ADM) = '0'
  AND (SELECT v FROM t_snap WHERE phase = 'after' AND k = 'rls roles count / ' || :OFF) = '0'
  AND (SELECT v FROM t_snap WHERE phase = 'after' AND k = 'rls roles insert / ' || :SA) = 'rows=1'
  AND (SELECT v FROM t_snap WHERE phase = 'after' AND k = 'rls roles insert / ' || :ADM) = 'ERR 42501');

-- 3. Section B: form of the rewrite
SELECT pg_temp.chk('all 29 target policies now call the helpers only as (select helper())',
  (SELECT count(*) FROM t_pol_after p JOIN t_target t ON t.tbl = p.tablename AND t.pol = p.policyname
    WHERE regexp_replace(coalesce(qual,'') || ' ' || coalesce(with_check,''), 'SELECT (is_active_user|is_super_admin|has_permission)\(', '', 'g')
            !~ '(is_active_user|is_super_admin|has_permission)\('
      AND (coalesce(qual,'') || ' ' || coalesce(with_check,'')) ~ 'SELECT (is_active_user|is_super_admin|has_permission)\(') = 29);
SELECT pg_temp.chk('command, roles (TO ...), permissive flag and NULL/NOT NULL clauses of the 29 unchanged',
  NOT EXISTS (SELECT 1 FROM t_pol_before b JOIN t_target t ON t.tbl = b.tablename AND t.pol = b.policyname
              JOIN t_pol_after a USING (tablename, policyname)
              WHERE a.cmd <> b.cmd OR a.roles <> b.roles OR a.permissive <> b.permissive
                 OR (a.qual IS NULL) <> (b.qual IS NULL) OR (a.with_check IS NULL) <> (b.with_check IS NULL)));
SELECT pg_temp.chk('every OTHER policy (incl. all Machine Tracker / Pending Jobs / BOM / outward tables) is byte-for-byte unchanged',
  NOT EXISTS (
    (SELECT * FROM t_pol_before b WHERE NOT EXISTS (SELECT 1 FROM t_target t WHERE t.tbl = b.tablename AND t.pol = b.policyname)
     EXCEPT SELECT * FROM t_pol_after)
    UNION ALL
    (SELECT * FROM t_pol_after a WHERE NOT EXISTS (SELECT 1 FROM t_target t WHERE t.tbl = a.tablename AND t.pol = a.policyname)
     EXCEPT SELECT * FROM t_pol_before)));
SELECT pg_temp.chk('no policy added or removed',
  (SELECT count(*) FROM t_pol_before) = (SELECT count(*) FROM t_pol_after));
SELECT pg_temp.chk('locked tables: no policy on machine_log / handover_events / pending_handover_items changed',
  NOT EXISTS (SELECT * FROM t_pol_before WHERE tablename IN ('machine_log','handover_events','pending_handover_items')
              EXCEPT SELECT * FROM t_pol_after));
SELECT pg_temp.chk('RLS still enabled on all 11 target tables',
  (SELECT bool_and(relrowsecurity) FROM pg_class WHERE oid IN (
    'public.audit_log'::regclass,'public.follow_ups'::regclass,'public.inward_log'::regclass,'public.item_history'::regclass,
    'public.items'::regclass,'public.purchase_orders'::regclass,'public.roles'::regclass,'public.settings'::regclass,
    'public.stock_movements'::regclass,'public.users'::regclass,'public.vendors'::regclass)));

-- 4. Re-run is a no-op
\o /dev/null
\i supabase/migrations/098_db_perf_indexes.sql
\o
SELECT pg_temp.chk('re-running 098 changes no policy',
  NOT EXISTS ((SELECT tablename, policyname, cmd, roles, permissive, qual, with_check FROM pg_policies WHERE schemaname='public'
               EXCEPT SELECT * FROM t_pol_after)
              UNION ALL (SELECT * FROM t_pol_after EXCEPT
               SELECT tablename, policyname, cmd, roles, permissive, qual, with_check FROM pg_policies WHERE schemaname='public')));

-- 5. Drift guard: a policy whose text is not the expected pre-098 text stops the migration
BEGIN;
ALTER POLICY fu_select ON public.follow_ups USING (public.is_super_admin());
\o /dev/null
\i supabase/migrations/098_db_perf_indexes.sql
\o
\set guard_msg :LAST_ERROR_MESSAGE
ROLLBACK;
SELECT pg_temp.chk('drifted policy text makes 098 stop with an error instead of rewriting it',
  :'guard_msg' LIKE '098: policy follow_ups.fu_select text differs%');
SELECT pg_temp.chk('after the refused run, fu_select is still the 098 form',
  (SELECT qual FROM pg_policies WHERE tablename='follow_ups' AND policyname='fu_select') = '( SELECT is_active_user() AS is_active_user)');

SELECT CASE WHEN bool_and(ok) THEN 'ALL ' || count(*) || ' PASSED'
            ELSE 'FAILED ' || count(*) FILTER (WHERE NOT ok) || ' of ' || count(*) END FROM t_results;
