-- Tests for migration 083: a held machine refuses Report Issue, the During-Work /
-- Before-Starting checklist and attachment upload / delete (machine_hold_block_write).
-- Runs against erp_test built with 001..083:
--   bash tests/db/build_local_db.sh 083
--   su postgres -c "psql -q -d erp_test -f tests/db/083_hold_blocks_more_tests.sql" 2>&1 | grep -E 'FAIL|PASSED|FAILED'
\set ON_ERROR_STOP off
\pset format unaligned
\pset tuples_only on
CREATE TEMP TABLE t_results (name text, ok boolean);
CREATE OR REPLACE FUNCTION pg_temp.chk(p_name text, p_ok boolean) RETURNS void LANGUAGE plpgsql AS $$
BEGIN INSERT INTO t_results VALUES (p_name, coalesce(p_ok,false));
      RAISE NOTICE '%  %', CASE WHEN coalesce(p_ok,false) THEN 'PASS' ELSE 'FAIL' END, p_name; END $$;
-- Runs p_sql as an authenticated user; returns its text result or 'ERR <sqlstate> <message>'.
CREATE OR REPLACE FUNCTION pg_temp.q_user(p_uid text, p_sql text) RETURNS text LANGUAGE plpgsql AS $$
DECLARE v text;
BEGIN
  PERFORM set_config('request.jwt.claim.sub', p_uid, true); PERFORM set_config('request.jwt.claim.role', 'authenticated', true);
  SET LOCAL ROLE authenticated;
  BEGIN EXECUTE p_sql INTO v; EXCEPTION WHEN OTHERS THEN v := 'ERR ' || SQLSTATE || ' ' || SQLERRM; END;
  RESET ROLE; PERFORM set_config('request.jwt.claim.sub', '', true); PERFORM set_config('request.jwt.claim.role', '', true);
  RETURN v;
END $$;
CREATE OR REPLACE FUNCTION pg_temp.q_anon(p_sql text) RETURNS text LANGUAGE plpgsql AS $$
DECLARE v text;
BEGIN
  SET LOCAL ROLE anon;
  BEGIN EXECUTE p_sql INTO v; EXCEPTION WHEN OTHERS THEN v := 'ERR ' || SQLSTATE || ' ' || SQLERRM; END;
  RESET ROLE; RETURN v;
END $$;
\set SA  '''c8300000-0000-0000-0000-000000000001'''
\set MEC '''c8300000-0000-0000-0000-000000000003'''
\set NOP '''c8300000-0000-0000-0000-000000000005'''
\set HOLDMSG '''ERR 55000 Machine is on hold — release it first'''
INSERT INTO auth.users (id, email) VALUES (:SA,'sa@t'),(:MEC,'mec@t'),(:NOP,'nop@t');
UPDATE public.users SET role_key='super_admin', status='active', full_name='Super' WHERE id=:SA;
UPDATE public.users SET role_key='Production', status='active', departments='{Mechanical}', full_name='Mech User' WHERE id=:MEC;
UPDATE public.users SET role_key='no_access', status='active', departments='{Mechanical}', full_name='Plain Staff' WHERE id=:NOP;

INSERT INTO public.machine_log (id,bom_key,bom_label,serial_no,stage,status,created_date,history,current_department) VALUES
 (831,'M-83','K','SN-831','Mechanical','active',current_date,'[]','Mechanical'),   -- held
 (832,'M-83','K','SN-832','Mechanical','active',current_date,'[]','Mechanical'),   -- never held
 (833,'M-83','K','SN-833','Mechanical','active',current_date,'[]','Mechanical'),   -- held, then released
 (834,'M-83','K','SN-834','Mechanical','active',current_date,'[]','Mechanical');   -- held, then hard-deleted (cascade)
INSERT INTO public.handover_events (id,machine_id,bom_key,serial_no,from_department,to_department,sent_by,sent_at,expected_duration_minutes,actual_duration_minutes,status,accept_timeout_minutes,release_required,accepted_by,accepted_at)
 VALUES (8311,831,'M-83','SN-831','Assembly','Mechanical',:SA,now(),0,0,'accepted',0,false,:SA,now());
-- Rows that already exist BEFORE the hold.
INSERT INTO public.machine_attachments (id,machine_id,department,kind,storage_path,uploaded_by) VALUES
 (8301,831,'Mechanical','photo','831/a.jpg',:SA),(8302,832,'Mechanical','photo','832/a.jpg',:SA),
 (8303,834,'Mechanical','photo','834/a.jpg',:SA);
INSERT INTO public.pending_handover_items (id,machine_id,raised_in_department,assigned_department,raised_by,description,status,kind)
 VALUES (8351,831,'Mechanical','Mechanical',:SA,'old job, part owed','open','owed'),
        (8352,831,'Mechanical','Mechanical',:SA,'old fault','open','fault');
INSERT INTO public.checklist_responses (id,machine_id,department,answers,submitted_by) VALUES (8361,831,'Mechanical','[]',:SA);

-- Put 831, 833, 834 ON HOLD through the existing path (055/082 trigger stamps it).
SELECT pg_temp.q_user(:SA, $q$SELECT public.machine_append_history(831,'[{"note":"hold"}]','{"hold_active":true,"hold_reason":"waiting part"}')::text$q$) IS NOT NULL;
SELECT pg_temp.q_user(:SA, $q$SELECT public.machine_append_history(833,'[{"note":"hold"}]','{"hold_active":true,"hold_reason":"qc"}')::text$q$) IS NOT NULL;
SELECT pg_temp.q_user(:SA, $q$SELECT public.machine_append_history(834,'[{"note":"hold"}]','{"hold_active":true,"hold_reason":"qc"}')::text$q$) IS NOT NULL;
SELECT pg_temp.chk('setup: 831/833/834 on hold, 832 not', (SELECT bool_and(hold_active) FROM public.machine_log WHERE id IN (831,833,834))
  AND NOT (SELECT hold_active FROM public.machine_log WHERE id=832));

-- ── shape / privileges ──
SELECT pg_temp.chk('function is SECURITY DEFINER with search_path pinned',
  (SELECT prosecdef AND proconfig::text LIKE '%search_path=public, pg_temp%' FROM pg_proc WHERE oid='public.machine_hold_block_write()'::regprocedure));
SELECT pg_temp.chk('anon / authenticated / PUBLIC have no EXECUTE on the trigger function',
  NOT has_function_privilege('anon','public.machine_hold_block_write()','EXECUTE')
  AND NOT has_function_privilege('authenticated','public.machine_hold_block_write()','EXECUTE'));
SELECT pg_temp.chk('three triggers, enabled, BEFORE ROW',
  (SELECT count(*) FROM pg_trigger WHERE NOT tgisinternal AND tgenabled='O'
     AND tgname IN ('pending_handover_items_hold_block','checklist_responses_hold_block','machine_attachments_hold_block')) = 3);
SELECT pg_temp.chk('pending trigger: INSERT only, WHEN no hand-over and no source',
  (SELECT pg_get_triggerdef(oid) ~ 'BEFORE INSERT ON public.pending_handover_items FOR EACH ROW WHEN \(\(\(new.raised_in_handover_id IS NULL\) AND \(new.source IS NULL\)\)\)'
     FROM pg_trigger WHERE tgname='pending_handover_items_hold_block'));
SELECT pg_temp.chk('checklist trigger: INSERT only, WHEN no hand-over',
  (SELECT pg_get_triggerdef(oid) ~ 'BEFORE INSERT ON public.checklist_responses FOR EACH ROW WHEN \(\(new.handover_id IS NULL\)\)'
     FROM pg_trigger WHERE tgname='checklist_responses_hold_block'));
SELECT pg_temp.chk('attachment trigger: INSERT OR DELETE, no UPDATE',
  (SELECT pg_get_triggerdef(oid) ~ 'BEFORE INSERT OR DELETE ON public.machine_attachments FOR EACH ROW EXECUTE FUNCTION'
     FROM pg_trigger WHERE tgname='machine_attachments_hold_block'));

-- ── 1. Report Issue (handleRaisePendingItem: no hand-over, no source) ──
SELECT pg_temp.chk('Report Issue on HELD machine refused with the English message (super admin)',
  pg_temp.q_user(:SA, $q$INSERT INTO public.pending_handover_items (machine_id,raised_in_handover_id,raised_in_department,raised_by,description,status,kind) VALUES (831,NULL,'Mechanical',auth.uid(),'motor noise','open','fault') RETURNING id::text$q$) = :HOLDMSG);
SELECT pg_temp.chk('Report Issue on HELD machine refused (Production user of that department)',
  pg_temp.q_user(:MEC, $q$INSERT INTO public.pending_handover_items (machine_id,raised_in_department,raised_by,description,status,kind) VALUES (831,'Mechanical',auth.uid(),'motor noise','open','fault') RETURNING id::text$q$) = :HOLDMSG);
SELECT pg_temp.chk('Before-Starting owed job on HELD machine refused',
  pg_temp.q_user(:MEC, $q$INSERT INTO public.pending_handover_items (machine_id,raised_in_department,assigned_department,raised_by,description,status,kind) VALUES (831,'Mechanical','Mechanical',auth.uid(),'item not checked','open','owed') RETURNING id::text$q$) = :HOLDMSG);
SELECT pg_temp.chk('Report Issue on a machine NOT on hold allowed',
  pg_temp.q_user(:MEC, $q$INSERT INTO public.pending_handover_items (machine_id,raised_in_department,raised_by,description,status,kind) VALUES (832,'Mechanical',auth.uid(),'motor noise','open','fault') RETURNING id::text$q$) ~ '^[0-9]+$');
SELECT pg_temp.chk('NOT guarded: Accept / Finish & Transfer job (has raised_in_handover_id) on HELD machine',
  pg_temp.q_user(:SA, $q$INSERT INTO public.pending_handover_items (machine_id,raised_in_handover_id,raised_in_department,raised_by,description,status,kind) VALUES (831,8311,'Assembly',auth.uid(),'owed at hand-over','open','owed') RETURNING id::text$q$) ~ '^[0-9]+$');
SELECT pg_temp.chk('NOT guarded: BOM Outward job (source bom_outward) on HELD machine',
  pg_temp.q_user(:SA, $q$INSERT INTO public.pending_handover_items (machine_id,raised_in_department,assigned_department,raised_by,description,status,kind,source) VALUES (831,'Stores','Stores',auth.uid(),'added at outward','open','owed','bom_outward') RETURNING id::text$q$) ~ '^[0-9]+$');
SELECT pg_temp.chk('NOT guarded: not-issued job (source not_issued) on HELD machine',
  pg_temp.q_user(:SA, $q$INSERT INTO public.pending_handover_items (machine_id,raised_in_department,assigned_department,raised_by,description,status,kind,source) VALUES (831,'Stores','Stores',auth.uid(),'part not issued','open','owed','not_issued') RETURNING id::text$q$) ~ '^[0-9]+$');

-- ── 2. During-Work / Before-Starting checklist (no hand-over) ──
SELECT pg_temp.chk('During-Work checklist on HELD machine refused',
  pg_temp.q_user(:MEC, $q$INSERT INTO public.checklist_responses (machine_id,handover_id,department,stage,answers,submitted_by) VALUES (831,NULL,'Mechanical','during_work','[]',auth.uid()) RETURNING id::text$q$) = :HOLDMSG);
SELECT pg_temp.chk('Before-Starting checklist on HELD machine refused',
  pg_temp.q_user(:MEC, $q$INSERT INTO public.checklist_responses (machine_id,department,stage,answers,submitted_by) VALUES (831,'Mechanical','assembly_start','[]',auth.uid()) RETURNING id::text$q$) = :HOLDMSG);
SELECT pg_temp.chk('During-Work checklist on a machine NOT on hold allowed',
  pg_temp.q_user(:MEC, $q$INSERT INTO public.checklist_responses (machine_id,department,stage,answers,submitted_by) VALUES (832,'Mechanical','during_work','[]',auth.uid()) RETURNING id::text$q$) ~ '^[0-9]+$');
SELECT pg_temp.chk('NOT guarded: Accept / Finish & Transfer checklist (has handover_id) on HELD machine',
  pg_temp.q_user(:SA, $q$INSERT INTO public.checklist_responses (machine_id,handover_id,department,answers,submitted_by) VALUES (831,8311,'Mechanical','[]',auth.uid()) RETURNING id::text$q$) ~ '^[0-9]+$');

-- ── 3. attachments: upload + delete ──
SELECT pg_temp.chk('file upload on HELD machine refused',
  pg_temp.q_user(:MEC, $q$INSERT INTO public.machine_attachments (machine_id,department,kind,storage_path,uploaded_by) VALUES (831,'Mechanical','photo','831/b.jpg',auth.uid()) RETURNING id::text$q$) = :HOLDMSG);
SELECT pg_temp.chk('file upload on a machine NOT on hold allowed',
  pg_temp.q_user(:MEC, $q$INSERT INTO public.machine_attachments (machine_id,department,kind,storage_path,uploaded_by) VALUES (832,'Mechanical','photo','832/b.jpg',auth.uid()) RETURNING id::text$q$) ~ '^[0-9]+$');
SELECT pg_temp.chk('file delete on HELD machine refused (super admin), row kept',
  pg_temp.q_user(:SA, $q$WITH d AS (DELETE FROM public.machine_attachments WHERE id=8301 RETURNING 1) SELECT count(*)::text FROM d$q$) = :HOLDMSG
  AND EXISTS (SELECT 1 FROM public.machine_attachments WHERE id=8301));
SELECT pg_temp.chk('file delete on a machine NOT on hold allowed',
  pg_temp.q_user(:SA, $q$WITH d AS (DELETE FROM public.machine_attachments WHERE id=8302 RETURNING 1) SELECT count(*)::text FROM d$q$) = '1');
SELECT pg_temp.chk('NOT guarded: attachment caption UPDATE on HELD machine',
  pg_temp.q_user(:SA, $q$WITH u AS (UPDATE public.machine_attachments SET caption='front view' WHERE id=8301 RETURNING 1) SELECT count(*)::text FROM u$q$) = '1');

-- ── 4. pending-job updates on a HELD machine still work ──
SELECT pg_temp.chk('NOT guarded: Part received (received_at) on HELD machine',
  pg_temp.q_user(:SA, $q$WITH u AS (UPDATE public.pending_handover_items SET received_at=now(), received_by=auth.uid() WHERE id=8351 RETURNING 1) SELECT count(*)::text FROM u$q$) = '1');
SELECT pg_temp.chk('NOT guarded: Work completed (status resolved) on HELD machine',
  pg_temp.q_user(:SA, $q$WITH u AS (UPDATE public.pending_handover_items SET status='resolved', resolved_at=now(), resolved_by=auth.uid(), resolved_in_department='Mechanical', resolution_notes='done' WHERE id=8352 RETURNING 1) SELECT count(*)::text FROM u$q$) = '1');

-- ── 5. viewing + existing rows ──
SELECT pg_temp.chk('NOT guarded: reading rows of a HELD machine',
  pg_temp.q_user(:SA, $q$SELECT (SELECT count(*) FROM public.machine_attachments WHERE machine_id=831) || '/' || (SELECT count(*) FROM public.checklist_responses WHERE machine_id=831) || '/' || (SELECT count(*) FROM public.pending_handover_items WHERE machine_id=831)$q$) ~ '^[1-9][0-9]*/[1-9][0-9]*/[1-9][0-9]*$');
SELECT pg_temp.chk('existing rows of the HELD machine untouched',
  EXISTS (SELECT 1 FROM public.checklist_responses WHERE id=8361) AND EXISTS (SELECT 1 FROM public.machine_attachments WHERE id=8301));

-- ── 6. other callers ──
SELECT pg_temp.chk('anon refused (RLS, as before)',
  pg_temp.q_anon($q$INSERT INTO public.machine_attachments (machine_id,department,kind,storage_path) VALUES (832,'Mechanical','photo','x') RETURNING id::text$q$) LIKE 'ERR 42501%');
INSERT INTO public.machine_attachments (id,machine_id,department,kind,storage_path) VALUES (8304,831,'Mechanical','document','831/ops.pdf');
SELECT pg_temp.chk('service / SQL-editor caller is not blocked (same exception as 055/082)',
  EXISTS (SELECT 1 FROM public.machine_attachments WHERE id=8304));

-- ── 7. Release still works, and afterwards the blocked actions are allowed again ──
SELECT pg_temp.q_user(:NOP, $q$SELECT public.machine_release_hold(833,'part arrived','9 Dec 2026')::text$q$) AS rel \gset
SELECT pg_temp.chk('Release through machine_release_hold (082) still works on a held machine (plain user)',
  (:'rel')::jsonb ->> 'ok' = 'true' AND NOT (SELECT hold_active FROM public.machine_log WHERE id=833));
SELECT pg_temp.chk('after Release: Report Issue allowed',
  pg_temp.q_user(:MEC, $q$INSERT INTO public.pending_handover_items (machine_id,raised_in_department,raised_by,description,status,kind) VALUES (833,'Mechanical',auth.uid(),'motor noise','open','fault') RETURNING id::text$q$) ~ '^[0-9]+$');
SELECT pg_temp.chk('after Release: checklist allowed',
  pg_temp.q_user(:MEC, $q$INSERT INTO public.checklist_responses (machine_id,department,stage,answers,submitted_by) VALUES (833,'Mechanical','during_work','[]',auth.uid()) RETURNING id::text$q$) ~ '^[0-9]+$');
SELECT pg_temp.chk('after Release: file upload allowed',
  pg_temp.q_user(:MEC, $q$INSERT INTO public.machine_attachments (machine_id,department,kind,storage_path,uploaded_by) VALUES (833,'Mechanical','photo','833/b.jpg',auth.uid()) RETURNING id::text$q$) ~ '^[0-9]+$');
SELECT pg_temp.chk('putting ON hold again blocks again',
  pg_temp.q_user(:SA, $q$SELECT public.machine_append_history(833,'[{"note":"hold"}]','{"hold_active":true,"hold_reason":"again"}')::text$q$) NOT LIKE 'ERR%'
  AND pg_temp.q_user(:MEC, $q$INSERT INTO public.machine_attachments (machine_id,department,kind,storage_path,uploaded_by) VALUES (833,'Mechanical','photo','833/c.jpg',auth.uid()) RETURNING id::text$q$) = :HOLDMSG);

-- ── 8. emergency hard delete of a HELD machine still cascades its attachments ──
BEGIN;
SELECT set_config('app.allow_hard_delete','on',true) IS NOT NULL;
DELETE FROM public.machine_log WHERE id=834;
COMMIT;
SELECT pg_temp.chk('cascade delete of a held machine (070 emergency path) removes its attachments',
  NOT EXISTS (SELECT 1 FROM public.machine_log WHERE id=834) AND NOT EXISTS (SELECT 1 FROM public.machine_attachments WHERE id=8303));

SELECT 'PASSED ' || count(*) FILTER (WHERE ok) FROM t_results;
SELECT 'FAILED ' || count(*) FILTER (WHERE NOT ok) FROM t_results;
