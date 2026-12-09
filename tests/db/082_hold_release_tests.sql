-- Tests for migration 082: machine_release_hold() + machine_hold_guard release way.
-- Runs against erp_test built with 001..082:
--   bash tests/db/build_local_db.sh 082
--   su postgres -c "psql -q -d erp_test -f tests/db/082_hold_release_tests.sql" | grep -E 'FAIL|PASSED|FAILED'
\set ON_ERROR_STOP off
\pset format unaligned
\pset tuples_only on
CREATE TEMP TABLE t_results (name text, ok boolean);
CREATE OR REPLACE FUNCTION pg_temp.chk(p_name text, p_ok boolean) RETURNS void LANGUAGE plpgsql AS $$
BEGIN INSERT INTO t_results VALUES (p_name, coalesce(p_ok,false));
      RAISE NOTICE '%  %', CASE WHEN coalesce(p_ok,false) THEN 'PASS' ELSE 'FAIL' END, p_name; END $$;
CREATE OR REPLACE FUNCTION pg_temp.q_user(p_uid text, p_sql text) RETURNS text LANGUAGE plpgsql AS $$
DECLARE v text;
BEGIN
  PERFORM set_config('request.jwt.claim.sub', p_uid, true); PERFORM set_config('request.jwt.claim.role', 'authenticated', true);
  SET LOCAL ROLE authenticated;
  BEGIN EXECUTE p_sql INTO v; EXCEPTION WHEN OTHERS THEN v := 'ERR ' || SQLSTATE; END;
  RESET ROLE; PERFORM set_config('request.jwt.claim.sub', '', true); PERFORM set_config('request.jwt.claim.role', '', true);
  RETURN v;
END $$;
CREATE OR REPLACE FUNCTION pg_temp.q_anon(p_sql text) RETURNS text LANGUAGE plpgsql AS $$
DECLARE v text;
BEGIN
  SET LOCAL ROLE anon;
  BEGIN EXECUTE p_sql INTO v; EXCEPTION WHEN OTHERS THEN v := 'ERR ' || SQLSTATE; END;
  RESET ROLE; RETURN v;
END $$;
\set SA  '''c8200000-0000-0000-0000-000000000001'''
\set ADM '''c8200000-0000-0000-0000-000000000002'''
\set MEC '''c8200000-0000-0000-0000-000000000003'''
\set DIS '''c8200000-0000-0000-0000-000000000004'''
\set NOP '''c8200000-0000-0000-0000-000000000005'''
\set ELE '''c8200000-0000-0000-0000-000000000006'''
\set PH  '''c8200000-0000-0000-0000-000000000007'''
INSERT INTO auth.users (id, email) VALUES (:SA,'sa@t'),(:ADM,'adm@t'),(:MEC,'mec@t'),(:DIS,'dis@t'),(:NOP,'nop@t'),(:ELE,'ele@t'),(:PH,'ph@t');
UPDATE public.users SET role_key='super_admin', status='active' WHERE id=:SA;
UPDATE public.users SET role_key='Admin', status='active' WHERE id=:ADM;
UPDATE public.users SET role_key='Production', status='active', departments='{Mechanical}', full_name='Mech User' WHERE id=:MEC;
UPDATE public.users SET role_key='no_access', status='disabled', departments='{Mechanical}' WHERE id=:DIS;
-- A plain user with NO machine rights at all, tied to Mechanical: may still release what they can see.
UPDATE public.users SET role_key='no_access', status='active', departments='{Mechanical}', full_name='Plain Staff' WHERE id=:NOP;
UPDATE public.users SET role_key='no_access', status='active', departments='{Electrical}' WHERE id=:ELE;
UPDATE public.users SET role_key='Production Head', status='active' WHERE id=:PH;

INSERT INTO public.machine_log (id,bom_key,bom_label,serial_no,stage,status,created_date,history,current_department) VALUES
 (821,'M-82','K','SN-821','Mechanical','active',current_date,'[{"stage":"Mechanical","date":"d0","note":"start"}]','Mechanical'),
 (822,'M-82','K','SN-822','Mechanical','active',current_date,'[]','Mechanical'),
 (823,'M-82','K','SN-823','Assembly','active',current_date,'[]','Assembly'),
 (824,'M-82','K','SN-824','Mechanical','active',current_date,'[]','Mechanical'),
 (825,'M-82','K','SN-825','Mechanical','active',current_date,'[]','Mechanical'),
 (826,'M-82','K','SN-826','Ready','active',current_date,'[]','Ready');
-- 823 was handed over from Electrical earlier: an Electrical user SEES it (machine_in_scope) without owning it.
INSERT INTO public.handover_events (id,machine_id,bom_key,serial_no,from_department,to_department,sent_by,sent_at,expected_duration_minutes,actual_duration_minutes,status,accept_timeout_minutes,release_required,accepted_by,accepted_at)
 VALUES (8231,823,'M-82','SN-823','Electrical','Assembly',:SA,now(),0,0,'accepted',0,false,:SA,now());
-- Put 821, 823, 824, 825 ON HOLD as the super admin (existing path, 055 trigger stamps it).
SELECT pg_temp.q_user(:SA, $q$SELECT public.machine_append_history(821,'[{"note":"hold"}]','{"hold_active":true,"hold_reason":"waiting part"}')::text$q$) IS NOT NULL;
SELECT pg_temp.q_user(:SA, $q$SELECT public.machine_append_history(823,'[{"note":"hold"}]','{"hold_active":true,"hold_reason":"waiting part"}')::text$q$) IS NOT NULL;
SELECT pg_temp.q_user(:SA, $q$SELECT public.machine_append_history(824,'[{"note":"hold"}]','{"hold_active":true,"hold_reason":"qc"}')::text$q$) IS NOT NULL;
SELECT pg_temp.q_user(:SA, $q$SELECT public.machine_append_history(825,'[{"note":"hold"}]','{"hold_active":true,"hold_reason":"qc"}')::text$q$) IS NOT NULL;
SELECT pg_temp.q_user(:SA, $q$SELECT public.machine_append_history(826,'[{"note":"hold"}]','{"hold_active":true,"hold_reason":"final check"}')::text$q$) IS NOT NULL;
UPDATE public.machine_log SET status='completed' WHERE id=825;
SELECT pg_temp.chk('setup: 821/823/824/825/826 on hold, stamped', (SELECT bool_and(hold_active AND hold_by = :SA::uuid AND hold_at IS NOT NULL) FROM public.machine_log WHERE id IN (821,823,824,825,826)));

-- ── shape / privileges ──
SELECT pg_temp.chk('function is SECURITY DEFINER with search_path set',
  (SELECT prosecdef AND proconfig::text LIKE '%search_path=public%' FROM pg_proc WHERE proname='machine_release_hold'));
SELECT pg_temp.chk('anon has no EXECUTE', has_function_privilege('anon','public.machine_release_hold(bigint,text,text)','EXECUTE')=false);
SELECT pg_temp.chk('PUBLIC has no EXECUTE', NOT EXISTS (SELECT 1 FROM information_schema.routine_privileges WHERE routine_name='machine_release_hold' AND grantee='PUBLIC'));
SELECT pg_temp.chk('authenticated has EXECUTE', has_function_privilege('authenticated','public.machine_release_hold(bigint,text,text)','EXECUTE'));

-- ── refusals ──
SELECT pg_temp.chk('anon call refused', pg_temp.q_anon($q$SELECT public.machine_release_hold(821,'part arrived')::text$q$) LIKE 'ERR 42501%');
SELECT pg_temp.chk('no-user caller refused', pg_temp.q_user('', $q$SELECT public.machine_release_hold(821,'part arrived')::text$q$) LIKE 'ERR%');
SELECT pg_temp.chk('disabled user refused (42501)', pg_temp.q_user(:DIS, $q$SELECT public.machine_release_hold(821,'part arrived')::text$q$) = 'ERR 42501');
SELECT pg_temp.chk('empty reason refused (22023)', pg_temp.q_user(:NOP, $q$SELECT public.machine_release_hold(821,'')::text$q$) = 'ERR 22023');
SELECT pg_temp.chk('NULL reason refused (22023)', pg_temp.q_user(:NOP, $q$SELECT public.machine_release_hold(821,NULL)::text$q$) = 'ERR 22023');
SELECT pg_temp.chk('blank reason refused (22023)', pg_temp.q_user(:NOP, $q$SELECT public.machine_release_hold(821,'     ')::text$q$) = 'ERR 22023');
SELECT pg_temp.chk('2-letter (padded) reason refused (22023)', pg_temp.q_user(:NOP, $q$SELECT public.machine_release_hold(821,'  ok  ')::text$q$) = 'ERR 22023');
SELECT pg_temp.chk('three tabs refused (22023)', pg_temp.q_user(:NOP, $q$SELECT public.machine_release_hold(821,E'\t\t\t')::text$q$) = 'ERR 22023');
SELECT pg_temp.chk('tabs/newlines/CR only refused (22023)', pg_temp.q_user(:NOP, $q$SELECT public.machine_release_hold(821,E' \t\r\n \n\t')::text$q$) = 'ERR 22023');
SELECT pg_temp.chk('2 letters padded with tabs/newlines refused (22023)', pg_temp.q_user(:NOP, $q$SELECT public.machine_release_hold(821,E'\t\nok\r\n\t')::text$q$) = 'ERR 22023');
SELECT pg_temp.chk('501-letter reason refused (22023)', pg_temp.q_user(:NOP, $q$SELECT public.machine_release_hold(821,repeat('x',501))::text$q$) = 'ERR 22023');
SELECT pg_temp.chk('machine the caller cannot see -> P0002 (Electrical user, Mechanical machine)',
  pg_temp.q_user(:ELE, $q$SELECT public.machine_release_hold(821,'part arrived')::text$q$) = 'ERR P0002');
SELECT pg_temp.chk('Mechanical user cannot release an Assembly machine it cannot see',
  pg_temp.q_user(:NOP, $q$SELECT public.machine_release_hold(823,'part arrived')::text$q$) = 'ERR P0002');
SELECT pg_temp.chk('unknown machine -> P0002', pg_temp.q_user(:NOP, $q$SELECT public.machine_release_hold(99999,'part arrived')::text$q$) = 'ERR P0002');
SELECT pg_temp.chk('machine not on hold refused (55000)', pg_temp.q_user(:NOP, $q$SELECT public.machine_release_hold(822,'part arrived')::text$q$) = 'ERR 55000');
SELECT pg_temp.chk('finished machine refused (55000)', pg_temp.q_user(:SA, $q$SELECT public.machine_release_hold(825,'part arrived')::text$q$) = 'ERR 55000');
SELECT pg_temp.chk('Ready machine refused (55000), even for super admin', pg_temp.q_user(:SA, $q$SELECT public.machine_release_hold(826,'part arrived')::text$q$) = 'ERR 55000');
SELECT pg_temp.chk('refusals changed nothing',
  (SELECT bool_and(hold_active) FROM public.machine_log WHERE id IN (821,823,824,825,826))
  AND (SELECT NOT hold_active FROM public.machine_log WHERE id=822)
  AND NOT EXISTS (SELECT 1 FROM public.audit_log WHERE type='machine_hold_released'));

-- ── the old paths still refuse a plain user (nothing widened) ──
SELECT pg_temp.chk('plain user: machine_append_history release still refused (063 unchanged)',
  pg_temp.q_user(:NOP, $q$SELECT public.machine_append_history(821,'[{"note":"rel"}]','{"hold_active":false,"hold_reason":""}')::text$q$) = 'ERR 42501');
SELECT pg_temp.chk('plain user: direct UPDATE of hold columns changes nothing (RLS / trigger)',
  pg_temp.q_user(:NOP, $q$WITH u AS (UPDATE public.machine_log SET hold_active=false WHERE id=821 RETURNING 1) SELECT count(*)::text FROM u$q$) IN ('0','ERR 42501')
  AND (SELECT hold_active FROM public.machine_log WHERE id=821));
SELECT pg_temp.chk('plain user: direct UPDATE with the flag set by hand still refused (runs as authenticated)',
  pg_temp.q_user(:NOP, $q$WITH f AS (SELECT set_config('erp.hold_release_rpc','on',true) AS v), u AS (UPDATE public.machine_log SET hold_active=false WHERE id=821 AND EXISTS (SELECT 1 FROM f WHERE v='on') RETURNING 1) SELECT count(*)::text FROM u$q$) IN ('0','ERR 42501')
  AND (SELECT hold_active FROM public.machine_log WHERE id=821));
-- Production Head (release permission only): RLS machine_update lets the row through, so this proves the
-- 055/082 TRIGGER refuses a direct release even when the flag is set by hand (runs as 'authenticated').
SELECT pg_temp.chk('trigger: direct UPDATE release with the flag set by hand refused (42501)',
  pg_temp.q_user(:PH, $q$WITH f AS (SELECT set_config('erp.hold_release_rpc','on',true) AS v), u AS (UPDATE public.machine_log SET hold_active=false, hold_reason=NULL WHERE id=821 AND EXISTS (SELECT 1 FROM f WHERE v='on') RETURNING 1) SELECT count(*)::text FROM u$q$) = 'ERR 42501'
  AND (SELECT hold_active FROM public.machine_log WHERE id=821));

-- ── release by a plain user with no machine rights, in the machine's department ──
SELECT (SELECT history FROM public.machine_log WHERE id=821) AS h0 \gset
SELECT pg_temp.q_user(:NOP, $q$SELECT public.machine_release_hold(821,E' \t part arrived\r\n ','9 Dec 2026')::text$q$) AS r1 \gset
SELECT pg_temp.chk('plain user releases a machine they can see', (:'r1')::jsonb ->> 'ok' = 'true' AND (:'r1')::jsonb ->> 'audited' = 'true');
SELECT pg_temp.chk('hold cleared exactly like the old release (hold_reason NULL, stamps kept)',
  (SELECT NOT hold_active AND hold_reason IS NULL AND hold_by = :SA::uuid AND hold_at IS NOT NULL FROM public.machine_log WHERE id=821));
SELECT pg_temp.chk('exactly one history line appended, old lines kept',
  (SELECT jsonb_array_length(history) FROM public.machine_log WHERE id=821) = jsonb_array_length(:'h0'::jsonb) + 1
  AND (SELECT history @> :'h0'::jsonb FROM public.machine_log WHERE id=821));
SELECT pg_temp.chk('history line carries the trimmed reason, name, kind, date, holdFrom',
  (SELECT e->>'note' = 'Released from ON HOLD by Plain Staff: part arrived' AND e->>'kind'='hold_released'
          AND e->>'date'='9 Dec 2026' AND e->>'stage'='Mechanical' AND e ? 'holdFrom' AND e ? 'at' AND e->>'by' = :NOP
     FROM (SELECT history -> -1 AS e FROM public.machine_log WHERE id=821) s));
SELECT pg_temp.chk('audit row written in the same call with the reason',
  (SELECT count(*)=1 FROM public.audit_log WHERE type='machine_hold_released' AND user_id=:NOP::uuid AND user_role='no_access'
     AND ref='M-82' AND serial_no='SN-821' AND details->>'reason'='part arrived' AND details->>'previousReason'='waiting part'
     AND (details->>'machine_id')='821' AND action LIKE 'Released from ON HOLD: M-82 [SN-821] — part arrived'));
SELECT pg_temp.chk('no other column changed', (SELECT stage='Mechanical' AND status='active' AND current_department='Mechanical'
  AND bom_key='M-82' AND serial_no='SN-821' AND pending_handover_id IS NULL AND trial_certificate IS NULL FROM public.machine_log WHERE id=821));
SELECT pg_temp.chk('flag is off again after the call', COALESCE(current_setting('erp.hold_release_rpc', true), '') IN ('', 'off'));
SELECT pg_temp.chk('second release refused (55000, not on hold any more)', pg_temp.q_user(:NOP, $q$SELECT public.machine_release_hold(821,'again')::text$q$) = 'ERR 55000');

-- ── see-through-hand-over: a department that only SEES the machine via a hand-over may release ──
SELECT pg_temp.q_user(:ELE, $q$SELECT public.machine_release_hold(823,'checked ok')::text$q$) AS r2 \gset
SELECT pg_temp.chk('Electrical user who sees the Assembly machine via a hand-over may release it',
  (:'r2')::jsonb ->> 'ok' = 'true' AND (SELECT NOT hold_active FROM public.machine_log WHERE id=823));
-- default date when none given
SELECT pg_temp.chk('date defaults to an IST date when the app sends none',
  (SELECT (history -> -1 ->> 'date') ~ '^[0-9]{1,2} [A-Z][a-z]{2} [0-9]{4}$' FROM public.machine_log WHERE id=823));

-- ── putting ON HOLD keeps every existing check ──
SELECT pg_temp.chk('plain user still cannot put ON HOLD (direct update)',
  pg_temp.q_user(:NOP, $q$WITH u AS (UPDATE public.machine_log SET hold_active=true, hold_reason='x' WHERE id=822 RETURNING 1) SELECT count(*)::text FROM u$q$) IN ('0','ERR 42501')
  AND (SELECT NOT hold_active FROM public.machine_log WHERE id=822));
SELECT pg_temp.chk('plain user still cannot put ON HOLD (063 RPC)',
  pg_temp.q_user(:NOP, $q$SELECT public.machine_append_history(822,'[]','{"hold_active":true,"hold_reason":"x"}')::text$q$) = 'ERR 42501');
SELECT pg_temp.chk('hold without reason still refused (22023)',
  pg_temp.q_user(:ADM, $q$SELECT public.machine_append_history(822,'[]','{"hold_active":true}')::text$q$) = 'ERR 22023');
SELECT pg_temp.q_user(:ADM, $q$SELECT public.machine_append_history(822,'[{"note":"h"}]','{"hold_active":true,"hold_reason":"qc fail"}')::text$q$) AS r3 \gset
SELECT pg_temp.chk('Admin hold still works and is stamped by the trigger',
  (:'r3')::jsonb ->> 'ok'='true' AND (SELECT hold_active AND hold_by=:ADM::uuid AND hold_at IS NOT NULL FROM public.machine_log WHERE id=822));
SELECT pg_temp.chk('double hold still refused (55000)',
  pg_temp.q_user(:ADM, $q$SELECT public.machine_append_history(822,'[]','{"hold_active":true,"hold_reason":"again"}')::text$q$) = 'ERR 55000');

-- ── old release path for rights-holders still works ──
SELECT pg_temp.q_user(:MEC, $q$SELECT public.machine_append_history(824,'[{"note":"rel"}]','{"hold_active":false,"hold_reason":""}')::text$q$) AS r4 \gset
SELECT pg_temp.chk('Production (Mechanical) release through 063 still works', (:'r4')::jsonb ->> 'ok'='true' AND (SELECT NOT hold_active FROM public.machine_log WHERE id=824));

-- ── hand-over guard still sees the hold (055) ──
SELECT pg_temp.chk('handover still refused while held', pg_temp.q_user(:SA, $q$INSERT INTO public.handover_events (machine_id,bom_key,serial_no,from_department,to_department,sent_by,sent_at,expected_duration_minutes,actual_duration_minutes,status,accept_timeout_minutes,release_required) VALUES (822,'M-82','SN-822','Mechanical','Electrical',auth.uid(),now(),0,0,'pending',0,false) RETURNING 'ok'$q$) LIKE 'ERR%');

SELECT count(*) FILTER (WHERE ok) || ' PASSED' FROM t_results;
SELECT count(*) FILTER (WHERE NOT ok) || ' FAILED' FROM t_results;
