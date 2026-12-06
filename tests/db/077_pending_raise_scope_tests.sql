-- Tests for migration 077 (pending_handover_items_insert_outward limited to the caller's departments).
-- Run from the repo root against a fresh build through 077:
--   bash tests/db/build_local_db.sh 077
--   su postgres -c "psql -q -d erp_test -f tests/db/077_pending_raise_scope_tests.sql" 2>&1 | grep -E 'FAIL|PASSED|FAILED'
-- Every insert ends in RETURNING id, like the app's .insert().select(), so the
-- SELECT policy on the new row is exercised too.
\set ON_ERROR_STOP off
\pset format unaligned
\pset tuples_only on

CREATE TEMP TABLE t_results (name text, ok boolean);
GRANT ALL ON t_results TO PUBLIC;
CREATE OR REPLACE FUNCTION pg_temp.chk(p_name text, p_ok boolean) RETURNS void LANGUAGE plpgsql AS $$
BEGIN INSERT INTO t_results VALUES (p_name, coalesce(p_ok,false));
      RAISE NOTICE '%  %', CASE WHEN coalesce(p_ok,false) THEN 'PASS' ELSE 'FAIL' END, p_name; END $$;
-- run a statement as a user; returns '00000' on success, else SQLSTATE + message
CREATE OR REPLACE FUNCTION pg_temp.as_user(p_uid text, p_sql text) RETURNS text LANGUAGE plpgsql AS $$
DECLARE v text;
BEGIN
  PERFORM set_config('request.jwt.claim.sub', p_uid, true);
  PERFORM set_config('request.jwt.claim.role', CASE WHEN p_uid = '' THEN 'anon' ELSE 'authenticated' END, true);
  IF p_uid = '' THEN SET LOCAL ROLE anon; ELSE SET LOCAL ROLE authenticated; END IF;
  BEGIN EXECUTE p_sql; v := '00000';
  EXCEPTION WHEN OTHERS THEN v := SQLSTATE || ' ' || SQLERRM; END;
  RESET ROLE; PERFORM set_config('request.jwt.claim.sub', '', true); PERFORM set_config('request.jwt.claim.role', '', true);
  RETURN v;
END $$;
-- insert one pending job as p_uid (raised_by = p_raised_by) and report the outcome
CREATE OR REPLACE FUNCTION pg_temp.raise(p_uid text, p_machine bigint, p_raised_in text, p_assigned text,
  p_kind text DEFAULT 'fault', p_source text DEFAULT NULL, p_handover bigint DEFAULT NULL, p_raised_by text DEFAULT NULL)
RETURNS text LANGUAGE plpgsql AS $$
BEGIN
  RETURN pg_temp.as_user(p_uid, format(
    'INSERT INTO public.pending_handover_items (machine_id, raised_by, description, kind, raised_in_department, assigned_department, source, raised_in_handover_id)
     VALUES (%s, %L, %L, %L, %L, %L, %L, %s) RETURNING id',
    p_machine, COALESCE(p_raised_by, NULLIF(p_uid, '')), 't077', p_kind, p_raised_in, p_assigned, p_source,
    COALESCE(p_handover::text, 'NULL')));
END $$;
CREATE OR REPLACE FUNCTION pg_temp.ok(v text) RETURNS boolean LANGUAGE sql AS $$ SELECT v = '00000' $$;
CREATE OR REPLACE FUNCTION pg_temp.denied(v text) RETURNS boolean LANGUAGE sql AS $$ SELECT v LIKE '42501%' $$;

\set SA  '''b0000000-0000-0000-0000-000000000001'''
\set ADM '''b0000000-0000-0000-0000-000000000002'''
\set DSA '''b0000000-0000-0000-0000-000000000003'''
\set DSM '''b0000000-0000-0000-0000-000000000004'''
\set PA  '''b0000000-0000-0000-0000-000000000005'''
\set PM  '''b0000000-0000-0000-0000-000000000006'''
\set SM  '''b0000000-0000-0000-0000-000000000007'''
\set PS  '''b0000000-0000-0000-0000-000000000008'''
\set DIS '''b0000000-0000-0000-0000-000000000009'''
\set PH  '''b0000000-0000-0000-0000-00000000000a'''
INSERT INTO auth.users (id, email) VALUES (:SA,'sa@t'),(:ADM,'adm@t'),(:DSA,'dsa@t'),(:DSM,'dsm@t'),(:PA,'pa@t'),
  (:PM,'pm@t'),(:SM,'sm@t'),(:PS,'ps@t'),(:DIS,'dis@t'),(:PH,'ph@t');
UPDATE public.users SET role_key='super_admin',     status='active',   departments='{}'           WHERE id=:SA;
UPDATE public.users SET role_key='Admin',           status='active',   departments='{}'           WHERE id=:ADM;
UPDATE public.users SET role_key='dept_staff',      status='active',   departments='{Assembly}'   WHERE id=:DSA;
UPDATE public.users SET role_key='dept_staff',      status='active',   departments='{Mechanical}' WHERE id=:DSM;
UPDATE public.users SET role_key='Production',      status='active',   departments='{Assembly}'   WHERE id=:PA;
UPDATE public.users SET role_key='Production',      status='active',   departments='{Mechanical}' WHERE id=:PM;
UPDATE public.users SET role_key='Store Manager',   status='active',   departments='{}'           WHERE id=:SM;
UPDATE public.users SET role_key='Production',      status='active',   departments='{Stores}'     WHERE id=:PS;
UPDATE public.users SET role_key='Production',      status='disabled', departments='{Assembly}'   WHERE id=:DIS;
UPDATE public.users SET role_key='Production Head', status='active',   departments='{}'           WHERE id=:PH;

-- 301 Assembly · 302 Mechanical · 303 Assembly, pending hand-over to Mechanical · 304 BOM Issued (fresh from Outward) · 305 Electrical
INSERT INTO public.machine_log (id,bom_key,bom_label,serial_no,stage,status,created_date,history,current_department) VALUES
 (301,'M-77','K','SN-301','Assembly','active',current_date,'[]','Assembly'),
 (302,'M-77','K','SN-302','Mechanical','active',current_date,'[]','Mechanical'),
 (303,'M-77','K','SN-303','Assembly','active',current_date,'[]','Assembly'),
 (304,'M-77','K','SN-304','BOM Issued','active',current_date,'[]','BOM Issued'),
 (305,'M-77','K','SN-305','Electrical','active',current_date,'[]','Electrical');
INSERT INTO public.handover_events (id,machine_id,bom_key,serial_no,from_department,to_department,sent_by,sent_at,expected_duration_minutes,actual_duration_minutes,status,accept_timeout_minutes,release_required)
 VALUES (7701,303,'M-77','SN-303','Assembly','Mechanical',:PA,now(),60,50,'pending',120,false);
UPDATE public.machine_log SET pending_handover_id=7701 WHERE id=303;

-- ── 0. migration shape ─────────────────────────────────────────────────────
SELECT pg_temp.chk('077 policy text uses the new helper and initplan wrappers',
  (SELECT with_check FROM pg_policies WHERE tablename='pending_handover_items' AND policyname='pending_handover_items_insert_outward')
   ~ 'pending_raise_machine_scope\(machine_id\)'
  AND (SELECT with_check FROM pg_policies WHERE tablename='pending_handover_items' AND policyname='pending_handover_items_insert_outward')
   ~ 'SELECT dept_unscoped\(\)');
SELECT pg_temp.chk('helper: anon cannot execute, authenticated can',
  NOT has_function_privilege('anon', 'public.pending_raise_machine_scope(bigint)', 'EXECUTE')
  AND has_function_privilege('authenticated', 'public.pending_raise_machine_scope(bigint)', 'EXECUTE'));
SELECT pg_temp.chk('main insert policy pending_handover_items_insert is unchanged (074 form)',
  regexp_replace((SELECT with_check FROM pg_policies WHERE tablename='pending_handover_items' AND policyname='pending_handover_items_insert'), '\s+', '', 'g')
  = '((raised_by=(SELECTauth.uid()ASuid))AND(SELECThas_permission(''machines''::text,''accept''::text)AShas_permission)ANDmachine_in_scope(machine_id))');

-- ── 1. super admin / Admin: anywhere ───────────────────────────────────────
SELECT pg_temp.chk('super_admin raises on an Electrical machine', pg_temp.ok(pg_temp.raise(:SA, 305, 'Electrical', 'Electrical')));
SELECT pg_temp.chk('super_admin raises a Stores outward job', pg_temp.ok(pg_temp.raise(:SA, 304, 'Stores', 'Stores', 'owed', 'not_issued')));
SELECT pg_temp.chk('Admin raises on an Electrical machine', pg_temp.ok(pg_temp.raise(:ADM, 305, 'Mechanical', 'Electrical')));
SELECT pg_temp.chk('Admin raises a Stores outward job on any machine', pg_temp.ok(pg_temp.raise(:ADM, 302, 'Stores', 'Stores', 'owed', 'bom_outward')));

-- ── 2. Department Staff (no outward.bom — main policy only) ─────────────────
SELECT pg_temp.chk('dept_staff Assembly: Report an issue on own machine 301', pg_temp.ok(pg_temp.raise(:DSA, 301, 'Assembly', 'Electrical')));
SELECT pg_temp.chk('dept_staff Assembly: Finish & Transfer owed job on 303', pg_temp.ok(pg_temp.raise(:DSA, 303, 'Assembly', 'Assembly', 'owed', NULL, 7701)));
SELECT pg_temp.chk('dept_staff Assembly: refused on Electrical machine 305', pg_temp.denied(pg_temp.raise(:DSA, 305, 'Assembly', 'Electrical')));
SELECT pg_temp.chk('dept_staff Assembly: refused on Mechanical machine 302', pg_temp.denied(pg_temp.raise(:DSA, 302, 'Assembly', 'Mechanical')));
SELECT pg_temp.chk('dept_staff Assembly: refused a Stores outward job (no outward.bom)', pg_temp.denied(pg_temp.raise(:DSA, 305, 'Stores', 'Stores', 'owed', 'not_issued')));
SELECT pg_temp.chk('dept_staff Mechanical: Accept raise on 303 being handed to it', pg_temp.ok(pg_temp.raise(:DSM, 303, 'Assembly', 'Assembly', 'fault', NULL, 7701)));
SELECT pg_temp.chk('dept_staff Mechanical: During-Work job on own machine 302', pg_temp.ok(pg_temp.raise(:DSM, 302, 'Mechanical', 'Mechanical', 'owed')));
SELECT pg_temp.chk('dept_staff Mechanical: refused on Assembly machine 301', pg_temp.denied(pg_temp.raise(:DSM, 301, 'Mechanical', 'Assembly')));

-- ── 3. Production (outward.bom holder — the gap) ───────────────────────────
SELECT pg_temp.chk('Production Assembly: issue on own machine 301', pg_temp.ok(pg_temp.raise(:PA, 301, 'Assembly', 'Electrical')));
SELECT pg_temp.chk('Production Assembly: BOM Outward not-issued job on fresh machine 304 (BOM Issued = Assembly)', pg_temp.ok(pg_temp.raise(:PA, 304, 'Stores', 'Stores', 'owed', 'not_issued')));
SELECT pg_temp.chk('Production Assembly: BOM Outward extra item on 304', pg_temp.ok(pg_temp.raise(:PA, 304, 'Stores', 'Stores', 'owed', 'bom_outward')));
SELECT pg_temp.chk('Production Assembly: REFUSED on Mechanical machine 302 (the gap)', pg_temp.denied(pg_temp.raise(:PA, 302, 'Assembly', 'Mechanical')));
SELECT pg_temp.chk('Production Assembly: REFUSED on Electrical 305 even claiming raised_in=Assembly', pg_temp.denied(pg_temp.raise(:PA, 305, 'Assembly', 'Assembly')));
SELECT pg_temp.chk('Production Assembly: REFUSED a Stores-shaped job on Electrical 305 (no Stores rights)', pg_temp.denied(pg_temp.raise(:PA, 305, 'Stores', 'Stores', 'owed', 'not_issued')));
SELECT pg_temp.chk('Production Assembly: refused raising as someone else', pg_temp.denied(pg_temp.raise(:PA, 301, 'Assembly', 'Assembly', 'fault', NULL, NULL, 'b0000000-0000-0000-0000-000000000006')));
SELECT pg_temp.chk('Production Mechanical: Accept raise on 303 being handed to it', pg_temp.ok(pg_temp.raise(:PM, 303, 'Assembly', 'Assembly', 'fault', NULL, 7701)));
SELECT pg_temp.chk('Production Mechanical: issue on own machine 302', pg_temp.ok(pg_temp.raise(:PM, 302, 'Mechanical', 'Electrical')));
SELECT pg_temp.chk('Production Mechanical: REFUSED on Assembly machine 301', pg_temp.denied(pg_temp.raise(:PM, 301, 'Mechanical', 'Assembly')));
SELECT pg_temp.chk('Production Mechanical: REFUSED on Electrical machine 305', pg_temp.denied(pg_temp.raise(:PM, 305, 'Mechanical', 'Electrical')));
SELECT pg_temp.chk('Production Mechanical: REFUSED a Stores job on fresh Assembly machine 304', pg_temp.denied(pg_temp.raise(:PM, 304, 'Stores', 'Stores', 'owed', 'not_issued')));
SELECT pg_temp.chk('Production with Stores department: REFUSED a fault on Electrical 305', pg_temp.denied(pg_temp.raise(:PS, 305, 'Electrical', 'Electrical')));
SELECT pg_temp.chk('Production with Stores department: Stores outward job on any machine (R crate)', pg_temp.ok(pg_temp.raise(:PS, 305, 'Stores', 'Stores', 'owed', 'not_issued')));

-- Unchanged main-policy rule (machine_in_scope): once a job on a machine is assigned to a
-- department, that department may raise further jobs on it (it was called back to the machine).
SELECT pg_temp.chk('main policy unchanged: Mechanical called back to 301 may raise there',
  pg_temp.ok(pg_temp.raise(:SA, 301, 'Assembly', 'Mechanical')) AND pg_temp.ok(pg_temp.raise(:DSM, 301, 'Mechanical', 'Mechanical')));

-- ── 4. Store Manager (outward.bom + inward.submit, no department) ───────────
SELECT pg_temp.chk('Store Manager: BOM Outward not-issued job on any machine', pg_temp.ok(pg_temp.raise(:SM, 305, 'Stores', 'Stores', 'owed', 'not_issued')));
SELECT pg_temp.chk('Store Manager: BOM Outward extra item on fresh machine 304', pg_temp.ok(pg_temp.raise(:SM, 304, 'Stores', 'Stores', 'owed', 'bom_outward')));
SELECT pg_temp.chk('Store Manager: REFUSED a fault for Electrical on 305', pg_temp.denied(pg_temp.raise(:SM, 305, 'Electrical', 'Electrical')));
SELECT pg_temp.chk('Store Manager: REFUSED a Stores job assigned to Mechanical', pg_temp.denied(pg_temp.raise(:SM, 305, 'Stores', 'Mechanical', 'owed', 'not_issued')));
SELECT pg_temp.chk('Store Manager: REFUSED a Stores job without an Outward source', pg_temp.denied(pg_temp.raise(:SM, 305, 'Stores', 'Stores', 'owed', NULL)));
SELECT pg_temp.chk('Store Manager: REFUSED a Stores job of kind fault', pg_temp.denied(pg_temp.raise(:SM, 305, 'Stores', 'Stores', 'fault', 'not_issued')));
SELECT pg_temp.chk('Store Manager: REFUSED a Stores job tied to a hand-over', pg_temp.denied(pg_temp.raise(:SM, 303, 'Stores', 'Stores', 'owed', 'not_issued', 7701)));

-- ── 5. Production Head, disabled user, anon ────────────────────────────────
SELECT pg_temp.chk('Production Head (no accept, no outward.bom): refused', pg_temp.denied(pg_temp.raise(:PH, 301, 'Assembly', 'Assembly')));
SELECT pg_temp.chk('disabled Production user: refused on own-department machine', pg_temp.denied(pg_temp.raise(:DIS, 301, 'Assembly', 'Assembly')));
SELECT pg_temp.chk('disabled Production user: refused a Stores outward job', pg_temp.denied(pg_temp.raise(:DIS, 304, 'Stores', 'Stores', 'owed', 'not_issued')));
SELECT pg_temp.chk('anon: refused', NOT pg_temp.ok(pg_temp.raise('', 301, 'Assembly', 'Assembly', 'fault', NULL, NULL, 'b0000000-0000-0000-0000-000000000005')));

-- ── 6. guard, idempotency, rollback ────────────────────────────────────────
\i supabase/migrations/077_pending_raise_scope.sql
SELECT pg_temp.chk('077 re-runs cleanly (idempotent) and still refuses the gap', pg_temp.denied(pg_temp.raise(:PA, 302, 'Assembly', 'Mechanical')));

ALTER POLICY pending_handover_items_insert_outward ON public.pending_handover_items WITH CHECK (raised_by = auth.uid());
\i supabase/migrations/077_pending_raise_scope.sql
SELECT pg_temp.chk('guard: 077 aborts on an unexpected policy form and leaves it untouched',
  regexp_replace((SELECT with_check FROM pg_policies WHERE tablename='pending_handover_items' AND policyname='pending_handover_items_insert_outward'), '\s+', '', 'g')
  = '(raised_by=auth.uid())');

\i supabase/migrations/077_pending_raise_scope_rollback.sql
SELECT pg_temp.chk('rollback restores the 074 form (gap re-opens: Production Assembly may raise on 302)',
  pg_temp.ok(pg_temp.raise(:PA, 302, 'Assembly', 'Mechanical'))
  AND NOT EXISTS (SELECT 1 FROM pg_proc WHERE proname = 'pending_raise_machine_scope'));
\i supabase/migrations/077_pending_raise_scope.sql
SELECT pg_temp.chk('077 applies on top of the 074 form after rollback', pg_temp.denied(pg_temp.raise(:PA, 302, 'Assembly', 'Mechanical')));

SELECT CASE WHEN count(*) FILTER (WHERE NOT ok) = 0 THEN 'PASSED ' ELSE 'FAILED ' END || count(*) FILTER (WHERE ok) || '/' || count(*) FROM t_results;
