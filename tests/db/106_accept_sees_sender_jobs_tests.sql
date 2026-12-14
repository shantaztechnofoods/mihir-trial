-- Tests for migration 106 (receiving department may READ the machine's open pending
-- jobs while the hand-over to it is pending; read-only widening of pending_handover_items_select).
-- Run from the repo root against a fresh build through 105 (the test applies 106 itself,
-- so it checks the BEFORE and AFTER state in one run):
--   bash tests/db/build_local_db.sh 105
--   su postgres -c "psql -q -d erp_test -f tests/db/106_accept_sees_sender_jobs_tests.sql" 2>&1 | grep -E 'FAIL|PASSED|FAILED'
\set ON_ERROR_STOP off
\pset format unaligned
\pset tuples_only on

CREATE TEMP TABLE t_results (name text, ok boolean);
GRANT ALL ON t_results TO PUBLIC;
CREATE OR REPLACE FUNCTION pg_temp.chk(p_name text, p_ok boolean) RETURNS void LANGUAGE plpgsql AS $$
BEGIN INSERT INTO t_results VALUES (p_name, coalesce(p_ok,false));
      RAISE NOTICE '%  %', CASE WHEN coalesce(p_ok,false) THEN 'PASS' ELSE 'FAIL' END, p_name; END $$;
-- number of rows p_sql (a SELECT count(*) …) returns for user p_uid ('' = anon); -1 on error
CREATE OR REPLACE FUNCTION pg_temp.cnt(p_uid text, p_sql text) RETURNS int LANGUAGE plpgsql AS $$
DECLARE v int;
BEGIN
  PERFORM set_config('request.jwt.claim.sub', p_uid, true);
  PERFORM set_config('request.jwt.claim.role', CASE WHEN p_uid = '' THEN 'anon' ELSE 'authenticated' END, true);
  IF p_uid = '' THEN SET LOCAL ROLE anon; ELSE SET LOCAL ROLE authenticated; END IF;
  BEGIN EXECUTE p_sql INTO v;
  EXCEPTION WHEN OTHERS THEN v := -1;
  END;
  RESET ROLE; PERFORM set_config('request.jwt.claim.sub', '', true); PERFORM set_config('request.jwt.claim.role', '', true);
  RETURN v;
END $$;
-- rows changed by a write p_sql run as p_uid; -1 when refused with an error
CREATE OR REPLACE FUNCTION pg_temp.wr(p_uid text, p_sql text) RETURNS int LANGUAGE plpgsql AS $$
DECLARE v int;
BEGIN
  PERFORM set_config('request.jwt.claim.sub', p_uid, true);
  PERFORM set_config('request.jwt.claim.role', CASE WHEN p_uid = '' THEN 'anon' ELSE 'authenticated' END, true);
  IF p_uid = '' THEN SET LOCAL ROLE anon; ELSE SET LOCAL ROLE authenticated; END IF;
  BEGIN EXECUTE p_sql; GET DIAGNOSTICS v = ROW_COUNT;
  EXCEPTION WHEN OTHERS THEN v := -1;
  END;
  RESET ROLE; PERFORM set_config('request.jwt.claim.sub', '', true); PERFORM set_config('request.jwt.claim.role', '', true);
  RETURN v;
END $$;
-- visible pending jobs / receipts for a machine
CREATE OR REPLACE FUNCTION pg_temp.jobs(p_uid text, p_machine bigint) RETURNS int LANGUAGE sql AS $$
  SELECT pg_temp.cnt(p_uid, format('SELECT count(*)::int FROM public.pending_handover_items WHERE machine_id = %s', p_machine)) $$;
CREATE OR REPLACE FUNCTION pg_temp.rcpts(p_uid text, p_machine bigint) RETURNS int LANGUAGE sql AS $$
  SELECT pg_temp.cnt(p_uid, format('SELECT count(*)::int FROM public.pending_item_receipts WHERE machine_id = %s', p_machine)) $$;

\set SA  '''c1060000-0000-0000-0000-000000000001'''
\set ADM '''c1060000-0000-0000-0000-000000000002'''
\set DSA '''c1060000-0000-0000-0000-000000000003'''
\set DSM '''c1060000-0000-0000-0000-000000000004'''
\set DSE '''c1060000-0000-0000-0000-000000000005'''
\set PM  '''c1060000-0000-0000-0000-000000000006'''
\set PH  '''c1060000-0000-0000-0000-000000000007'''
\set DIS '''c1060000-0000-0000-0000-000000000008'''
\set NOD '''c1060000-0000-0000-0000-000000000009'''
INSERT INTO auth.users (id, email) VALUES (:SA,'sa@t'),(:ADM,'adm@t'),(:DSA,'dsa@t'),(:DSM,'dsm@t'),(:DSE,'dse@t'),
  (:PM,'pm@t'),(:PH,'ph@t'),(:DIS,'dis@t'),(:NOD,'nod@t');
UPDATE public.users SET role_key='super_admin',     status='active',   departments='{}'           WHERE id=:SA;
UPDATE public.users SET role_key='Admin',           status='active',   departments='{}'           WHERE id=:ADM;
UPDATE public.users SET role_key='dept_staff',      status='active',   departments='{Assembly}'   WHERE id=:DSA;
UPDATE public.users SET role_key='dept_staff',      status='active',   departments='{Mechanical}' WHERE id=:DSM;
UPDATE public.users SET role_key='dept_staff',      status='active',   departments='{Electrical}' WHERE id=:DSE;
UPDATE public.users SET role_key='Production',      status='active',   departments='{Mechanical}' WHERE id=:PM;   -- head of Mechanical
UPDATE public.users SET role_key='Production Head', status='active',   departments='{}'           WHERE id=:PH;
UPDATE public.users SET role_key='dept_staff',      status='disabled', departments='{Mechanical}' WHERE id=:DIS;
UPDATE public.users SET role_key='Production',      status='active',   departments='{}'           WHERE id=:NOD;  -- no department

-- 601 Assembly, hand-over 9601 Assembly → Mechanical PENDING (the case)
-- 602 Assembly, no hand-over                (must stay hidden from Mechanical)
-- 603 Assembly, hand-over 9603 → Mechanical CANCELLED (pulled back: hidden again)
-- 604 BOM Issued, hand-over 9604 → Electrical PENDING (Mechanical must not see it)
INSERT INTO public.machine_log (id,bom_key,bom_label,serial_no,stage,status,created_date,history,current_department) VALUES
 (601,'M-106','K','SN-601','Assembly','active',current_date,'[]','Assembly'),
 (602,'M-106','K','SN-602','Assembly','active',current_date,'[]','Assembly'),
 (603,'M-106','K','SN-603','Assembly','active',current_date,'[]','Assembly'),
 (604,'M-106','K','SN-604','Assembly','active',current_date,'[]','Assembly');
INSERT INTO public.handover_events (id,machine_id,bom_key,serial_no,from_department,to_department,sent_by,sent_at,expected_duration_minutes,actual_duration_minutes,status,accept_timeout_minutes,release_required)
 VALUES (9601,601,'M-106','SN-601','Assembly','Mechanical',:DSA,now(),60,50,'pending',120,false),
        (9604,604,'M-106','SN-604','Assembly','Electrical',:DSA,now(),60,50,'pending',120,false);
INSERT INTO public.handover_events (id,machine_id,bom_key,serial_no,from_department,to_department,sent_by,sent_at,expected_duration_minutes,actual_duration_minutes,status,accept_timeout_minutes,release_required,cancelled_at)
 VALUES (9603,603,'M-106','SN-603','Assembly','Mechanical',:DSA,now(),60,50,'cancelled',120,false,now());
UPDATE public.machine_log SET pending_handover_id=9601 WHERE id=601;
UPDATE public.machine_log SET pending_handover_id=9604 WHERE id=604;

-- 601: checklist job with remark (sender's own), owed Stores part (with one receipt), a resolved job
INSERT INTO public.pending_handover_items (id,machine_id,raised_in_handover_id,raised_in_department,raised_by,description,kind,assigned_department,reason,status) VALUES
 (16011,601,9601,'Assembly',:DSA,'Checklist not completed (Before Transfer): Bolts tight','owed','Assembly','torque wrench broken','open');
INSERT INTO public.pending_handover_items (id,machine_id,raised_in_department,raised_by,description,kind,assigned_department,item_code,item_name,qty,source,status) VALUES
 (16012,601,'Stores',:SA,'Part not issued at BOM Outward: Motor','owed','Stores','MTR-1','Motor',2,'not_issued','open');
INSERT INTO public.pending_handover_items (id,machine_id,raised_in_department,raised_by,description,kind,assigned_department,status,resolved_at,resolved_by) VALUES
 (16013,601,'Assembly',:DSA,'Old job already done','owed','Assembly','resolved',now(),:DSA);
INSERT INTO public.pending_item_receipts (pending_item_id,machine_id,item_code,qty_received,received_by)
 VALUES (16012,601,'MTR-1',1,:SA);
-- 602 / 603 / 604: one open Assembly job each
INSERT INTO public.pending_handover_items (id,machine_id,raised_in_department,raised_by,description,kind,assigned_department,status) VALUES
 (16021,602,'Assembly',:DSA,'Job on 602','owed','Assembly','open'),
 (16031,603,'Assembly',:DSA,'Job on 603','owed','Assembly','open'),
 (16041,604,'Assembly',:DSA,'Job on 604','owed','Assembly','open');

-- write-policy fingerprint BEFORE 106 (every policy except the one 106 changes)
CREATE TEMP TABLE t_before AS
  SELECT md5(string_agg(tablename||'|'||policyname||'|'||cmd||'|'||coalesce(qual,'')||'|'||coalesce(with_check,'')||'|'||array_to_string(roles,','), E'\n' ORDER BY tablename, policyname)) AS h
    FROM pg_policies WHERE schemaname='public' AND NOT (tablename='pending_handover_items' AND policyname='pending_handover_items_select');

-- ── 0. BEFORE 106: the bug ─────────────────────────────────────────────────
SELECT pg_temp.chk('before 106: Mechanical staff sees NONE of 601''s jobs during the pending hand-over (the bug)', pg_temp.jobs(:DSM, 601) = 0);
SELECT pg_temp.chk('before 106: Mechanical head sees NONE of 601''s jobs (the bug)', pg_temp.jobs(:PM, 601) = 0);
-- writes before (to compare after)
CREATE TEMP TABLE t_w AS SELECT
  pg_temp.wr(:DSM, 'UPDATE public.pending_handover_items SET description = description WHERE machine_id = 601') AS dsm_upd,
  pg_temp.wr(:PM,  'UPDATE public.pending_handover_items SET status=''resolved'', resolved_at=now(), resolved_by=auth.uid() WHERE id = 16011') AS pm_resolve,
  pg_temp.wr(:DSM, 'UPDATE public.pending_handover_items SET received_at=now(), received_by=auth.uid() WHERE id = 16012') AS dsm_recv,
  pg_temp.wr(:DSM, 'DELETE FROM public.pending_handover_items WHERE machine_id = 601') AS dsm_del,
  pg_temp.wr(:DSM, 'UPDATE public.pending_item_receipts SET notes = ''x'' WHERE machine_id = 601') AS dsm_rcpt_upd;
GRANT ALL ON t_w TO PUBLIC;

\i supabase/migrations/106_accept_sees_sender_jobs.sql

-- ── 1. migration shape ─────────────────────────────────────────────────────
SELECT pg_temp.chk('106: select policy has the incoming hand-over arm (initplan form)',
  (SELECT qual FROM pg_policies WHERE tablename='pending_handover_items' AND policyname='pending_handover_items_select')
   ~ 'SELECT my_incoming_handover_machine_ids\(\)');
SELECT pg_temp.chk('106: every 069 arm is still in the select policy',
  (SELECT bool_and((SELECT qual FROM pg_policies WHERE tablename='pending_handover_items' AND policyname='pending_handover_items_select') ~ a)
     FROM unnest(ARRAY['dept_unscoped\(\)', 'raised_by = \( SELECT auth\.uid\(\)', 'eff_dept\(assigned_department\)',
                       'eff_dept\(raised_in_department\)', 'my_current_dept_machine_ids\(\)', '''inward''::text, ''submit''']) a));
SELECT pg_temp.chk('helper: anon / PUBLIC cannot execute, authenticated can, SECURITY DEFINER with search_path',
  NOT has_function_privilege('anon', 'public.my_incoming_handover_machine_ids()', 'EXECUTE')
  AND has_function_privilege('authenticated', 'public.my_incoming_handover_machine_ids()', 'EXECUTE')
  AND (SELECT prosecdef AND proconfig::text ~ 'search_path=public' FROM pg_proc WHERE proname='my_incoming_handover_machine_ids'));
SELECT pg_temp.chk('no other policy (insert / update / delete / other tables) changed',
  (SELECT h FROM t_before) = (SELECT md5(string_agg(tablename||'|'||policyname||'|'||cmd||'|'||coalesce(qual,'')||'|'||coalesce(with_check,'')||'|'||array_to_string(roles,','), E'\n' ORDER BY tablename, policyname))
    FROM pg_policies WHERE schemaname='public' AND NOT (tablename='pending_handover_items' AND policyname='pending_handover_items_select')));

-- ── 2. department X (Mechanical, receiving 601) CAN read ───────────────────
SELECT pg_temp.chk('Mechanical staff reads 601''s 2 OPEN jobs (checklist remark + owed part), not the resolved one', pg_temp.jobs(:DSM, 601) = 2);
SELECT pg_temp.chk('Mechanical staff sees the checklist remark text', pg_temp.cnt(:DSM, 'SELECT count(*)::int FROM public.pending_handover_items WHERE id = 16011 AND reason = ''torque wrench broken''') = 1);
SELECT pg_temp.chk('Mechanical staff sees the owed part (code, qty)', pg_temp.cnt(:DSM, 'SELECT count(*)::int FROM public.pending_handover_items WHERE id = 16012 AND item_code = ''MTR-1'' AND qty = 2') = 1);
SELECT pg_temp.chk('Mechanical staff reads the receipt of the open owed part', pg_temp.rcpts(:DSM, 601) = 1);
SELECT pg_temp.chk('Mechanical head (Production, Mechanical) reads the 2 open jobs', pg_temp.jobs(:PM, 601) = 2);
SELECT pg_temp.chk('Mechanical staff reads the sender''s checklist responses table as before (machine in scope)',
  pg_temp.cnt(:DSM, 'SELECT count(*)::int FROM public.checklist_responses WHERE machine_id = 601') = 0);   -- readable (no error), none saved here

-- ── 3. nobody else gains ───────────────────────────────────────────────────
SELECT pg_temp.chk('Electrical staff (department Y) reads none of 601', pg_temp.jobs(:DSE, 601) = 0 AND pg_temp.rcpts(:DSE, 601) = 0);
SELECT pg_temp.chk('Mechanical reads nothing of 602 (no hand-over)', pg_temp.jobs(:DSM, 602) = 0);
SELECT pg_temp.chk('Mechanical reads nothing of 603 (hand-over cancelled / pulled back)', pg_temp.jobs(:DSM, 603) = 0);
SELECT pg_temp.chk('Mechanical reads nothing of 604 (hand-over to Electrical)', pg_temp.jobs(:DSM, 604) = 0);
SELECT pg_temp.chk('Electrical (receiving 604) reads 604''s open job', pg_temp.jobs(:DSE, 604) = 1);
SELECT pg_temp.chk('disabled Mechanical user reads nothing', pg_temp.jobs(:DIS, 601) = 0 AND pg_temp.rcpts(:DIS, 601) = 0);
SELECT pg_temp.chk('user with no department reads nothing', pg_temp.jobs(:NOD, 601) = 0);
SELECT pg_temp.chk('anon reads nothing', pg_temp.jobs('', 601) <= 0 AND pg_temp.rcpts('', 601) <= 0);
SELECT pg_temp.chk('anon cannot call the helper', pg_temp.cnt('', 'SELECT coalesce(array_length(public.my_incoming_handover_machine_ids(),1),0)') = -1);

-- ── 4. unchanged for those who already saw it ─────────────────────────────
SELECT pg_temp.chk('super_admin still reads all 3 jobs of 601', pg_temp.jobs(:SA, 601) = 3);
SELECT pg_temp.chk('Admin still reads all 3 jobs of 601', pg_temp.jobs(:ADM, 601) = 3);
SELECT pg_temp.chk('Production Head (unscoped) still reads all 3', pg_temp.jobs(:PH, 601) = 3);
SELECT pg_temp.chk('Assembly (sender) still reads all 3', pg_temp.jobs(:DSA, 601) = 3);

-- ── 5. nobody can write more than before ───────────────────────────────────
SELECT pg_temp.chk('Mechanical update of 601 jobs: same result as before 106 (0 rows)',
  pg_temp.wr(:DSM, 'UPDATE public.pending_handover_items SET description = description WHERE machine_id = 601') = (SELECT dsm_upd FROM t_w)
  AND (SELECT dsm_upd FROM t_w) = 0);
SELECT pg_temp.chk('Mechanical head cannot resolve the sender''s job (same as before 106)',
  pg_temp.wr(:PM, 'UPDATE public.pending_handover_items SET status=''resolved'', resolved_at=now(), resolved_by=auth.uid() WHERE id = 16011') = (SELECT pm_resolve FROM t_w)
  AND (SELECT pm_resolve FROM t_w) <= 0);
SELECT pg_temp.chk('Mechanical cannot mark the owed part received (same as before 106)',
  pg_temp.wr(:DSM, 'UPDATE public.pending_handover_items SET received_at=now(), received_by=auth.uid() WHERE id = 16012') = (SELECT dsm_recv FROM t_w)
  AND (SELECT dsm_recv FROM t_w) <= 0);
SELECT pg_temp.chk('Mechanical cannot delete (same as before 106)',
  pg_temp.wr(:DSM, 'DELETE FROM public.pending_handover_items WHERE machine_id = 601') = (SELECT dsm_del FROM t_w)
  AND (SELECT dsm_del FROM t_w) <= 0);
SELECT pg_temp.chk('Mechanical cannot change a receipt (same as before 106)',
  pg_temp.wr(:DSM, 'UPDATE public.pending_item_receipts SET notes = ''x'' WHERE machine_id = 601') = (SELECT dsm_rcpt_upd FROM t_w)
  AND (SELECT dsm_rcpt_upd FROM t_w) <= 0);
SELECT pg_temp.chk('601 jobs unchanged after all write attempts',
  (SELECT count(*) FROM public.pending_handover_items WHERE machine_id=601 AND status='open' AND received_at IS NULL) = 2);

-- ── 6. after Accept: covered by the 069 arm, and the new arm drops out ─────
UPDATE public.handover_events SET status='accepted', accepted_by=:DSM, accepted_at=now() WHERE id=9601;
UPDATE public.machine_log SET current_department='Mechanical', stage='Mechanical', pending_handover_id=NULL WHERE id=601;
SELECT pg_temp.chk('after accept Mechanical reads all 601 jobs through the old current-department arm', pg_temp.jobs(:DSM, 601) = 3);
UPDATE public.machine_log SET current_department='Electrical', stage='Electrical' WHERE id=601;
SELECT pg_temp.chk('once 601 moves on (no pending hand-over to Mechanical) the 106 arm gives Mechanical nothing', pg_temp.jobs(:DSM, 601) = 0);

-- ── 7. idempotent, guard, rollback ─────────────────────────────────────────
\i supabase/migrations/106_accept_sees_sender_jobs.sql
SELECT pg_temp.chk('106 re-runs cleanly (idempotent)', pg_temp.jobs(:DSE, 604) = 1);
ALTER POLICY pending_handover_items_select ON public.pending_handover_items USING (raised_by = auth.uid());
\i supabase/migrations/106_accept_sees_sender_jobs.sql
SELECT pg_temp.chk('guard: 106 aborts on an unexpected policy form and leaves it untouched',
  regexp_replace((SELECT qual FROM pg_policies WHERE tablename='pending_handover_items' AND policyname='pending_handover_items_select'), '\s+', '', 'g') = '(raised_by=auth.uid())');
\i supabase/migrations/106_accept_sees_sender_jobs_rollback.sql
\i supabase/migrations/106_accept_sees_sender_jobs.sql
\i supabase/migrations/106_accept_sees_sender_jobs_rollback.sql
SELECT pg_temp.chk('rollback restores the exact 069 form and drops the helper',
  (SELECT h FROM t_before) IS NOT NULL
  AND regexp_replace((SELECT qual FROM pg_policies WHERE tablename='pending_handover_items' AND policyname='pending_handover_items_select'), '\s+', '', 'g')
      = '((SELECTdept_unscoped()ASdept_unscoped)OR(raised_by=(SELECTauth.uid()ASuid))OR(eff_dept(assigned_department)=ANY((SELECTmy_departments()ASmy_departments)::text[]))OR(eff_dept(raised_in_department)=ANY((SELECTmy_departments()ASmy_departments)::text[]))OR(machine_id=ANY((SELECTmy_current_dept_machine_ids()ASmy_current_dept_machine_ids)::bigint[]))OR((COALESCE(assigned_department,''''::text)=''Stores''::text)AND(SELECThas_permission(''inward''::text,''submit''::text)AShas_permission)))'
  AND NOT EXISTS (SELECT 1 FROM pg_proc WHERE proname = 'my_incoming_handover_machine_ids'));

SELECT CASE WHEN count(*) FILTER (WHERE NOT ok) = 0 THEN 'PASSED ' ELSE 'FAILED ' END || count(*) FILTER (WHERE ok) || '/' || count(*) FROM t_results;
