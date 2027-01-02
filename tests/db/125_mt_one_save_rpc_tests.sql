-- Tests for migration 125: ONE server call for Finish & Transfer and Accept (owner 2027-01-01 16:08 IST).
--   bash tests/db/build_local_db.sh 125
--   su postgres -c "psql -q -d erp_test -f tests/db/125_mt_one_save_rpc_tests.sql" 2>&1 | grep -E "FAIL|PASSED|FAILED"
-- Also proves PARITY: every refusal of the one-call path is also a refusal of today's request-by-request path
-- (same user, same row), and every allowed send / accept is allowed by both.
\set ON_ERROR_STOP off
\pset format unaligned
\pset tuples_only on
CREATE TEMP TABLE t_results (name text, ok boolean);
GRANT ALL ON t_results TO authenticated;
CREATE OR REPLACE FUNCTION pg_temp.chk(p_name text, p_ok boolean) RETURNS void LANGUAGE plpgsql AS $$
BEGIN INSERT INTO t_results VALUES (p_name, coalesce(p_ok,false));
      RAISE NOTICE '%  %', CASE WHEN coalesce(p_ok,false) THEN 'PASS' ELSE 'FAIL' END, p_name; END $$;
-- Run SQL as a signed-in user; returns the text answer or 'ERR <sqlstate>'. Each call is its own sub-transaction.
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
GRANT EXECUTE ON FUNCTION pg_temp.chk(text, boolean) TO authenticated;

\set SA   '''e0000000-0000-0000-0000-000000000001'''
\set ASM  '''e0000000-0000-0000-0000-000000000003'''
\set MEC  '''e0000000-0000-0000-0000-000000000004'''
\set ELE  '''e0000000-0000-0000-0000-000000000006'''
\set OFF  '''e0000000-0000-0000-0000-000000000007'''
\set FTO  '''e0000000-0000-0000-0000-000000000010'''
\set TRI  '''e0000000-0000-0000-0000-000000000011'''
INSERT INTO public.roles (key, label, pages, actions) VALUES ('ft_only_125', 'Finish only (test)', '["machines"]',
  '{"machines": {"accept": false, "finishTransfer": true, "updateStage": false, "configDept": false}}');
INSERT INTO auth.users (id, email) VALUES (:SA,'sa@t'),(:ASM,'asm@t'),(:MEC,'mec@t'),(:ELE,'ele@t'),(:OFF,'off@t'),(:FTO,'fto@t'),(:TRI,'tri@t');
UPDATE public.users SET role_key='super_admin', status='active' WHERE id=:SA;
UPDATE public.users SET role_key='dept_staff',  status='active',   departments='{Assembly}'   WHERE id=:ASM;
UPDATE public.users SET role_key='dept_staff',  status='active',   departments='{Mechanical}' WHERE id=:MEC;
UPDATE public.users SET role_key='dept_staff',  status='active',   departments='{Electrical}' WHERE id=:ELE;
UPDATE public.users SET role_key='dept_staff',  status='disabled', departments='{Mechanical}' WHERE id=:OFF;
UPDATE public.users SET role_key='ft_only_125', status='active',   departments='{Mechanical}' WHERE id=:FTO;
UPDATE public.users SET role_key='dept_staff',  status='active',   departments='{Trial}'      WHERE id=:TRI;

INSERT INTO public.machine_log (id,bom_key,bom_label,serial_no,stage,status,created_date,history,current_department) VALUES
 (1251,'M-10','K','SN-1251','Mechanical','active',current_date,'[]','Mechanical'),
 (1252,'M-10','K','SN-1252','Mechanical','active',current_date,'[]','Mechanical'),
 (1253,'M-10','K','SN-1253','Mechanical','active',current_date,'[]','Mechanical'),
 (1254,'M-10','K','SN-1254','Electrical','active',current_date,'[]','Electrical'),
 (1255,'M-10','K','SN-1255','Mechanical','active',current_date,'[]','Mechanical'),
 (1256,'M-10','K','SN-1256','Electrical','active',current_date,'[]','Electrical'),
 (1257,'M-10','K','SN-1257','Trial','active',current_date,'[]','Trial'),
 (1258,'M-10','K','SN-1258','Mechanical','active',current_date,'[]','Mechanical');
UPDATE public.machine_log SET hold_active = true, hold_reason = 'Part not arrived' WHERE id = 1253;

-- The payload the app sends (src/modules/machine-tracker/oneSave.js finishRpcPayload).
CREATE OR REPLACE FUNCTION pg_temp.fin_payload(p_uid text, p_mid bigint, p_from text, p_to text, p_exp text, p_extra jsonb DEFAULT '{}') RETURNS jsonb LANGUAGE sql AS $f$
  SELECT jsonb_build_object(
    'machine_id', p_mid, 'from_department', p_from, 'expected_stage', p_exp,
    'handover', jsonb_build_object('machine_id', p_mid, 'bom_key', 'M-10', 'serial_no', 'SN-' || p_mid, 'from_department', p_from,
        'to_department', p_to, 'sent_by', p_uid, 'sent_by_signature_id', NULL, 'expected_duration_minutes', 60, 'actual_duration_minutes', 50,
        'overrun_narration', NULL, 'accept_timeout_minutes', 120, 'status', 'pending', 'worked_by', NULL, 'worked_by_snapshot', NULL,
        'main_employee_id', p_uid, 'main_employee_ref', p_uid, 'main_employee_name', 'Tester', 'main_employee_signature_id', NULL,
        'main_employee_signature_svg', '<svg>s</svg>', 'release_required', false),
    'signature_svg', '<svg>s</svg>',
    'history_entry', jsonb_build_object('stage', p_from, 'date', '02 Jan 2027', 'note', 'Finished ' || p_from || ' → ' || p_to || ' (awaiting accept)'),
    'audits', jsonb_build_array(
        jsonb_build_object('type', 'handover_sent', 'module', 'Machine', 'action', 'Handover sent: M-10', 'ref', 'M-10', 'serial_no', 'SN-' || p_mid,
                           'details', jsonb_build_object('machineId', p_mid, 'handoverId', NULL)),
        jsonb_build_object('type', 'handover_overrun_narrated', 'module', 'Machine', 'action', 'Overrun narration recorded for handover {{handoverId}}',
                           'ref', 'M-10', 'details', jsonb_build_object('handoverId', NULL, 'narration', 'late part'))),
    'checklist', jsonb_build_object(
        'row', jsonb_build_object('machine_id', p_mid, 'department', p_from, 'template_id', NULL, 'template_version', 1, 'template_name', 'BT',
                                  'answers', '[{"label":"Bolts","checked":false,"reason":"no bolts"}]'::jsonb, 'submitted_by', p_uid, 'stage', 'before_dispatch', 'bom_key', 'M-10'),
        'audit', jsonb_build_object('type', 'checklist_submitted_finish', 'module', 'Machine', 'action', 'Checklist submitted (Before Dispatch)', 'ref', 'M-10',
                                    'details', jsonb_build_object('handoverId', NULL, 'items', 1))),
    'jobs', jsonb_build_array(
        jsonb_build_object('row', jsonb_build_object('machine_id', p_mid, 'raised_in_department', p_from, 'assigned_department', p_from, 'raised_by', p_uid,
                              'description', 'Bolts — no bolts', 'kind', 'owed', 'reason', 'no bolts', 'critical', false, 'part_serial_no', ''),
                           'audit', jsonb_build_object('type', 'pending_item_raised', 'module', 'Machine', 'action', 'Job owed by ' || p_from, 'ref', 'M-10',
                              'details', jsonb_build_object('itemId', NULL, 'handoverId', NULL, 'kind', 'owed'))),
        jsonb_build_object('row', jsonb_build_object('machine_id', p_mid, 'raised_in_department', p_from, 'assigned_department', 'Stores', 'raised_by', p_uid,
                              'description', 'Motor on order', 'kind', 'owed', 'item_code', 'MOT-1', 'qty', 1, 'critical', false, 'part_serial_no', ''),
                           'audit', jsonb_build_object('type', 'pending_item_raised', 'module', 'Machine', 'action', 'Job owed by Stores', 'ref', 'M-10',
                              'details', jsonb_build_object('itemId', NULL, 'handoverId', NULL, 'kind', 'owed')))))
  || p_extra $f$;
CREATE OR REPLACE FUNCTION pg_temp.fin(p_uid text, p_payload jsonb) RETURNS text LANGUAGE sql AS $f$
  SELECT pg_temp.q_user(p_uid, format('SELECT public.mt_finish_transfer_v1(%L::jsonb)::text', p_payload)) $f$;
-- Accept payload (oneSave.js acceptRpcPayload).
CREATE OR REPLACE FUNCTION pg_temp.acc_payload(p_uid text, p_hid bigint, p_to text, p_from text, p_mid bigint) RETURNS jsonb LANGUAGE sql AS $f$
  SELECT jsonb_build_object('handover_id', p_hid,
    'accept', jsonb_build_object('accepted_by', p_uid, 'accepted_by_signature_id', NULL, 'accepted_at', now(), 'accepted_by_team_snapshot', '[{"name":"Ravi"}]'::jsonb,
                                 'accepted_signature_svg', '<svg>a</svg>', 'accepted_by_name', 'Ravi', 'accepted_in_department', p_to),
    'history_entry', jsonb_build_object('stage', p_to, 'date', '02 Jan 2027', 'by', 'Ravi', 'department', p_to, 'handoverId', p_hid, 'signed', true, 'note', 'Accepted into ' || p_to || ' by Ravi'),
    'machine_updates', jsonb_build_object('stage', p_to, 'status', CASE WHEN p_to = 'Ready' THEN 'completed' ELSE 'active' END, 'current_department', p_to,
                                          'department_entered_at', now(), 'pending_handover_id', NULL),
    'audit', jsonb_build_object('type', 'handover_accepted', 'module', 'Machine', 'action', 'Handover accepted: M-10', 'ref', 'M-10', 'details', jsonb_build_object('handoverId', p_hid)),
    'jobs', jsonb_build_array(jsonb_build_object('key', 'fault:oil', 'row', jsonb_build_object('machine_id', p_mid, 'raised_in_department', p_from, 'assigned_department', p_from,
              'kind', 'fault', 'raised_by', p_uid, 'description', 'Oil leak', 'critical', false, 'part_serial_no', ''),
              'audit', jsonb_build_object('type', 'pending_item_raised', 'module', 'Machine', 'action', 'Pending item raised: Oil leak', 'ref', 'M-10', 'details', jsonb_build_object('handoverId', p_hid)))),
    'checklist', jsonb_build_object('row', jsonb_build_object('machine_id', p_mid, 'department', p_to, 'template_name', 'BR', 'answers', '[]'::jsonb, 'submitted_by', p_uid, 'stage', 'before_receive', 'bom_key', 'M-10'),
                                    'audit', jsonb_build_object('type', 'checklist_submitted_accept', 'module', 'Machine', 'action', 'Checklist submitted (Before Receive)', 'ref', 'M-10', 'details', jsonb_build_object('handoverId', p_hid))),
    'rating', jsonb_build_object('row', jsonb_build_object('machine_id', p_mid, 'department', p_from, 'rating', 4, 'calculation_log', '{"rating":4}'::jsonb),
                                 'audit', jsonb_build_object('type', 'department_rated', 'module', 'Machine', 'action', p_from || ' rated 4', 'ref', 'M-10', 'details', '{}'::jsonb))) $f$;
CREATE OR REPLACE FUNCTION pg_temp.acc(p_uid text, p_payload jsonb) RETURNS text LANGUAGE sql AS $f$
  SELECT pg_temp.q_user(p_uid, format('SELECT public.mt_accept_handover_v1(%L::jsonb)::text', p_payload)) $f$;

-- ── Grants ──────────────────────────────────────────────────────────────────
SELECT pg_temp.chk('anon cannot execute mt_finish_transfer_v1', NOT has_function_privilege('anon', 'public.mt_finish_transfer_v1(jsonb)', 'EXECUTE'));
SELECT pg_temp.chk('anon cannot execute mt_accept_handover_v1', NOT has_function_privilege('anon', 'public.mt_accept_handover_v1(jsonb)', 'EXECUTE'));
SELECT pg_temp.chk('anon cannot execute the helpers', NOT has_function_privilege('anon', 'mt_rpc.insert_row(text,jsonb,boolean)', 'EXECUTE') AND NOT has_function_privilege('anon', 'mt_rpc.audit(jsonb,bigint,bigint)', 'EXECUTE'));
SELECT pg_temp.chk('PUBLIC has no EXECUTE (only authenticated is granted)', NOT EXISTS (SELECT 1 FROM pg_proc p, aclexplode(p.proacl) a WHERE p.proname IN ('mt_finish_transfer_v1','mt_accept_handover_v1','insert_row','audit') AND p.pronamespace IN ('public'::regnamespace,'mt_rpc'::regnamespace) AND a.grantee = 0));
SELECT pg_temp.chk('authenticated may execute both', has_function_privilege('authenticated', 'public.mt_finish_transfer_v1(jsonb)', 'EXECUTE') AND has_function_privilege('authenticated', 'public.mt_accept_handover_v1(jsonb)', 'EXECUTE'));
SELECT pg_temp.chk('both are SECURITY INVOKER with a fixed search_path (caller''s RLS decides)',
  (SELECT bool_and(NOT prosecdef AND proconfig::text LIKE '%search_path=public%') FROM pg_proc WHERE proname IN ('mt_finish_transfer_v1','mt_accept_handover_v1','insert_row','audit') AND pronamespace IN ('public'::regnamespace,'mt_rpc'::regnamespace)));
SELECT pg_temp.chk('mt_rpc schema is not usable by anon', NOT has_schema_privilege('anon', 'mt_rpc', 'USAGE'));
SELECT pg_temp.chk('insert_row refuses a table outside the whitelist', pg_temp.q_user(:SA, $q$SELECT mt_rpc.insert_row('users', '{"username":"x"}')::text$q$) = 'ERR 42501');

-- ── Finish & Transfer refusals (and parity with the direct path) ───────────
SELECT pg_temp.chk('no session is refused', pg_temp.q_user('', format('SELECT public.mt_finish_transfer_v1(%L::jsonb)::text', pg_temp.fin_payload(:MEC,1252,'Mechanical','Electrical','Mechanical'))) = 'ERR 42501');
SELECT pg_temp.chk('a disabled login is refused', pg_temp.fin(:OFF, pg_temp.fin_payload(:OFF,1252,'Mechanical','Electrical','Mechanical')) = 'ERR 42501');
SELECT pg_temp.chk('Assembly staff cannot send a Mechanical machine (one call)', pg_temp.fin(:ASM, pg_temp.fin_payload(:ASM,1252,'Mechanical','Electrical','Mechanical')) LIKE 'ERR %');
SELECT pg_temp.chk('…and the direct insert is refused too (parity)', pg_temp.q_user(:ASM, $q$WITH i AS (INSERT INTO public.handover_events (machine_id,bom_key,from_department,to_department,sent_by,expected_duration_minutes,actual_duration_minutes,accept_timeout_minutes,status) VALUES (1252,'M-10','Mechanical','Electrical',auth.uid(),60,50,120,'pending') RETURNING id) SELECT count(*)::text FROM i$q$) LIKE 'ERR %');
SELECT pg_temp.chk('nothing was left behind by the refused send (all or nothing)', (SELECT count(*) FROM public.handover_events WHERE machine_id = 1252) = 0 AND (SELECT jsonb_array_length(history) FROM public.machine_log WHERE id = 1252) = 0 AND (SELECT count(*) FROM public.pending_handover_items WHERE machine_id = 1252) = 0);
SELECT pg_temp.chk('a held machine is refused (hold guard still runs)', pg_temp.fin(:MEC, pg_temp.fin_payload(:MEC,1253,'Mechanical','Electrical','Mechanical')) LIKE 'ERR %');
SELECT pg_temp.chk('…no hand-over for the held machine', (SELECT count(*) FROM public.handover_events WHERE machine_id = 1253) = 0);
SELECT pg_temp.chk('a hand-over for another machine id is refused', pg_temp.fin(:MEC, pg_temp.fin_payload(:MEC,1252,'Mechanical','Electrical','Mechanical') || '{"machine_id": 1255}') = 'ERR 22023');
SELECT pg_temp.chk('sent_by of someone else is refused by the existing insert policy', pg_temp.fin(:MEC, jsonb_set(pg_temp.fin_payload(:MEC,1252,'Mechanical','Electrical','Mechanical'), '{handover,sent_by}', to_jsonb(:ELE::text))) LIKE 'ERR %');
SELECT pg_temp.chk('the narration CHECK still applies (overrun without a narration)', pg_temp.fin(:MEC, jsonb_set(pg_temp.fin_payload(:MEC,1252,'Mechanical','Electrical','Mechanical'), '{handover,actual_duration_minutes}', '90')) = 'ERR 23514');
SELECT pg_temp.chk('stale sender: the machine moved on → code stale with the new stage',
  (pg_temp.fin(:SA, pg_temp.fin_payload(:SA,1254,'Mechanical','Trial','Mechanical'))::jsonb) @> '{"ok":false,"code":"stale","stage":"Electrical"}');

-- ── Finish & Transfer: the full send in one call ────────────────────────────
CREATE TEMP TABLE t_fin AS SELECT pg_temp.fin(:MEC, pg_temp.fin_payload(:MEC,1251,'Mechanical','Electrical','Mechanical') || '{"handover_extra_ignored":1}') AS r;
GRANT ALL ON t_fin TO authenticated;
SELECT pg_temp.chk('Mechanical staff sends 1251 in one call', (SELECT r FROM t_fin) NOT LIKE 'ERR%' AND ((SELECT r FROM t_fin)::jsonb ->> 'ok')::boolean);
CREATE TEMP TABLE t_hid AS SELECT ((r::jsonb)->'handover'->>'id')::bigint AS hid FROM t_fin;
SELECT pg_temp.chk('hand-over row is pending, from the caller', EXISTS (SELECT 1 FROM public.handover_events h, t_hid WHERE h.id = t_hid.hid AND h.status = 'pending' AND h.sent_by = :MEC AND h.to_department = 'Electrical'));
SELECT pg_temp.chk('machine is linked to the hand-over, stage unchanged, one history line', EXISTS (SELECT 1 FROM public.machine_log m, t_hid WHERE m.id = 1251 AND m.pending_handover_id = t_hid.hid AND m.stage = 'Mechanical' AND jsonb_array_length(m.history) = 1 AND m.history->0->>'note' LIKE 'Finished Mechanical%'));
SELECT pg_temp.chk('signature saved for the caller and referenced on the hand-over', EXISTS (SELECT 1 FROM public.employee_signatures s, public.handover_events h, t_hid WHERE s.user_id = :MEC AND h.id = t_hid.hid AND h.main_employee_signature_id = s.id));
SELECT pg_temp.chk('checklist response saved on the hand-over', (SELECT count(*) FROM public.checklist_responses c, t_hid WHERE c.handover_id = t_hid.hid AND c.stage = 'before_dispatch' AND c.submitted_by = :MEC) = 1);
SELECT pg_temp.chk('both owed jobs saved on the hand-over', (SELECT count(*) FROM public.pending_handover_items p, t_hid WHERE p.raised_in_handover_id = t_hid.hid AND p.kind = 'owed') = 2);
SELECT pg_temp.chk('answers: checklist ok, 2 jobs ok, 2 audits true', (SELECT (r::jsonb) @> '{"checklist":{"ok":true,"audit_ok":true},"audits":[true,true]}' AND jsonb_array_length((r::jsonb)->'jobs') = 2 AND (r::jsonb)->'jobs'->0->>'ok' = 'true' AND (r::jsonb)->'jobs'->1->>'ok' = 'true' FROM t_fin));
SELECT pg_temp.chk('5 audit rows (sent, overrun, checklist, 2 jobs) stamped with the caller and the hand-over id', (SELECT count(*) FROM public.audit_log a, t_hid WHERE (a.details->>'handoverId')::bigint = t_hid.hid AND a.user_id = :MEC) = 5);
SELECT pg_temp.chk('the {{handoverId}} placeholder is filled in the action text', EXISTS (SELECT 1 FROM public.audit_log a, t_hid WHERE a.type = 'handover_overrun_narrated' AND a.action = 'Overrun narration recorded for handover ' || t_hid.hid));
SELECT pg_temp.chk('each job audit carries its own job id', (SELECT count(*) FROM public.audit_log a JOIN public.pending_handover_items p ON p.id = (a.details->>'itemId')::bigint, t_hid WHERE a.type = 'pending_item_raised' AND p.raised_in_handover_id = t_hid.hid) = 2);
SELECT pg_temp.chk('a second send of the same machine → code busy (nothing written)', (pg_temp.fin(:MEC, pg_temp.fin_payload(:MEC,1251,'Mechanical','Electrical','Mechanical'))::jsonb) @> '{"ok":false,"code":"busy"}' AND (SELECT count(*) FROM public.handover_events WHERE machine_id = 1251) = 1);

-- ── A sender without machines.accept: the send goes through, the jobs are refused (as today) ──
CREATE TEMP TABLE t_fto AS SELECT pg_temp.fin(:FTO, pg_temp.fin_payload(:FTO,1255,'Mechanical','Electrical','Mechanical')) AS r;
SELECT pg_temp.chk('finish-only login: send ok', ((SELECT r FROM t_fto)::jsonb ->> 'ok')::boolean);
SELECT pg_temp.chk('finish-only login: both jobs reported not saved, checklist saved', (SELECT (r::jsonb)->'jobs'->0->>'ok' = 'false' AND (r::jsonb)->'jobs'->1->>'ok' = 'false' AND (r::jsonb)->'checklist'->>'ok' = 'true' FROM t_fto));
SELECT pg_temp.chk('finish-only login: no job rows, hand-over + link kept', (SELECT count(*) FROM public.pending_handover_items WHERE machine_id = 1255) = 0 AND (SELECT pending_handover_id IS NOT NULL FROM public.machine_log WHERE id = 1255));
SELECT pg_temp.chk('…and the direct job insert is refused for that login too (parity)', pg_temp.q_user(:FTO, $q$WITH i AS (INSERT INTO public.pending_handover_items (machine_id, raised_by, description, kind) VALUES (1255, auth.uid(), 'x', 'owed') RETURNING id) SELECT count(*)::text FROM i$q$) LIKE 'ERR %');

-- ── Accept refusals (and parity) ─────────────────────────────────────────────
SELECT pg_temp.chk('a disabled login cannot accept', pg_temp.acc(:OFF, pg_temp.acc_payload(:OFF,(SELECT hid FROM t_hid),'Electrical','Mechanical',1251)) = 'ERR 42501');
SELECT pg_temp.chk('the sender department cannot accept its own send (one call)', pg_temp.acc(:MEC, pg_temp.acc_payload(:MEC,(SELECT hid FROM t_hid),'Electrical','Mechanical',1251)) LIKE 'ERR %');
SELECT pg_temp.chk('…and the direct accept update is refused too (parity)', pg_temp.q_user(:MEC, format($q$WITH u AS (UPDATE public.handover_events SET status='accepted', accepted_by=auth.uid(), accepted_at=now() WHERE id=%s AND status='pending' RETURNING id) SELECT count(*)::text FROM u$q$, (SELECT hid FROM t_hid))) LIKE 'ERR %');
SELECT pg_temp.chk('Assembly staff (not involved) gets not_pending — the row is not theirs to update', (pg_temp.acc(:ASM, pg_temp.acc_payload(:ASM,(SELECT hid FROM t_hid),'Electrical','Mechanical',1251))::jsonb) @> '{"ok":false,"code":"not_pending"}');
SELECT pg_temp.chk('hand-over still pending and machine unmoved after the refusals', EXISTS (SELECT 1 FROM public.handover_events h, t_hid WHERE h.id = t_hid.hid AND h.status = 'pending') AND (SELECT stage FROM public.machine_log WHERE id = 1251) = 'Mechanical');

-- ── Accept in one call ───────────────────────────────────────────────────────
CREATE TEMP TABLE t_acc AS SELECT pg_temp.acc(:ELE, pg_temp.acc_payload(:ELE,(SELECT hid FROM t_hid),'Electrical','Mechanical',1251)) AS r;
SELECT pg_temp.chk('Electrical staff accepts in one call', (SELECT r FROM t_acc) NOT LIKE 'ERR%' AND ((SELECT r FROM t_acc)::jsonb) @> '{"ok":true,"already_moved":false,"audit_ok":true,"checklist":{"ok":true},"rating":{"ok":true}}');
SELECT pg_temp.chk('hand-over accepted by the caller with the signature and team', EXISTS (SELECT 1 FROM public.handover_events h, t_hid WHERE h.id = t_hid.hid AND h.status = 'accepted' AND h.accepted_by = :ELE AND h.accepted_signature_svg = '<svg>a</svg>' AND h.accepted_by_team_snapshot = '[{"name":"Ravi"}]'));
SELECT pg_temp.chk('machine moved into Electrical, link cleared, second history line', EXISTS (SELECT 1 FROM public.machine_log WHERE id = 1251 AND stage = 'Electrical' AND current_department = 'Electrical' AND pending_handover_id IS NULL AND jsonb_array_length(history) = 2));
SELECT pg_temp.chk('fault job, checklist and rating saved against the hand-over', (SELECT count(*) FROM public.pending_handover_items p, t_hid WHERE p.raised_in_handover_id = t_hid.hid AND p.kind = 'fault') = 1
  AND (SELECT count(*) FROM public.checklist_responses c, t_hid WHERE c.handover_id = t_hid.hid AND c.stage = 'before_receive') = 1
  AND (SELECT count(*) FROM public.department_ratings r, t_hid WHERE r.handover_id = t_hid.hid AND r.department = 'Mechanical') = 1);
SELECT pg_temp.chk('acceptance audit row written once, by the caller', (SELECT count(*) FROM public.audit_log a, t_hid WHERE a.type = 'handover_accepted' AND (a.details->>'handoverId')::bigint = t_hid.hid AND a.user_id = :ELE) = 1);
SELECT pg_temp.chk('the job answer keeps its key', (SELECT (r::jsonb)->'jobs'->0->>'key' = 'fault:oil' FROM t_acc));
SELECT pg_temp.chk('accepting again → not_pending, nothing doubled', (pg_temp.acc(:ELE, pg_temp.acc_payload(:ELE,(SELECT hid FROM t_hid),'Electrical','Mechanical',1251))::jsonb) @> '{"ok":false,"code":"not_pending"}'
  AND (SELECT count(*) FROM public.department_ratings r, t_hid WHERE r.handover_id = t_hid.hid) = 1);

-- Already moved by another device: the hand-over is accepted, the machine is not moved twice, no audit row.
INSERT INTO public.handover_events (id,machine_id,bom_key,serial_no,from_department,to_department,sent_by,sent_at,expected_duration_minutes,actual_duration_minutes,status,accept_timeout_minutes)
  VALUES (12560,1256,'M-10','SN-1256','Mechanical','Electrical',:MEC,now(),60,50,'pending',120);
CREATE TEMP TABLE t_mv AS SELECT pg_temp.acc(:ELE, pg_temp.acc_payload(:ELE,12560,'Electrical','Mechanical',1256) - 'jobs' - 'checklist' - 'rating') AS r;
SELECT pg_temp.chk('already moved: ok + already_moved, no audit', ((SELECT r FROM t_mv)::jsonb) @> '{"ok":true,"already_moved":true}' AND ((SELECT r FROM t_mv)::jsonb -> 'audit_ok') = 'null'::jsonb);
SELECT pg_temp.chk('already moved: no extra history line', (SELECT jsonb_array_length(history) FROM public.machine_log WHERE id = 1256) = 0);

-- Accept into Ready needs machines.acceptReady (policy 110) — refused for a Trial dept_staff, nothing changed.
INSERT INTO public.handover_events (id,machine_id,bom_key,serial_no,from_department,to_department,sent_by,sent_at,expected_duration_minutes,actual_duration_minutes,status,accept_timeout_minutes)
  VALUES (12570,1257,'M-10','SN-1257','Trial','Ready',:TRI,now(),60,50,'pending',120);
UPDATE public.machine_log SET pending_handover_id = 12570 WHERE id = 1257;
SELECT pg_temp.chk('Trial staff without acceptReady cannot accept into Ready (one call)', pg_temp.acc(:TRI, pg_temp.acc_payload(:TRI,12570,'Ready','Trial',1257) - 'jobs') LIKE 'ERR %');
SELECT pg_temp.chk('…and the direct update is refused too (parity)', pg_temp.q_user(:TRI, $q$WITH u AS (UPDATE public.handover_events SET status='accepted', accepted_by=auth.uid(), accepted_at=now() WHERE id=12570 AND status='pending' RETURNING id) SELECT count(*)::text FROM u$q$) LIKE 'ERR %');
SELECT pg_temp.chk('Ready hand-over still pending, machine still in Trial', (SELECT status FROM public.handover_events WHERE id = 12570) = 'pending' AND (SELECT stage FROM public.machine_log WHERE id = 1257) = 'Trial');

-- Accept of a held machine is refused and rolls back completely.
INSERT INTO public.handover_events (id,machine_id,bom_key,serial_no,from_department,to_department,sent_by,sent_at,expected_duration_minutes,actual_duration_minutes,status,accept_timeout_minutes)
  VALUES (12580,1258,'M-10','SN-1258','Mechanical','Electrical',:MEC,now(),60,50,'pending',120);
UPDATE public.machine_log SET pending_handover_id = 12580, hold_active = true, hold_reason = 'Waiting for QC' WHERE id = 1258;
SELECT pg_temp.chk('held machine: accept refused', pg_temp.acc(:ELE, pg_temp.acc_payload(:ELE,12580,'Electrical','Mechanical',1258)) LIKE 'ERR %');
SELECT pg_temp.chk('held machine: hand-over still pending, no job / rating rows', (SELECT status FROM public.handover_events WHERE id = 12580) = 'pending'
  AND (SELECT count(*) FROM public.pending_handover_items WHERE raised_in_handover_id = 12580) = 0 AND (SELECT count(*) FROM public.department_ratings WHERE handover_id = 12580) = 0);

-- ── Production Head (migration 124, PR #776): the one call follows the role row — never wider than the direct path ──
-- Works with or without 124 applied: each one-call answer must match the direct request-by-request answer for the same
-- user and row (tried and rolled back), and when 124's role keys are present the Production Head may send / accept in any
-- department — but still not accept into Ready (acceptReady stays admin-only, policy 110).
CREATE OR REPLACE FUNCTION pg_temp.q_try(p_uid text, p_sql text) RETURNS text LANGUAGE plpgsql AS $$
DECLARE v text; n bigint;
BEGIN
  BEGIN   -- always rolled back: 'OK <rows>' or 'ERR <sqlstate>'
    PERFORM set_config('request.jwt.claim.sub', p_uid, true);
    PERFORM set_config('request.jwt.claim.role', 'authenticated', true);
    SET LOCAL ROLE authenticated;
    EXECUTE p_sql;
    GET DIAGNOSTICS n = ROW_COUNT;
    RAISE EXCEPTION USING ERRCODE = 'ZZ999', MESSAGE = n::text;
  EXCEPTION WHEN OTHERS THEN v := CASE WHEN SQLSTATE = 'ZZ999' THEN 'OK ' || SQLERRM ELSE 'ERR ' || SQLSTATE END;
  END;
  RESET ROLE; PERFORM set_config('request.jwt.claim.sub', '', true); PERFORM set_config('request.jwt.claim.role', '', true);
  RETURN v;
END $$;
\set PH   '''e0000000-0000-0000-0000-000000000012'''
\set PHX  '''e0000000-0000-0000-0000-000000000013'''
INSERT INTO auth.users (id, email) VALUES (:PH,'ph@t'),(:PHX,'phx@t');
UPDATE public.users SET role_key='Production Head', status='active',   departments='{}' WHERE id=:PH;
UPDATE public.users SET role_key='Production Head', status='disabled', departments='{}' WHERE id=:PHX;
CREATE TEMP TABLE t_ph124 AS SELECT coalesce((actions->'machines'->>'accept')::boolean,false) AND coalesce((actions->'machines'->>'finishTransfer')::boolean,false) AS on124
  FROM public.roles WHERE key='Production Head';
INSERT INTO public.machine_log (id,bom_key,bom_label,serial_no,stage,status,created_date,history,current_department) VALUES
 (1259,'M-10','K','SN-1259','Electrical','active',current_date,'[]','Electrical'),
 (1260,'M-10','K','SN-1260','Trial','active',current_date,'[]','Trial');
CREATE TEMP TABLE t_phd AS SELECT pg_temp.q_try(:PH, $q$INSERT INTO public.handover_events (machine_id,bom_key,from_department,to_department,sent_by,expected_duration_minutes,actual_duration_minutes,accept_timeout_minutes,status) VALUES (1259,'M-10','Electrical','Trial',auth.uid(),60,50,120,'pending')$q$) AS direct;
CREATE TEMP TABLE t_phf AS SELECT pg_temp.fin(:PH, pg_temp.fin_payload(:PH,1259,'Electrical','Trial','Electrical')) AS r;
SELECT pg_temp.chk('Production Head finish (Electrical → Trial): one call allowed exactly when the direct insert is allowed',
  ((SELECT direct FROM t_phd) = 'OK 1') = ((SELECT r FROM t_phf) NOT LIKE 'ERR%' AND coalesce(((SELECT r FROM t_phf)::jsonb ->> 'ok')::boolean, false)));
SELECT pg_temp.chk('with 124: the Production Head sends from any department in one call (sent_by = the Production Head)',
  NOT (SELECT on124 FROM t_ph124) OR EXISTS (SELECT 1 FROM public.handover_events WHERE machine_id = 1259 AND sent_by = :PH AND status = 'pending'));
SELECT pg_temp.chk('without 124: a Production Head send is refused and leaves nothing',
  (SELECT on124 FROM t_ph124) OR ((SELECT count(*) FROM public.handover_events WHERE machine_id = 1259) = 0 AND (SELECT pending_handover_id FROM public.machine_log WHERE id = 1259) IS NULL));
SELECT pg_temp.chk('a disabled Production Head is refused', pg_temp.fin(:PHX, pg_temp.fin_payload(:PHX,1260,'Trial','Ready','Trial')) = 'ERR 42501');
-- Accept in another department (Trial receives 1259's hand-over) — parity, then the 124 expectation.
INSERT INTO public.handover_events (id,machine_id,bom_key,serial_no,from_department,to_department,sent_by,sent_at,expected_duration_minutes,actual_duration_minutes,status,accept_timeout_minutes)
  SELECT 12590,1259,'M-10','SN-1259','Electrical','Trial',:ELE,now(),60,50,'pending',120 WHERE NOT EXISTS (SELECT 1 FROM public.handover_events WHERE machine_id = 1259 AND status = 'pending');
CREATE TEMP TABLE t_phah AS SELECT id AS hid FROM public.handover_events WHERE machine_id = 1259 AND status = 'pending';
UPDATE public.machine_log SET pending_handover_id = (SELECT hid FROM t_phah) WHERE id = 1259;
CREATE TEMP TABLE t_phad AS SELECT pg_temp.q_try(:PH, format($q$UPDATE public.handover_events SET status='accepted', accepted_by=auth.uid(), accepted_at=now() WHERE id=%s AND status='pending'$q$, (SELECT hid FROM t_phah))) AS direct;
CREATE TEMP TABLE t_pha AS SELECT pg_temp.acc(:PH, pg_temp.acc_payload(:PH,(SELECT hid FROM t_phah),'Trial','Electrical',1259)) AS r;
SELECT pg_temp.chk('Production Head accept (into Trial): one call accepted exactly when the direct update is allowed',
  ((SELECT direct FROM t_phad) = 'OK 1') = ((SELECT r FROM t_pha) NOT LIKE 'ERR%' AND coalesce(((SELECT r FROM t_pha)::jsonb ->> 'ok')::boolean, false)));
SELECT pg_temp.chk('with 124: accepted by the Production Head, machine moved into Trial; without: still pending, unmoved',
  CASE WHEN (SELECT on124 FROM t_ph124)
       THEN EXISTS (SELECT 1 FROM public.handover_events h, t_phah WHERE h.id = t_phah.hid AND h.status = 'accepted' AND h.accepted_by = :PH) AND (SELECT stage FROM public.machine_log WHERE id = 1259) = 'Trial'
       ELSE EXISTS (SELECT 1 FROM public.handover_events h, t_phah WHERE h.id = t_phah.hid AND h.status = 'pending') AND (SELECT stage FROM public.machine_log WHERE id = 1259) = 'Electrical' END);
-- Accept into Ready stays admin-only for the Production Head (acceptReady not granted by 124).
INSERT INTO public.handover_events (id,machine_id,bom_key,serial_no,from_department,to_department,sent_by,sent_at,expected_duration_minutes,actual_duration_minutes,status,accept_timeout_minutes)
  VALUES (12600,1260,'M-10','SN-1260','Trial','Ready',:TRI,now(),60,50,'pending',120);
UPDATE public.machine_log SET pending_handover_id = 12600 WHERE id = 1260;
CREATE TEMP TABLE t_phr AS SELECT pg_temp.acc(:PH, pg_temp.acc_payload(:PH,12600,'Ready','Trial',1260) - 'jobs') AS r;
SELECT pg_temp.chk('Production Head cannot accept into Ready in one call (never wider than policy 110)',
  (SELECT r FROM t_phr) LIKE 'ERR %' OR ((SELECT r FROM t_phr)::jsonb) @> '{"ok":false}');
SELECT pg_temp.chk('…the direct update is refused too (parity)', pg_temp.q_try(:PH, $q$UPDATE public.handover_events SET status='accepted', accepted_by=auth.uid(), accepted_at=now() WHERE id=12600 AND status='pending'$q$) <> 'OK 1');
SELECT pg_temp.chk('Ready hand-over for 1260 still pending, machine still in Trial', (SELECT status FROM public.handover_events WHERE id = 12600) = 'pending' AND (SELECT stage FROM public.machine_log WHERE id = 1260) = 'Trial');

-- ── Direct Production accept (118): BOM Issued → Assembly while the machine already sits in Assembly, linked ──
INSERT INTO public.machine_log (id,bom_key,bom_label,serial_no,stage,status,created_date,history,current_department) VALUES
 (1261,'M-10','K','SN-1261','Assembly','active',current_date,'[]','Assembly');
INSERT INTO public.handover_events (id,machine_id,bom_key,serial_no,from_department,to_department,sent_by,sent_at,expected_duration_minutes,actual_duration_minutes,status,accept_timeout_minutes,release_required)
  VALUES (12610,1261,'M-10','SN-1261','BOM Issued','Assembly',:SA,now(),0,0,'pending',120,false);
UPDATE public.machine_log SET pending_handover_id = 12610 WHERE id = 1261;
CREATE TEMP TABLE t_dir AS SELECT pg_temp.acc(:ASM, pg_temp.acc_payload(:ASM,12610,'Assembly','BOM Issued',1261) - 'jobs' - 'rating') AS r;
SELECT pg_temp.chk('Direct Production: Assembly staff accepts in one call (machine link cleared, one history line, audit)',
  (SELECT r FROM t_dir) NOT LIKE 'ERR%' AND ((SELECT r FROM t_dir)::jsonb) @> '{"ok":true,"already_moved":false,"audit_ok":true}'
  AND EXISTS (SELECT 1 FROM public.machine_log WHERE id = 1261 AND stage = 'Assembly' AND pending_handover_id IS NULL AND jsonb_array_length(history) = 1)
  AND (SELECT status FROM public.handover_events WHERE id = 12610) = 'accepted');

SELECT count(*) FILTER (WHERE ok) || ' PASSED' FROM t_results;
SELECT count(*) FILTER (WHERE NOT ok) || ' FAILED' FROM t_results;
