-- Tests for migration 110: Accept into Ready needs machines.acceptReady (owner 2026-12-15 16:01 IST).
--   bash tests/db/build_local_db.sh 110
--   su postgres -c "psql -q -d erp_test -f tests/db/110_ready_accept_permission_tests.sql" 2>&1 | grep -E "FAIL|PASSED|FAILED"
-- On a build without 110 the dept_staff / Production Ready accepts succeed and those checks fail.
\set ON_ERROR_STOP off
\pset format unaligned
\pset tuples_only on
CREATE TEMP TABLE t_results (name text, ok boolean);
CREATE OR REPLACE FUNCTION pg_temp.chk(p_name text, p_ok boolean) RETURNS void LANGUAGE plpgsql AS $$
BEGIN INSERT INTO t_results VALUES (p_name, coalesce(p_ok,false));
      RAISE NOTICE '%  %', CASE WHEN coalesce(p_ok,false) THEN 'PASS' ELSE 'FAIL' END, p_name; END $$;
CREATE OR REPLACE FUNCTION pg_temp.as_user(p_uid text, p_sql text) RETURNS text LANGUAGE plpgsql AS $$
DECLARE v text;
BEGIN
  PERFORM set_config('request.jwt.claim.sub', p_uid, true);
  PERFORM set_config('request.jwt.claim.role', 'authenticated', true);
  SET LOCAL ROLE authenticated;
  BEGIN EXECUTE p_sql; v := '00000';
  EXCEPTION WHEN OTHERS THEN v := SQLSTATE || ' ' || SQLERRM; END;
  RESET ROLE; PERFORM set_config('request.jwt.claim.sub', '', true); PERFORM set_config('request.jwt.claim.role', '', true);
  RETURN v;
END $$;
CREATE OR REPLACE FUNCTION pg_temp.q_user(p_uid text, p_sql text) RETURNS text LANGUAGE plpgsql AS $$
DECLARE v text;
BEGIN
  PERFORM set_config('request.jwt.claim.sub', p_uid, true);
  PERFORM set_config('request.jwt.claim.role', 'authenticated', true);
  SET LOCAL ROLE authenticated;
  BEGIN EXECUTE p_sql INTO v;
  EXCEPTION WHEN OTHERS THEN v := 'ERR ' || SQLSTATE; END;
  RESET ROLE; PERFORM set_config('request.jwt.claim.sub', '', true); PERFORM set_config('request.jwt.claim.role', '', true);
  RETURN v;
END $$;

\set SA  '''c0000000-0000-0000-0000-000000000001'''
\set ADM '''c0000000-0000-0000-0000-000000000002'''
\set TRI '''c0000000-0000-0000-0000-000000000003'''
\set PRD '''c0000000-0000-0000-0000-000000000004'''
\set MEC '''c0000000-0000-0000-0000-000000000005'''
\set ASM '''c0000000-0000-0000-0000-000000000006'''
\set DIS '''c0000000-0000-0000-0000-000000000007'''
INSERT INTO auth.users (id, email) VALUES (:SA,'sa@t'),(:ADM,'adm@t'),(:TRI,'tri@t'),(:PRD,'prd@t'),(:MEC,'mec@t'),(:ASM,'asm@t'),(:DIS,'dis@t');
UPDATE public.users SET role_key='super_admin', status='active' WHERE id=:SA;
UPDATE public.users SET role_key='Admin',       status='active' WHERE id=:ADM;
UPDATE public.users SET role_key='dept_staff',  status='active', departments='{Trial,Ready}' WHERE id=:TRI;
UPDATE public.users SET role_key='Production',  status='active', departments='{Trial,Ready}' WHERE id=:PRD;
UPDATE public.users SET role_key='dept_staff',  status='active', departments='{Mechanical}' WHERE id=:MEC;
UPDATE public.users SET role_key='dept_staff',  status='active', departments='{Assembly}' WHERE id=:ASM;
UPDATE public.users SET role_key='dept_staff',  status='disabled', departments='{Trial,Ready}' WHERE id=:DIS;

-- Ready hand-overs 711..715 (one per accepter), a Mechanical hand-over 716. Inserted as the table owner
-- (the send path is not what this migration changes).
INSERT INTO public.machine_log (id,bom_key,bom_label,serial_no,stage,status,created_date,history,current_department) VALUES
 (711,'M-10','K','SN-711','Trial','active',current_date,'[]','Trial'),
 (712,'M-10','K','SN-712','Trial','active',current_date,'[]','Trial'),
 (713,'M-10','K','SN-713','Trial','active',current_date,'[]','Trial'),
 (714,'M-10','K','SN-714','Trial','active',current_date,'[]','Trial'),
 (715,'M-10','K','SN-715','Trial','active',current_date,'[]','Trial'),
 (716,'M-10','K','SN-716','Assembly','active',current_date,'[]','Assembly');
INSERT INTO public.handover_events (machine_id,bom_key,serial_no,from_department,to_department,sent_by,sent_at,expected_duration_minutes,actual_duration_minutes,status,accept_timeout_minutes,release_required) VALUES
 (711,'M-10','SN-711','Trial','Ready',:TRI,now(),60,50,'pending',120,false),
 (712,'M-10','SN-712','Trial','Ready',:TRI,now(),60,50,'pending',120,false),
 (713,'M-10','SN-713','Trial','Ready',:TRI,now(),60,50,'pending',120,false),
 (714,'M-10','SN-714','Trial','Ready',:TRI,now(),60,50,'pending',120,false),
 (715,'M-10','SN-715','Trial','Ready',:TRI,now(),60,50,'pending',120,false),
 (716,'M-10','SN-716','Assembly','Mechanical',:ASM,now(),60,50,'pending',120,false);

CREATE OR REPLACE FUNCTION pg_temp.acc(p_uid text, p_mid int) RETURNS text LANGUAGE sql AS $f$
  SELECT pg_temp.q_user(p_uid, format($q$WITH u AS (UPDATE public.handover_events SET status='accepted',accepted_by=%L,accepted_at=now(),accepted_signature_svg='<svg>sig</svg>' WHERE machine_id=%s AND status='pending' RETURNING id) SELECT count(*)::text FROM u$q$, p_uid, p_mid)) $f$;

SELECT pg_temp.chk('Admin role has machines.acceptReady = true', (SELECT (actions->'machines'->>'acceptReady')::boolean FROM public.roles WHERE key='Admin'));
SELECT pg_temp.chk('no other role got acceptReady', (SELECT count(*)=0 FROM public.roles WHERE key<>'Admin' AND (actions->'machines'->>'acceptReady')::boolean));
SELECT pg_temp.chk('dept_staff in Trial/Ready cannot accept into Ready', pg_temp.acc(:TRI, 711) IN ('0','ERR 42501'));
SELECT pg_temp.chk('Production in Trial/Ready cannot accept into Ready', pg_temp.acc(:PRD, 711) IN ('0','ERR 42501'));
SELECT pg_temp.chk('disabled user cannot accept into Ready', pg_temp.acc(:DIS, 711) IN ('0','ERR 42501'));
SELECT pg_temp.chk('Ready hand-over still pending after refusals', (SELECT status='pending' FROM public.handover_events WHERE machine_id=711));
SELECT pg_temp.chk('Admin can accept into Ready', pg_temp.acc(:ADM, 712) = '1');
SELECT pg_temp.chk('Super Admin can accept into Ready', pg_temp.acc(:SA, 713) = '1');
UPDATE public.roles SET actions = jsonb_set(actions, '{machines,acceptReady}', 'true'::jsonb, true) WHERE key='dept_staff';
SELECT pg_temp.chk('owner gives dept_staff Accept into Ready: now allowed', pg_temp.acc(:TRI, 714) = '1');
UPDATE public.roles SET actions = jsonb_set(actions, '{machines}', (actions->'machines') - 'acceptReady') WHERE key='dept_staff';
UPDATE public.users SET overrides='{"actions":{"machines":{"acceptReady":true}}}' WHERE id=:PRD;
SELECT pg_temp.chk('per-user override gives Accept into Ready', pg_temp.acc(:PRD, 715) = '1');
SELECT pg_temp.chk('other department accept unchanged (dept_staff Mechanical)', pg_temp.acc(:MEC, 716) = '1');
SELECT 'FAILED: ' || count(*) FROM t_results WHERE NOT ok;
SELECT 'PASSED: ' || count(*) FROM t_results WHERE ok;
