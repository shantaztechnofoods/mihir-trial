-- Tests for migrations 092 (Store Manager pages = DEFAULT_ROLES: no Machine Tracker,
-- Reports added) and 093 (Admin row gets outward.delete + machines.release).
-- Run against erp_test built with 001..093:
--   bash tests/db/build_local_db.sh 093
--   su postgres -c "psql -q -d erp_test -f tests/db/092_093_role_align_tests.sql" 2>&1 | grep -E 'FAIL|PASSED|FAILED'
-- Against a build without 092/093 the role checks FAIL (the rows still hold the old values).
-- Also checks: no other role row changed, nothing widened for Store Manager / Production /
-- Purchase Manager / dept_staff, a disabled Admin still gets false, anon gets false.
\set ON_ERROR_STOP off
\pset format unaligned
\pset tuples_only on
CREATE TEMP TABLE t_results (name text, ok boolean);
GRANT ALL ON t_results TO PUBLIC;
CREATE OR REPLACE FUNCTION pg_temp.chk(p_name text, p_ok boolean) RETURNS void LANGUAGE plpgsql AS $$
BEGIN INSERT INTO t_results VALUES (p_name, coalesce(p_ok,false));
      RAISE NOTICE '%  %', CASE WHEN coalesce(p_ok,false) THEN 'PASS' ELSE 'FAIL' END, p_name; END $$;
CREATE OR REPLACE FUNCTION pg_temp.q_user(p_uid text, p_sql text) RETURNS text LANGUAGE plpgsql AS $$
DECLARE v text;
BEGIN
  PERFORM set_config('request.jwt.claim.sub', p_uid, true);
  PERFORM set_config('request.jwt.claim.role', CASE WHEN p_uid = '' THEN 'anon' ELSE 'authenticated' END, true);
  IF p_uid = '' THEN SET LOCAL ROLE anon; ELSE SET LOCAL ROLE authenticated; END IF;
  BEGIN EXECUTE p_sql INTO v; EXCEPTION WHEN OTHERS THEN v := 'ERR ' || SQLSTATE || ' ' || SQLERRM; END;
  RESET ROLE; PERFORM set_config('request.jwt.claim.sub', '', true); PERFORM set_config('request.jwt.claim.role', '', true);
  RETURN v;
END $$;

\set ADM   '''e0000000-0000-0000-0000-000000000002'''
\set STORE '''e0000000-0000-0000-0000-000000000003'''
\set PM    '''e0000000-0000-0000-0000-000000000004'''
\set PRD   '''e0000000-0000-0000-0000-000000000005'''
\set DEPT  '''e0000000-0000-0000-0000-000000000006'''
\set OFF   '''e0000000-0000-0000-0000-000000000010'''
INSERT INTO auth.users (id, email) VALUES (:ADM,'adm@t'),(:STORE,'st@t'),(:PM,'pm@t'),(:PRD,'prd@t'),(:DEPT,'dept@t'),(:OFF,'off@t');
UPDATE public.users SET role_key='Admin',            status='active',   departments='{}'           WHERE id=:ADM;
UPDATE public.users SET role_key='Store Manager',    status='active',   departments='{}'           WHERE id=:STORE;
UPDATE public.users SET role_key='Purchase Manager', status='active',   departments='{}'           WHERE id=:PM;
UPDATE public.users SET role_key='Production',       status='active',   departments='{Mechanical}' WHERE id=:PRD;
UPDATE public.users SET role_key='dept_staff',       status='active',   departments='{Mechanical}' WHERE id=:DEPT;
UPDATE public.users SET role_key='Admin',            status='disabled', departments='{}'           WHERE id=:OFF;

-- 092 — Store Manager pages
SELECT pg_temp.chk('092: Store Manager pages = DEFAULT_ROLES (no machines, reports added, order kept)',
  (SELECT pages FROM public.roles WHERE key='Store Manager')
    = '["dashboard","inventory","inward","outward","pending","history","reports"]'::jsonb);
SELECT pg_temp.chk('092: Store Manager can no longer view the Machine Tracker page',
  pg_temp.q_user(:STORE, $q$SELECT public.can_view_page('machines')::text$q$) = 'false');
SELECT pg_temp.chk('092: Store Manager can view Reports',
  pg_temp.q_user(:STORE, $q$SELECT public.can_view_page('reports')::text$q$) = 'true');
SELECT pg_temp.chk('092: Store Manager actions unchanged (outward bom/manual, no delete, no editBOM)',
  (SELECT actions->'outward' FROM public.roles WHERE key='Store Manager') = '{"bom":true,"manual":true,"editBOM":false}'::jsonb);
SELECT pg_temp.chk('092: Store Manager still issues BOM (outward.bom)',
  pg_temp.q_user(:STORE, $q$SELECT public.has_permission('outward','bom')::text$q$) = 'true');

-- 093 — Admin row
SELECT pg_temp.chk('093: Admin has outward.delete (Remove From Rack)',
  pg_temp.q_user(:ADM, $q$SELECT public.has_permission('outward','delete')::text$q$) = 'true');
SELECT pg_temp.chk('093: Admin has machines.release',
  pg_temp.q_user(:ADM, $q$SELECT public.has_permission('machines','release')::text$q$) = 'true');
SELECT pg_temp.chk('093: Admin keeps its other outward / machines keys',
  (SELECT actions->'outward' FROM public.roles WHERE key='Admin') = '{"bom":true,"manual":true,"editBOM":true,"delete":true}'::jsonb
  AND (SELECT actions->'machines' FROM public.roles WHERE key='Admin')
      = '{"accept":true,"configDept":true,"updateStage":true,"finishTransfer":true,"release":true}'::jsonb);
SELECT pg_temp.chk('093: Admin pages unchanged',
  (SELECT pages FROM public.roles WHERE key='Admin')
    = '["dashboard","inventory","inward","outward","pending","pipeline","machines","vendors","analytics","ai","history","audit","settings","users","roles"]'::jsonb);
SELECT pg_temp.chk('093: a disabled Admin still gets no outward.delete',
  pg_temp.q_user(:OFF, $q$SELECT public.has_permission('outward','delete')::text$q$) = 'false');
SELECT pg_temp.chk('nothing widened: Store Manager / Purchase Manager / Production / dept_staff have no outward.delete',
  pg_temp.q_user(:STORE, $q$SELECT public.has_permission('outward','delete')::text$q$) = 'false'
  AND pg_temp.q_user(:PM,  $q$SELECT public.has_permission('outward','delete')::text$q$) = 'false'
  AND pg_temp.q_user(:PRD, $q$SELECT public.has_permission('outward','delete')::text$q$) = 'false'
  AND pg_temp.q_user(:DEPT,$q$SELECT public.has_permission('outward','delete')::text$q$) = 'false');
SELECT pg_temp.chk('anon gets no outward.delete',
  coalesce(pg_temp.q_user('', $q$SELECT public.has_permission('outward','delete')::text$q$), '') <> 'true');
SELECT pg_temp.chk('Production / dept_staff pages untouched (machines only)',
  (SELECT pages FROM public.roles WHERE key='Production') = '["machines"]'::jsonb
  AND (SELECT pages FROM public.roles WHERE key='dept_staff') = '["machines"]'::jsonb);

SELECT CASE WHEN bool_and(ok) THEN 'ALL ' || count(*) || ' PASSED' ELSE 'FAILED ' || count(*) FILTER (WHERE NOT ok) || '/' || count(*) END FROM t_results;
