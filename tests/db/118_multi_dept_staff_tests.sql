-- Multi-department Department worker (owner 2027-01-01 12:15 / 12:18): a dept_staff login with TWO departments
-- (Vicky: Electrical + Trial) transfers Electrical → Trial himself, then (after switching to Trial in the left
-- menu — a screen-only change) accepts it himself. NO MIGRATION: the database never required exactly one
-- department (the rule lived only in the admin-* Edge Functions' userAdmin.js + the form), and every department
-- check already uses "= ANY(my_departments())" / in_dept(). This suite proves that on the schema as it is
-- (built through 118) and that nothing is widened for anyone else.
--   ERP_TEST_DB=erp_test bash tests/db/build_local_db.sh 118
--   su postgres -c "psql -q -d erp_test -f tests/db/118_multi_dept_staff_tests.sql" 2>&1 | grep -E 'FAIL|PASSED|FAILED'
\set ON_ERROR_STOP off
\pset format unaligned
\pset tuples_only on

CREATE TEMP TABLE t_results (name text, ok boolean);
GRANT ALL ON t_results TO PUBLIC;
CREATE OR REPLACE FUNCTION pg_temp.chk(p_name text, p_ok boolean) RETURNS void LANGUAGE plpgsql AS $$
BEGIN INSERT INTO t_results VALUES (p_name, coalesce(p_ok,false));
      RAISE NOTICE '%  %', CASE WHEN coalesce(p_ok,false) THEN 'PASS' ELSE 'FAIL' END, p_name; END $$;
-- run p_sql as p_uid ('' = anon); returns rows changed (or the scalar for a SELECT), -1 on error
CREATE OR REPLACE FUNCTION pg_temp.run(p_uid text, p_sql text, p_select boolean DEFAULT false) RETURNS int LANGUAGE plpgsql AS $$
DECLARE v int;
BEGIN
  PERFORM set_config('request.jwt.claim.sub', p_uid, true);
  PERFORM set_config('request.jwt.claim.role', CASE WHEN p_uid = '' THEN 'anon' ELSE 'authenticated' END, true);
  IF p_uid = '' THEN SET LOCAL ROLE anon; ELSE SET LOCAL ROLE authenticated; END IF;
  BEGIN
    IF p_select THEN EXECUTE p_sql INTO v; ELSE EXECUTE p_sql; GET DIAGNOSTICS v = ROW_COUNT; END IF;
  EXCEPTION WHEN OTHERS THEN v := -1;
  END;
  RESET ROLE; PERFORM set_config('request.jwt.claim.sub', '', true); PERFORM set_config('request.jwt.claim.role', '', true);
  RETURN v;
END $$;
CREATE OR REPLACE FUNCTION pg_temp.sees(p_uid text, p_machine bigint) RETURNS int LANGUAGE sql AS $$
  SELECT pg_temp.run(p_uid, format('SELECT count(*)::int FROM public.machine_log WHERE id = %s', p_machine), true) $$;

\set SA   '''c1220000-0000-0000-0000-000000000001'''
\set VIK  '''c1220000-0000-0000-0000-000000000002'''
\set ELE  '''c1220000-0000-0000-0000-000000000003'''
\set TRI  '''c1220000-0000-0000-0000-000000000004'''
\set MEC  '''c1220000-0000-0000-0000-000000000005'''
\set DIS  '''c1220000-0000-0000-0000-000000000006'''
\set ADM  '''c1220000-0000-0000-0000-000000000007'''
INSERT INTO auth.users (id, email) VALUES (:SA,'sa@t'),(:VIK,'vik@t'),(:ELE,'ele@t'),(:TRI,'tri@t'),(:MEC,'mec@t'),(:DIS,'dis@t'),(:ADM,'adm@t');
UPDATE public.users SET role_key='super_admin', status='active',   departments='{}'            WHERE id=:SA;
UPDATE public.users SET role_key='dept_staff',  status='active',   departments='{Electrical}'  WHERE id=:VIK;   -- one department first
UPDATE public.users SET role_key='dept_staff',  status='active',   departments='{Electrical}'  WHERE id=:ELE;
UPDATE public.users SET role_key='dept_staff',  status='active',   departments='{Trial}'       WHERE id=:TRI;
UPDATE public.users SET role_key='dept_staff',  status='active',   departments='{Mechanical}'  WHERE id=:MEC;
UPDATE public.users SET role_key='dept_staff',  status='disabled', departments='{Electrical,Trial}' WHERE id=:DIS;
UPDATE public.users SET role_key='Admin',       status='active',   departments='{}'            WHERE id=:ADM;

INSERT INTO public.machine_log (id,bom_key,bom_label,serial_no,stage,status,created_date,history,current_department) VALUES
 (1221,'M-10','Kneading','SN-1221','Electrical','active',current_date,'[]','Electrical'),
 (1222,'M-10','Kneading','SN-1222','Trial','active',current_date,'[]','Trial'),
 (1223,'M-10','Kneading','SN-1223','Mechanical','active',current_date,'[]','Mechanical');

-- ── 1. Giving a second department: Super Admin yes; the user himself no; no one-department rule in the DB ──
SELECT pg_temp.chk('no CHECK constraint on users limits the number of departments',
  NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid = 'public.users'::regclass AND contype = 'c' AND pg_get_constraintdef(oid) ~* 'departments'));
SELECT pg_temp.chk('Vicky cannot add Trial to his own login (users_update_guard)',
  pg_temp.run(:VIK, format('UPDATE public.users SET departments = ''{Electrical,Trial}'' WHERE id = %L', :VIK)) <= 0
  AND (SELECT departments FROM public.users WHERE id=:VIK) = '{Electrical}');
SELECT pg_temp.chk('Admin (users.edit) cannot widen by going around: single-dept Trial user cannot add Electrical to himself',
  pg_temp.run(:TRI, format('UPDATE public.users SET departments = ''{Trial,Electrical}'' WHERE id = %L', :TRI)) <= 0);
SELECT pg_temp.chk('Super Admin gives Vicky Electrical + Trial (edit user)',
  pg_temp.run(:SA, format('UPDATE public.users SET departments = ''{Electrical,Trial}'' WHERE id = %L', :VIK)) = 1);
SELECT pg_temp.chk('Vicky''s login now holds Electrical + Trial', (SELECT departments FROM public.users WHERE id=:VIK) = '{Electrical,Trial}');
SELECT pg_temp.chk('my_departments() returns both for Vicky',
  pg_temp.run(:VIK, 'SELECT cardinality(public.my_departments())', true) = 2);

-- ── 2. He sees the machines of both departments (the screen then shows one at a time), nothing else ──
SELECT pg_temp.chk('Vicky sees the Electrical machine', pg_temp.sees(:VIK, 1221) = 1);
SELECT pg_temp.chk('Vicky sees the Trial machine', pg_temp.sees(:VIK, 1222) = 1);
SELECT pg_temp.chk('Vicky does NOT see the Mechanical machine', pg_temp.sees(:VIK, 1223) = 0);
SELECT pg_temp.chk('single-department Electrical worker: Electrical only (unchanged)', pg_temp.sees(:ELE, 1221) = 1 AND pg_temp.sees(:ELE, 1222) = 0);
SELECT pg_temp.chk('disabled two-department login sees nothing', pg_temp.sees(:DIS, 1221) = 0 AND pg_temp.sees(:DIS, 1222) = 0);
SELECT pg_temp.chk('anon sees nothing', pg_temp.sees('', 1221) <= 0);

-- ── 3. Electrical → Trial: he sends it himself ──
SELECT pg_temp.chk('Vicky sends 1221 Electrical → Trial (Finish & Transfer insert)',
  pg_temp.run(:VIK, format($q$INSERT INTO public.handover_events (id,machine_id,bom_key,serial_no,from_department,to_department,sent_by,sent_at,expected_duration_minutes,actual_duration_minutes,status,accept_timeout_minutes,release_required)
    VALUES (12201,1221,'M-10','SN-1221','Electrical','Trial',%L,now(),60,50,'pending',120,false)$q$, :VIK)) = 1);
SELECT pg_temp.chk('Vicky links the pending hand-over on the machine',
  pg_temp.run(:VIK, 'UPDATE public.machine_log SET pending_handover_id = 12201 WHERE id = 1221') = 1);
SELECT pg_temp.chk('Mechanical worker cannot send a Trial hand-over for 1222 (from Trial)',
  pg_temp.run(:MEC, format($q$INSERT INTO public.handover_events (machine_id,bom_key,serial_no,from_department,to_department,sent_by,sent_at,expected_duration_minutes,actual_duration_minutes,status,accept_timeout_minutes,release_required)
    VALUES (1222,'M-10','SN-1222','Trial','Ready',%L,now(),60,50,'pending',120,false)$q$, :MEC)) <= 0);

-- ── 4. ...then accepts it himself into Trial ──
SELECT pg_temp.chk('single-department Mechanical worker cannot accept the Trial hand-over',
  pg_temp.run(:MEC, format($q$UPDATE public.handover_events SET status='accepted', accepted_by=%L, accepted_at=now(), accepted_signature_svg='<svg/>' WHERE id=12201 AND status='pending'$q$, :MEC)) <= 0);
SELECT pg_temp.chk('Vicky accepts 12201 into Trial (signature)',
  pg_temp.run(:VIK, format($q$UPDATE public.handover_events SET status='accepted', accepted_by=%L, accepted_at=now(), accepted_signature_svg='<svg>v</svg>', accepted_by_name='Vicky' WHERE id=12201 AND status='pending'$q$, :VIK)) = 1);
SELECT pg_temp.chk('the database stamps Trial as the accepting department',
  (SELECT status='accepted' AND accepted_in_department='Trial' AND accepted_by=:VIK FROM public.handover_events WHERE id=12201));
SELECT pg_temp.chk('Vicky moves 1221 into Trial (the app''s accept write)',
  pg_temp.run(:VIK, 'UPDATE public.machine_log SET current_department=''Trial'', stage=''Trial'', pending_handover_id=NULL WHERE id = 1221') = 1);
SELECT pg_temp.chk('1221 is in Trial, no hand-over pending',
  (SELECT current_department = 'Trial' AND pending_handover_id IS NULL FROM public.machine_log WHERE id=1221));
SELECT pg_temp.chk('single-department Mechanical worker cannot write the Trial machine 1222',
  pg_temp.run(:MEC, 'UPDATE public.machine_log SET stage = stage WHERE id = 1222') <= 0);
SELECT pg_temp.chk('single-department Trial worker now sees 1221', pg_temp.sees(:TRI, 1221) = 1);

-- ── 5. Same flow refused for the single-department Electrical worker (nothing widened) ──
INSERT INTO public.machine_log (id,bom_key,bom_label,serial_no,stage,status,created_date,history,current_department) VALUES
 (1224,'M-10','Kneading','SN-1224','Electrical','active',current_date,'[]','Electrical');
INSERT INTO public.handover_events (id,machine_id,bom_key,serial_no,from_department,to_department,sent_by,sent_at,expected_duration_minutes,actual_duration_minutes,status,accept_timeout_minutes,release_required)
  VALUES (12204,1224,'M-10','SN-1224','Electrical','Trial',:ELE,now(),60,50,'pending',120,false);
SELECT pg_temp.chk('Electrical-only worker cannot accept his own hand-over into Trial',
  pg_temp.run(:ELE, format($q$UPDATE public.handover_events SET status='accepted', accepted_by=%L, accepted_at=now(), accepted_signature_svg='<svg/>' WHERE id=12204 AND status='pending'$q$, :ELE)) <= 0
  AND (SELECT status FROM public.handover_events WHERE id=12204) = 'pending');
SELECT pg_temp.chk('disabled two-department login cannot accept', 
  pg_temp.run(:DIS, format($q$UPDATE public.handover_events SET status='accepted', accepted_by=%L, accepted_at=now(), accepted_signature_svg='<svg/>' WHERE id=12204 AND status='pending'$q$, :DIS)) <= 0);
SELECT pg_temp.chk('Vicky (Trial) may accept it too — same rule as any Trial worker',
  pg_temp.run(:VIK, format($q$UPDATE public.handover_events SET status='accepted', accepted_by=%L, accepted_at=now(), accepted_signature_svg='<svg/>' WHERE id=12204 AND status='pending'$q$, :VIK)) = 1);

-- ── 6. Taking a department away shrinks him back ──
SELECT pg_temp.chk('Super Admin removes Trial again', pg_temp.run(:SA, format('UPDATE public.users SET departments = ''{Electrical}'' WHERE id = %L', :VIK)) = 1);
SELECT pg_temp.chk('after removal Vicky no longer sees a Trial machine he never touched', pg_temp.sees(:VIK, 1222) = 0);
SELECT pg_temp.chk('after removal Vicky cannot write a Trial machine', pg_temp.run(:VIK, 'UPDATE public.machine_log SET stage = stage WHERE id = 1222') <= 0);

SELECT CASE WHEN count(*) FILTER (WHERE NOT ok) = 0 THEN format('ALL %s PASSED', count(*)) ELSE format('%s FAILED of %s', count(*) FILTER (WHERE NOT ok), count(*)) END FROM t_results;
