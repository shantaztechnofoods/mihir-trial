-- Tests for migration 100 (mt_emergency_import: re-import of the Google Sheet v5
-- "14 Emergency Working" lines into the ERP, idempotent by Entry ID).
--   bash tests/db/build_local_db.sh 100
--   su postgres -c "psql -q -d erp_test -f tests/db/100_mt_emergency_import_tests.sql" | grep -E 'FAIL|PASSED|FAILED'
\set ON_ERROR_STOP off
\pset format unaligned
\pset tuples_only on
CREATE TEMP TABLE t_results (name text, ok boolean);
GRANT ALL ON t_results TO PUBLIC;
CREATE OR REPLACE FUNCTION pg_temp.chk(p_name text, p_ok boolean) RETURNS void LANGUAGE plpgsql AS $$
BEGIN INSERT INTO t_results VALUES (p_name, coalesce(p_ok,false));
      RAISE NOTICE '%  %', CASE WHEN coalesce(p_ok,false) THEN 'PASS' ELSE 'FAIL' END, p_name; END $$;
-- Run p_sql as anon (the Apps Script calls with the anon key). Returns the text result, or 'ERR <sqlstate>'.
CREATE OR REPLACE FUNCTION pg_temp.q_anon(p_sql text) RETURNS text LANGUAGE plpgsql AS $$
DECLARE v text;
BEGIN
  PERFORM set_config('request.jwt.claim.role', 'anon', true);
  SET LOCAL ROLE anon;
  BEGIN EXECUTE p_sql INTO v; EXCEPTION WHEN OTHERS THEN v := 'ERR ' || SQLSTATE; END;
  RESET ROLE; PERFORM set_config('request.jwt.claim.role', '', true);
  RETURN v;
END $$;
CREATE OR REPLACE FUNCTION pg_temp.q_user(p_uid text, p_sql text) RETURNS text LANGUAGE plpgsql AS $$
DECLARE v text;
BEGIN
  PERFORM set_config('request.jwt.claim.sub', p_uid, true); PERFORM set_config('request.jwt.claim.role', 'authenticated', true);
  SET LOCAL ROLE authenticated;
  BEGIN EXECUTE p_sql INTO v; EXCEPTION WHEN OTHERS THEN v := 'ERR ' || SQLSTATE; END;
  RESET ROLE; PERFORM set_config('request.jwt.claim.sub', '', true); PERFORM set_config('request.jwt.claim.role', '', true);
  RETURN v;
END $$;
-- Fingerprint of everything a run could change.
CREATE OR REPLACE FUNCTION pg_temp.fp() RETURNS text LANGUAGE sql AS $$
  SELECT (SELECT md5(string_agg(t::text, '|' ORDER BY id)) FROM public.machine_log t) || ':' ||
         (SELECT count(*) FROM public.audit_log) || ':' ||
         (SELECT count(*) FROM public.mt_emergency_imports) || ':' ||
         (SELECT count(*) FROM public.handover_events) $$;
CREATE TEMP TABLE t_out (name text, v jsonb);
GRANT ALL ON t_out TO PUBLIC;
CREATE OR REPLACE FUNCTION pg_temp.st(p_name text, p_id text) RETURNS text LANGUAGE sql AS $$
  SELECT e ->> 'status' FROM t_out, jsonb_array_elements(v -> 'results') e WHERE name = p_name AND e ->> 'id' = p_id $$;

-- local stand-in for Supabase's extensions.digest (pgcrypto lives in public here)
CREATE OR REPLACE FUNCTION extensions.digest(text, text) RETURNS bytea LANGUAGE sql IMMUTABLE
  AS $$ SELECT public.digest($1, $2) $$;
GRANT USAGE ON SCHEMA extensions TO anon, authenticated;

\set KEY  '''k-approved-0123456789012345678901234567890123456789'''
\set KEY2 '''k-revoked-01234567890123456789012345678901234567890'''
INSERT INTO public.sheet_sync_clients (key_hash, label, status, approved_at) VALUES
  (encode(public.digest(:KEY, 'sha256'), 'hex'), 'v5 test', 'approved', now()),
  (encode(public.digest(:KEY2, 'sha256'), 'hex'), 'old', 'revoked', now());

-- ── seed ──────────────────────────────────────────────────────────────────────
\set SA  '''e1000000-0000-0000-0000-000000000001'''
\set PRD '''e1000000-0000-0000-0000-000000000002'''
\set MEC '''e1000000-0000-0000-0000-000000000003'''
\set DIS '''e1000000-0000-0000-0000-000000000004'''
INSERT INTO auth.users (id, email) VALUES (:SA,'sa@t'),(:PRD,'prd@t'),(:MEC,'mec@t'),(:DIS,'dis@t');
UPDATE public.users SET role_key='super_admin', status='active', full_name='Owner' WHERE id=:SA;
UPDATE public.users SET role_key='Production', status='active', full_name='Ravi Kumar', departments='{Assembly}' WHERE id=:PRD;
UPDATE public.users SET role_key='Production', status='active', full_name='Mohan', departments='{Mechanical}' WHERE id=:MEC;
UPDATE public.users SET role_key='Production', status='disabled', full_name='Old Hand', departments='{Assembly}' WHERE id=:DIS;
INSERT INTO public.machine_log (id, bom_key, bom_label, serial_no, stage, status, created_date, history, current_department) VALUES
  (1001, 'M-10', 'Kneading', 'SN-E1', 'Assembly',   'active', current_date, '[{"stage":"Assembly","note":"start"}]', 'Assembly'),
  (1002, 'M-10', 'Kneading', 'SN-E2', 'Assembly',   'active', current_date, '[]', 'Assembly'),
  (1003, 'M-10', 'Kneading', 'SN-E3', 'Mechanical', 'active', current_date, '[]', 'Mechanical');
-- 1002 is ON HOLD (existing path, as the super admin)
SELECT pg_temp.q_user(:SA, $q$SELECT public.machine_append_history(1002,'[{"note":"hold"}]','{"hold_active":true,"hold_reason":"waiting part"}')::text$q$) IS NOT NULL;

-- The exact shape the sheet's importPlan_() builds (Code.gs v5), one per line.
\set LINES '''[{"id":"EM-202612111015-aa0001","action":"📝 Note","handler":"machine_append_history","machine":"SN-E1","from":"","to":"","detail":"motor fitted","who":"👤 Ravi Kumar","at":"2026-12-11T04:45:00.000Z"},{"id":"EM-202612111020-aa0002","action":"⛔ Hold","handler":"handleSetMachineHold (on)","machine":"SN-E1","from":"","to":"","detail":"belt missing","who":"👤 Ravi Kumar","at":"2026-12-11T04:50:00.000Z"},{"id":"EM-202612111010-aa0003","action":"▶️ Release hold","handler":"machine_release_hold","machine":"SN-E2 (#2)","from":"","to":"","detail":"part arrived","who":"👤 ravi kumar","at":"2026-12-11T04:40:00.000Z"},{"id":"EM-202612111030-aa0004","action":"✅ Accept","handler":"handleAcceptHandover","machine":"SN-E1","from":"","to":"","detail":"","who":"👤 Ravi Kumar","at":"2026-12-11T05:00:00.000Z"},{"id":"EM-202612111031-aa0005","action":"📝 Note","handler":"machine_append_history","machine":"SN-NOPE","from":"","to":"","detail":"x","who":"👤 Ravi Kumar","at":"2026-12-11T05:01:00.000Z"},{"id":"EM-202612111032-aa0006","action":"📝 Note","handler":"machine_append_history","machine":"SN-E3","from":"","to":"","detail":"other dept note","who":"👤 Ravi Kumar","at":"2026-12-11T05:02:00.000Z"},{"id":"EM-202612111033-aa0007","action":"📝 Note","handler":"machine_append_history","machine":"SN-E1","from":"","to":"","detail":"by a stranger","who":"👤 Nobody Here","at":"2026-12-11T05:03:00.000Z"},{"id":"EM-202612111034-aa0008","action":"📝 Note","handler":"machine_append_history","machine":"SN-E1","from":"","to":"","detail":"disabled user","who":"👤 Old Hand","at":"2026-12-11T05:04:00.000Z"},{"id":"EM-202612111035-aa0009","action":"➡️ Finish & Transfer","handler":"handleFinishTransfer","machine":"SN-E1","from":"🔧 Assembly","to":"⚙️ Mechanical","detail":"done","who":"👤 Ravi Kumar","at":"2026-12-11T05:05:00.000Z"},{"id":"EM-202612111036-aa0010","action":"🚀 Teleport","handler":"?","machine":"SN-E1","from":"","to":"","detail":"","who":"👤 Ravi Kumar","at":"2026-12-11T05:06:00.000Z"},{"action":"📝 Note","machine":"SN-E1","detail":"no id","who":"👤 Ravi Kumar"}]'''

-- ── 1. auth ───────────────────────────────────────────────────────────────────
SELECT pg_temp.chk('1 wrong key is refused (42501)',
  pg_temp.q_anon($q$SELECT public.mt_emergency_import('wrong-key-0123456789012345678901234567890123', '[]'::jsonb, true)::text$q$) = 'ERR 42501');
SELECT pg_temp.chk('1 revoked key is refused (42501)',
  pg_temp.q_anon(format($q$SELECT public.mt_emergency_import(%L, '[]'::jsonb, false)::text$q$, :KEY2)) = 'ERR 42501');
SELECT pg_temp.chk('1 short / null key is refused',
  pg_temp.q_anon($q$SELECT public.mt_emergency_import(NULL, '[]'::jsonb, true)::text$q$) = 'ERR 42501');
SELECT pg_temp.chk('1 a list that is not JSON lines is refused (22023)',
  pg_temp.q_anon(format($q$SELECT public.mt_emergency_import(%L, '"x"'::jsonb, true)::text$q$, :KEY)) = 'ERR 22023');

-- ── 2. anon cannot reach the internals ────────────────────────────────────────
SELECT pg_temp.chk('2 anon cannot call mt_emergency_who',
  pg_temp.q_anon($q$SELECT public.mt_emergency_who('Ravi Kumar')::text$q$) = 'ERR 42501');
SELECT pg_temp.chk('2 anon cannot call mt_emergency_apply_one',
  pg_temp.q_anon($q$SELECT public.mt_emergency_apply_one(NULL, 1001, 'note', 'x', 'EM-1-abc', NULL)::text$q$) = 'ERR 42501');
SELECT pg_temp.chk('2 authenticated cannot call mt_emergency_apply_one',
  pg_temp.q_user(:PRD, $q$SELECT public.mt_emergency_apply_one(NULL, 1001, 'note', 'x', 'EM-1-abc', NULL)::text$q$) = 'ERR 42501');
SELECT pg_temp.chk('2 anon cannot call mt_sheet_auth',
  pg_temp.q_anon(format($q$SELECT public.mt_sheet_auth(%L)::text$q$, :KEY)) = 'ERR 42501');
SELECT pg_temp.chk('2 anon cannot read mt_emergency_imports',
  pg_temp.q_anon($q$SELECT count(*)::text FROM public.mt_emergency_imports$q$) = 'ERR 42501');
SELECT pg_temp.chk('2 anon cannot insert into mt_emergency_imports',
  pg_temp.q_anon($q$INSERT INTO public.mt_emergency_imports(entry_id,payload,status) VALUES ('EM-x-000001','{}','applied') RETURNING 'x'$q$) = 'ERR 42501');
SELECT pg_temp.chk('2 authenticated cannot insert into mt_emergency_imports',
  pg_temp.q_user(:SA, $q$INSERT INTO public.mt_emergency_imports(entry_id,payload,status) VALUES ('EM-x-000001','{}','applied') RETURNING 'x'$q$) LIKE 'ERR %');
SELECT pg_temp.chk('2 anon may execute mt_emergency_import (the sheet entry point)',
  has_function_privilege('anon', 'public.mt_emergency_import(text,jsonb,boolean)', 'EXECUTE'));

-- ── 3. dry run writes nothing ─────────────────────────────────────────────────
CREATE TEMP TABLE t_fp (name text, v text);
GRANT ALL ON t_fp TO PUBLIC;
INSERT INTO t_fp SELECT 'before', pg_temp.fp();
INSERT INTO t_out SELECT 'dry', pg_temp.q_anon(format($q$SELECT public.mt_emergency_import(%L, %L::jsonb)::text$q$, :KEY, :LINES))::jsonb;
SELECT pg_temp.chk('3 dry run is the default and says so', (SELECT (v ->> 'dry_run')::boolean FROM t_out WHERE name = 'dry'));
SELECT pg_temp.chk('3 dry run changed nothing (machines, audit, import rows, hand-overs)',
  (SELECT v FROM t_fp WHERE name = 'before') = pg_temp.fp());
SELECT pg_temp.chk('3 dry run predicts: note applied', pg_temp.st('dry', 'EM-202612111015-aa0001') = 'applied');
SELECT pg_temp.chk('3 dry run predicts: hold applied', pg_temp.st('dry', 'EM-202612111020-aa0002') = 'applied');
SELECT pg_temp.chk('3 dry run predicts: release applied', pg_temp.st('dry', 'EM-202612111010-aa0003') = 'applied');
SELECT pg_temp.chk('3 dry run predicts: accept needs review', pg_temp.st('dry', 'EM-202612111030-aa0004') = 'needs_review');
SELECT pg_temp.chk('3 dry run: machine 1001 not on hold, 1002 still on hold',
  (SELECT NOT hold_active FROM public.machine_log WHERE id = 1001) AND (SELECT hold_active FROM public.machine_log WHERE id = 1002));

-- ── 4. live run applies ───────────────────────────────────────────────────────
INSERT INTO t_out SELECT 'live', pg_temp.q_anon(format($q$SELECT public.mt_emergency_import(%L, %L::jsonb, false)::text$q$, :KEY, :LINES))::jsonb;
SELECT pg_temp.chk('4 live run is not a dry run', (SELECT NOT (v ->> 'dry_run')::boolean FROM t_out WHERE name = 'live'));
SELECT pg_temp.chk('4 live statuses equal the dry-run prediction',
  (SELECT jsonb_agg(e - 'note' ORDER BY e ->> 'id') FROM t_out, jsonb_array_elements(v -> 'results') e WHERE name = 'dry')
  = (SELECT jsonb_agg(e - 'note' ORDER BY e ->> 'id') FROM t_out, jsonb_array_elements(v -> 'results') e WHERE name = 'live'));
SELECT pg_temp.chk('4 processed oldest first (release 04:40 before note 04:45)',
  (SELECT v -> 'results' -> 0 ->> 'id' FROM t_out WHERE name = 'live') = 'EM-202612111010-aa0003');
SELECT pg_temp.chk('4 note applied: one history line by Ravi Kumar with the Entry ID',
  pg_temp.st('live', 'EM-202612111015-aa0001') = 'applied'
  AND (SELECT count(*) FROM public.machine_log m, jsonb_array_elements(m.history) h
        WHERE m.id = 1001 AND h ->> 'entryId' = 'EM-202612111015-aa0001' AND h ->> 'note' LIKE 'Note by Ravi Kumar: motor fitted%') = 1);
SELECT pg_temp.chk('4 hold applied through the 063/055 path: on hold, reason, hold_by = Ravi',
  pg_temp.st('live', 'EM-202612111020-aa0002') = 'applied'
  AND (SELECT hold_active AND hold_reason = 'belt missing' AND hold_by = :PRD::uuid AND hold_at IS NOT NULL FROM public.machine_log WHERE id = 1001));
SELECT pg_temp.chk('4 hold wrote the app''s machine_hold_set audit row as Ravi',
  (SELECT count(*) FROM public.audit_log WHERE type = 'machine_hold_set' AND serial_no = 'SN-E1' AND user_id = :PRD::uuid
     AND details ->> 'entryId' = 'EM-202612111020-aa0002') = 1);
SELECT pg_temp.chk('4 release applied through machine_release_hold (082), its audit row too',
  pg_temp.st('live', 'EM-202612111010-aa0003') = 'applied'
  AND (SELECT NOT hold_active AND hold_reason IS NULL FROM public.machine_log WHERE id = 1002)
  AND (SELECT count(*) FROM public.audit_log WHERE type = 'machine_hold_released' AND serial_no = 'SN-E2' AND user_id = :PRD::uuid) = 1);
SELECT pg_temp.chk('4 accept -> needs_review, no hand-over or stage change',
  pg_temp.st('live', 'EM-202612111030-aa0004') = 'needs_review'
  AND (SELECT stage = 'Assembly' AND current_department = 'Assembly' AND pending_handover_id IS NULL FROM public.machine_log WHERE id = 1001)
  AND (SELECT count(*) FROM public.handover_events WHERE machine_id IN (1001, 1002, 1003)) = 0);
SELECT pg_temp.chk('4 finish & transfer -> needs_review', pg_temp.st('live', 'EM-202612111035-aa0009') = 'needs_review');
SELECT pg_temp.chk('4 unmapped action -> needs_review', pg_temp.st('live', 'EM-202612111036-aa0010') = 'needs_review');
SELECT pg_temp.chk('4 bad serial is refused', pg_temp.st('live', 'EM-202612111031-aa0005') = 'refused');
SELECT pg_temp.chk('4 locked dept rule still applies: Assembly user on a Mechanical machine -> needs_review, history untouched',
  pg_temp.st('live', 'EM-202612111032-aa0006') = 'needs_review'
  AND (SELECT history = '[]'::jsonb FROM public.machine_log WHERE id = 1003));
SELECT pg_temp.chk('4 unknown Who is refused', pg_temp.st('live', 'EM-202612111033-aa0007') = 'refused');
SELECT pg_temp.chk('4 disabled Who is refused', pg_temp.st('live', 'EM-202612111034-aa0008') = 'refused');
SELECT pg_temp.chk('4 a line without an Entry ID is refused and not recorded',
  (SELECT count(*) FROM t_out, jsonb_array_elements(v -> 'results') e WHERE name = 'live' AND e ->> 'id' IS NULL AND e ->> 'status' = 'refused') = 1);
SELECT pg_temp.chk('4 counts: 3 applied, 4 needs_review, 4 refused',
  (SELECT v -> 'counts' FROM t_out WHERE name = 'live') = '{"applied":3,"needs_review":4,"refused":4,"duplicate":0}'::jsonb);
SELECT pg_temp.chk('4 one import row per Entry ID (10)', (SELECT count(*) FROM public.mt_emergency_imports) = 10);
SELECT pg_temp.chk('4 one mt_emergency_import audit row per Entry ID (10)',
  (SELECT count(*) FROM public.audit_log WHERE type = 'mt_emergency_import') = 10);
SELECT pg_temp.chk('4 audit row carries the acting user and the line',
  (SELECT user_id = :PRD::uuid AND user_name = 'Ravi Kumar' AND details -> 'line' ->> 'detail' = 'motor fitted'
     FROM public.audit_log WHERE type = 'mt_emergency_import' AND details ->> 'entryId' = 'EM-202612111015-aa0001'));
SELECT pg_temp.chk('4 the request claims are restored after the run (no user left behind)',
  COALESCE(current_setting('request.jwt.claim.sub', true), '') = '');

-- ── 5. second run with the same IDs does nothing ──────────────────────────────
INSERT INTO t_fp SELECT 'after_live', pg_temp.fp();
INSERT INTO t_out SELECT 'again', pg_temp.q_anon(format($q$SELECT public.mt_emergency_import(%L, %L::jsonb, false)::text$q$, :KEY, :LINES))::jsonb;
SELECT pg_temp.chk('5 re-run: every ID is a duplicate (the id-less line is refused again)',
  (SELECT v -> 'counts' FROM t_out WHERE name = 'again') = '{"applied":0,"needs_review":0,"refused":1,"duplicate":10}'::jsonb);
SELECT pg_temp.chk('5 re-run changed nothing', (SELECT v FROM t_fp WHERE name = 'after_live') = pg_temp.fp());
SELECT pg_temp.chk('5 re-run as a single object (one line per call, as the sheet sends) is a duplicate too',
  (pg_temp.q_anon(format($q$SELECT public.mt_emergency_import(%L, %L::jsonb, false)::text$q$, :KEY,
     '{"id":"EM-202612111020-aa0002","action":"⛔ Hold","machine":"SN-E1","detail":"belt missing","who":"👤 Ravi Kumar"}'))::jsonb
     -> 'results' -> 0 ->> 'status') = 'duplicate');
SELECT pg_temp.chk('5 a dry run of a seen ID also says duplicate',
  (pg_temp.q_anon(format($q$SELECT public.mt_emergency_import(%L, %L::jsonb, true)::text$q$, :KEY,
     '[{"id":"EM-202612111015-aa0001","action":"📝 Note","machine":"SN-E1","detail":"m","who":"👤 Ravi Kumar"}]'))::jsonb
     -> 'results' -> 0 ->> 'status') = 'duplicate');
SELECT pg_temp.chk('5 the same line twice in ONE call is applied once',
  (pg_temp.q_anon(format($q$SELECT public.mt_emergency_import(%L, %L::jsonb, false)::text$q$, :KEY,
     '[{"id":"EM-202612111040-bb0001","action":"📝 Note","machine":"SN-E1","detail":"twice","who":"👤 Ravi Kumar"},{"id":"EM-202612111040-bb0001","action":"📝 Note","machine":"SN-E1","detail":"twice","who":"👤 Ravi Kumar"}]'))::jsonb
     -> 'counts') = '{"applied":1,"needs_review":0,"refused":0,"duplicate":1}'::jsonb);

-- ── 5b. a dry run sees the batch as a whole (Release after a Hold of the same machine) ──
INSERT INTO t_fp SELECT 'before_5b', pg_temp.fp();
INSERT INTO t_out SELECT 'dry_seq', pg_temp.q_anon(format($q$SELECT public.mt_emergency_import(%L, %L::jsonb, true)::text$q$, :KEY,
  '[{"id":"EM-202612111050-cc0001","action":"⛔ Hold","machine":"SN-E2","detail":"qc","who":"👤 Ravi Kumar","at":"2026-12-11T05:20:00.000Z"},{"id":"EM-202612111051-cc0002","action":"▶️ Release hold","machine":"SN-E2","detail":"qc done","who":"👤 Ravi Kumar","at":"2026-12-11T05:21:00.000Z"}]'))::jsonb;
SELECT pg_temp.chk('5b dry run predicts Hold then Release of the same machine both applied',
  pg_temp.st('dry_seq', 'EM-202612111050-cc0001') = 'applied' AND pg_temp.st('dry_seq', 'EM-202612111051-cc0002') = 'applied');
SELECT pg_temp.chk('5b that dry run wrote nothing', (SELECT v FROM t_fp WHERE name = 'before_5b') = pg_temp.fp());
INSERT INTO t_out SELECT 'live_seq', pg_temp.q_anon(format($q$SELECT public.mt_emergency_import(%L, %L::jsonb, false)::text$q$, :KEY,
  '[{"id":"EM-202612111050-cc0001","action":"⛔ Hold","machine":"SN-E2","detail":"qc","who":"👤 Ravi Kumar","at":"2026-12-11T05:20:00.000Z"},{"id":"EM-202612111051-cc0002","action":"▶️ Release hold","machine":"SN-E2","detail":"qc done","who":"👤 Ravi Kumar","at":"2026-12-11T05:21:00.000Z"}]'))::jsonb;
SELECT pg_temp.chk('5b the live run does exactly what the dry run said',
  (SELECT v -> 'results' FROM t_out WHERE name = 'dry_seq') = (SELECT v -> 'results' FROM t_out WHERE name = 'live_seq')
  AND (SELECT NOT hold_active FROM public.machine_log WHERE id = 1002));

-- ── 6. the record is append-only and Super Admin read only ───────────────────
-- UPDATE / DELETE refused even as the superuser (reject_immutable_change, 012)
DO $$ BEGIN
  BEGIN UPDATE public.mt_emergency_imports SET status = 'applied' WHERE status = 'refused';
        PERFORM pg_temp.chk('6 UPDATE refused', false);
  EXCEPTION WHEN check_violation THEN PERFORM pg_temp.chk('6 UPDATE refused', true); END;
  BEGIN DELETE FROM public.mt_emergency_imports;
        PERFORM pg_temp.chk('6 DELETE refused', false);
  EXCEPTION WHEN check_violation THEN PERFORM pg_temp.chk('6 DELETE refused', true); END;
END $$;
SELECT pg_temp.chk('6 Super Admin reads every import row',
  pg_temp.q_user(:SA, $q$SELECT count(*)::text FROM public.mt_emergency_imports$q$) = '13');
SELECT pg_temp.chk('6 a Production user reads none',
  pg_temp.q_user(:PRD, $q$SELECT count(*)::text FROM public.mt_emergency_imports$q$) = '0');

-- ── 7. nothing existing was changed by 100 ───────────────────────────────────
SELECT pg_temp.chk('7 machine_append_history / machine_release_hold keep their grants (anon no, authenticated yes)',
  NOT has_function_privilege('anon', 'public.machine_append_history(bigint,jsonb,jsonb,text,jsonb)', 'EXECUTE')
  AND has_function_privilege('authenticated', 'public.machine_release_hold(bigint,text,text)', 'EXECUTE')
  AND NOT has_function_privilege('anon', 'public.machine_release_hold(bigint,text,text)', 'EXECUTE'));

-- ── 8. rollback drops only the functions, keeps the record ───────────────────
\ir ../../supabase/migrations/100_mt_emergency_import_rollback.sql
SELECT pg_temp.chk('8 rollback drops the three functions',
  to_regprocedure('public.mt_emergency_import(text,jsonb,boolean)') IS NULL
  AND to_regprocedure('public.mt_emergency_who(text)') IS NULL
  AND to_regprocedure('public.mt_emergency_apply_one(uuid,bigint,text,text,text,timestamptz)') IS NULL);
SELECT pg_temp.chk('8 rollback keeps the import record', (SELECT count(*) FROM public.mt_emergency_imports) = 13);

SELECT CASE WHEN count(*) FILTER (WHERE NOT ok) = 0 THEN 'PASSED ' ELSE 'FAILED ' END || count(*) FILTER (WHERE ok) || '/' || count(*) FROM t_results;
SELECT 'FAIL ' || name FROM t_results WHERE NOT ok;
