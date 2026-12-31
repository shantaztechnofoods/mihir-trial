-- Tests for migration 118: Direct Production machine waits in Assembly's "To accept" (owner 2026-12-31 16:56 IST).
--   bash tests/db/build_local_db.sh 118
--   su postgres -c "psql -q -d erp_test -f tests/db/118_direct_issue_handover_tests.sql" 2>&1 | grep -E "FAIL|PASSED|FAILED"
\set ON_ERROR_STOP off
\pset format unaligned
\pset tuples_only on
CREATE TEMP TABLE t_results (name text, ok boolean);
GRANT ALL ON t_results TO authenticated;
CREATE OR REPLACE FUNCTION pg_temp.chk(p_name text, p_ok boolean) RETURNS void LANGUAGE plpgsql AS $$
BEGIN INSERT INTO t_results VALUES (p_name, coalesce(p_ok,false));
      RAISE NOTICE '%  %', CASE WHEN coalesce(p_ok,false) THEN 'PASS' ELSE 'FAIL' END, p_name; END $$;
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

\set SA  '''d0000000-0000-0000-0000-000000000001'''
\set STO '''d0000000-0000-0000-0000-000000000002'''
\set STO2 '''d0000000-0000-0000-0000-000000000003'''
\set ASM '''d0000000-0000-0000-0000-000000000004'''
\set MEC '''d0000000-0000-0000-0000-000000000005'''
INSERT INTO auth.users (id, email) VALUES (:SA,'sa@t'),(:STO,'sto@t'),(:STO2,'sto2@t'),(:ASM,'asm@t'),(:MEC,'mec@t');
UPDATE public.users SET role_key='super_admin',   status='active' WHERE id=:SA;
UPDATE public.users SET role_key='Store Manager', status='active', departments='{}' WHERE id=:STO;
UPDATE public.users SET role_key='Store Manager', status='active', departments='{}' WHERE id=:STO2;
UPDATE public.users SET role_key='dept_staff',    status='active', departments='{Assembly}' WHERE id=:ASM;
UPDATE public.users SET role_key='dept_staff',    status='active', departments='{Mechanical}' WHERE id=:MEC;

-- Machines as the store keeper would create them (Direct Production: Assembly, no rack slot).
SELECT pg_temp.chk('store keeper creates a Direct Production machine (existing insert policy)',
  pg_temp.q_user(:STO, $q$WITH i AS (INSERT INTO public.machine_log (id,bom_key,bom_label,serial_no,stage,status,created_date,history,current_department)
    VALUES (1181,'M-10','K','SN-1181','Assembly','active',current_date,'[]','Assembly'),
           (1182,'M-10','K','SN-1182','Assembly','active',current_date,'[]','Assembly'),
           (1183,'M-10','K','SN-1183','Assembly','active',current_date,'[]','Assembly') RETURNING id) SELECT count(*)::text FROM i$q$) = '3');
-- Owner-inserted rows for the refusal cases.
INSERT INTO public.machine_log (id,bom_key,bom_label,serial_no,stage,status,created_date,history,current_department,rack_slot,created_by) VALUES
 (1184,'M-10','K','SN-1184','BOM Issued','active',current_date,'[]','BOM Issued','M-10-1#1',:STO),
 (1185,'M-10','K','SN-1185','Assembly','active',current_date,'[]','Assembly',NULL,:STO);
INSERT INTO public.handover_events (machine_id,bom_key,serial_no,from_department,to_department,sent_by,sent_at,expected_duration_minutes,actual_duration_minutes,status,accept_timeout_minutes,release_required,cancelled_at)
 VALUES (1185,'M-10','SN-1185','Assembly','Mechanical',:ASM,now(),60,50,'cancelled',120,false,now());

CREATE OR REPLACE FUNCTION pg_temp.send(p_uid text, p_mid int) RETURNS text LANGUAGE sql AS $f$
  SELECT pg_temp.q_user(p_uid, format($q$SELECT (public.mt_direct_issue_handover(%s, 120)->>'to_department')$q$, p_mid)) $f$;

SELECT pg_temp.chk('Assembly staff cannot call it (no outward.bom)', pg_temp.send(:ASM, 1181) LIKE 'ERR 42501');
SELECT pg_temp.chk('another store keeper cannot send a machine he did not issue', pg_temp.send(:STO2, 1181) LIKE 'ERR 42501');
SELECT pg_temp.chk('the issuing store keeper sends it to Assembly', pg_temp.send(:STO, 1181) = 'Assembly');
SELECT pg_temp.chk('hand-over is BOM Issued → Assembly, pending, no rack release',
  (SELECT count(*)=1 FROM public.handover_events WHERE machine_id=1181 AND from_department='BOM Issued' AND to_department='Assembly' AND status='pending' AND release_required IS NOT TRUE AND sent_by=:STO));
SELECT pg_temp.chk('machine points at the hand-over',
  (SELECT m.pending_handover_id = h.id FROM public.machine_log m JOIN public.handover_events h ON h.machine_id=m.id WHERE m.id=1181));
SELECT pg_temp.chk('a second call is refused (already has a hand-over)', pg_temp.send(:STO, 1181) LIKE 'ERR 22023');
SELECT pg_temp.chk('a rack machine is refused', pg_temp.send(:STO, 1184) LIKE 'ERR 22023');
SELECT pg_temp.chk('a machine with hand-over history is refused', pg_temp.send(:STO, 1185) LIKE 'ERR 22023');
SELECT pg_temp.chk('anon cannot execute', (SELECT NOT has_function_privilege('anon', 'public.mt_direct_issue_handover(bigint,integer)', 'EXECUTE')));
SELECT pg_temp.chk('Mechanical staff cannot accept it',
  pg_temp.q_user(:MEC, $q$WITH u AS (UPDATE public.handover_events SET status='accepted',accepted_by=auth.uid(),accepted_at=now(),accepted_signature_svg='<svg/>' WHERE machine_id=1181 AND status='pending' RETURNING id) SELECT count(*)::text FROM u$q$) IN ('0','ERR 42501'));
SELECT pg_temp.chk('Assembly staff accepts it (existing accept policy)',
  pg_temp.q_user(:ASM, $q$WITH u AS (UPDATE public.handover_events SET status='accepted',accepted_by=auth.uid(),accepted_at=now(),accepted_signature_svg='<svg/>' WHERE machine_id=1181 AND status='pending' RETURNING id) SELECT count(*)::text FROM u$q$) = '1');
SELECT pg_temp.chk('Assembly staff then clears pending_handover_id on the machine (existing update policy)',
  pg_temp.q_user(:ASM, $q$WITH u AS (UPDATE public.machine_log SET pending_handover_id=NULL, department_entered_at=now() WHERE id=1181 RETURNING id) SELECT count(*)::text FROM u$q$) = '1');
SELECT pg_temp.chk('super admin may send any fresh direct machine', pg_temp.send(:SA, 1182) = 'Assembly');
UPDATE public.machine_log SET created_at = now() - interval '2 days' WHERE id = 1183;
SELECT pg_temp.chk('an old machine is refused', pg_temp.send(:STO, 1183) LIKE 'ERR 22023');
SELECT 'FAILED: ' || count(*) FROM t_results WHERE NOT ok;
SELECT 'PASSED: ' || count(*) FROM t_results WHERE ok;
