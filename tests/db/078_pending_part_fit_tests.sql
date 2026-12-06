-- Tests for migration 078 (fit_pending_part). Run against erp_test built with 001..078:
--   bash tests/db/build_local_db.sh 078
--   su postgres -c "psql -q -d erp_test -f tests/db/078_pending_part_fit_tests.sql" 2>&1 | grep -E 'FAIL|PASSED|FAILED'
-- Users: super admin, Admin, an Assembly floor user with ONLY Finish & Transfer
-- (no outward / pending.fulfill / inventory.adjust / inward.submit), a Mechanical
-- floor user (same), a Store Manager (inward.submit), a disabled Assembly user,
-- anon and the service role.
\set ON_ERROR_STOP off
\pset format unaligned
\pset tuples_only on
CREATE TEMP TABLE t_results (name text, ok boolean);
GRANT ALL ON t_results TO PUBLIC;
CREATE OR REPLACE FUNCTION pg_temp.chk(p_name text, p_ok boolean) RETURNS void LANGUAGE plpgsql AS $$
BEGIN INSERT INTO t_results VALUES (p_name, coalesce(p_ok,false));
      RAISE NOTICE '%  %', CASE WHEN coalesce(p_ok,false) THEN 'PASS' ELSE 'FAIL' END, p_name; END $$;
-- Runs p_sql as the user; returns '00000' or 'SQLSTATE message'.
CREATE OR REPLACE FUNCTION pg_temp.as_user(p_uid text, p_sql text) RETURNS text LANGUAGE plpgsql AS $$
DECLARE v text;
BEGIN
  PERFORM set_config('request.jwt.claim.sub', p_uid, true);
  PERFORM set_config('request.jwt.claim.role', CASE WHEN p_uid = '' THEN 'anon' ELSE 'authenticated' END, true);
  IF p_uid = '' THEN SET LOCAL ROLE anon; ELSE SET LOCAL ROLE authenticated; END IF;
  BEGIN EXECUTE p_sql; v := '00000'; EXCEPTION WHEN OTHERS THEN v := SQLSTATE || ' ' || SQLERRM; END;
  RESET ROLE; PERFORM set_config('request.jwt.claim.sub', '', true); PERFORM set_config('request.jwt.claim.role', '', true);
  RETURN v;
END $$;
-- Runs p_sql (returning one jsonb) as the user; returns the jsonb or {"err": ...}.
CREATE OR REPLACE FUNCTION pg_temp.as_user_j(p_uid text, p_sql text) RETURNS jsonb LANGUAGE plpgsql AS $$
DECLARE v jsonb;
BEGIN
  PERFORM set_config('request.jwt.claim.sub', p_uid, true);
  PERFORM set_config('request.jwt.claim.role', 'authenticated', true);
  SET LOCAL ROLE authenticated;
  BEGIN EXECUTE p_sql INTO v; EXCEPTION WHEN OTHERS THEN v := jsonb_build_object('err', SQLSTATE || ' ' || SQLERRM); END;
  RESET ROLE; PERFORM set_config('request.jwt.claim.sub', '', true); PERFORM set_config('request.jwt.claim.role', '', true);
  RETURN v;
END $$;
CREATE OR REPLACE FUNCTION pg_temp.as_service(p_sql text) RETURNS text LANGUAGE plpgsql AS $$
DECLARE v text;
BEGIN
  PERFORM set_config('request.jwt.claim.sub', '', true); PERFORM set_config('request.jwt.claim.role', 'service_role', true);
  SET LOCAL ROLE service_role;
  BEGIN EXECUTE p_sql; v := '00000'; EXCEPTION WHEN OTHERS THEN v := SQLSTATE || ' ' || SQLERRM; END;
  RESET ROLE; PERFORM set_config('request.jwt.claim.role', '', true);
  RETURN v;
END $$;
CREATE OR REPLACE FUNCTION pg_temp.stock(p_code text) RETURNS numeric LANGUAGE sql AS $$ SELECT stock FROM public.items WHERE code = p_code $$;

\set SA   '''e0000000-0000-0000-0000-000000000001'''
\set ADM  '''e0000000-0000-0000-0000-000000000002'''
\set ASM  '''e0000000-0000-0000-0000-000000000003'''
\set MEC  '''e0000000-0000-0000-0000-000000000004'''
\set STO  '''e0000000-0000-0000-0000-000000000005'''
\set DIS  '''e0000000-0000-0000-0000-000000000006'''
INSERT INTO auth.users (id, email) VALUES (:SA,'sa@t'),(:ADM,'adm@t'),(:ASM,'asm@t'),(:MEC,'mec@t'),(:STO,'sto@t'),(:DIS,'dis@t');
-- Floor users: Finish & Transfer ON, every stock-out permission OFF (override beats role).
\set FLOOR '''{"actions":{"machines":{"finishTransfer":true,"updateStage":false,"configDept":false,"release":false},"outward":{"bom":false,"manual":false,"delete":false},"pending":{"fulfill":false},"inventory":{"adjust":false},"inward":{"submit":false}}}'''
UPDATE public.users SET role_key='super_admin',   status='active',   full_name='Super Boss', departments='{}'           WHERE id=:SA;
UPDATE public.users SET role_key='Admin',         status='active',   full_name='Ada Admin',  departments='{}'           WHERE id=:ADM;
UPDATE public.users SET role_key='Production',    status='active',   full_name='Asha Asm',   departments='{Assembly}',   overrides=:FLOOR::jsonb WHERE id=:ASM;
UPDATE public.users SET role_key='Production',    status='active',   full_name='Mo Mech',    departments='{Mechanical}', overrides=:FLOOR::jsonb WHERE id=:MEC;
UPDATE public.users SET role_key='Store Manager', status='active',   full_name='Sam Store',  departments='{Stores}'     WHERE id=:STO;
UPDATE public.users SET role_key='Production',    status='disabled', full_name='Old Asm',    departments='{Assembly}',   overrides=:FLOOR::jsonb WHERE id=:DIS;

INSERT INTO public.items (code,name,category,unit,stock,min_stock) VALUES ('GBX-F','Gearbox F','Mech','Nos',0,0);
INSERT INTO public.machine_log (id,issue_id,bom_key,bom_label,serial_no,stage,status,created_date,history,current_department,rack_slot)
 VALUES (201,NULL,'M-20','Kneading','SN-F1','Assembly','active',current_date,'[]','Assembly','M-20-1#1');
INSERT INTO public.pending_handover_items (id,machine_id,raised_in_department,assigned_department,description,kind,item_code,item_name,qty,critical,source,raised_by)
 VALUES (11,201,'Assembly','Assembly',  'Assembly part',  'owed','GBX-F','Gearbox F',10,false,'bom_outward',:SA),
        (12,201,'Assembly','Mechanical','Mechanical part','owed','GBX-F','Gearbox F',10,false,'bom_outward',:SA),
        (13,201,'Assembly','Stores',    'Stores part',    'owed','GBX-F','Gearbox F',10,false,'bom_outward',:SA),
        (14,201,'Assembly','Assembly',  'Text-only job',  'owed',NULL,   'Paint touch-up',1,false,'bom_outward',:SA);

-- ── privileges ──────────────────────────────────────────────────────────────
SELECT pg_temp.chk('function is SECURITY DEFINER with search_path pinned',
  (SELECT prosecdef AND proconfig::text LIKE '%search_path=public%' FROM pg_proc WHERE proname='fit_pending_part'));
SELECT pg_temp.chk('anon cannot execute', NOT has_function_privilege('anon', 'public.fit_pending_part(bigint,numeric,bigint,text,text)', 'EXECUTE'));
SELECT pg_temp.chk('PUBLIC cannot execute', NOT EXISTS (
  SELECT 1 FROM pg_proc p, aclexplode(p.proacl) a WHERE p.proname='fit_pending_part' AND a.grantee = 0));
SELECT pg_temp.chk('authenticated can execute', has_function_privilege('authenticated', 'public.fit_pending_part(bigint,numeric,bigint,text,text)', 'EXECUTE'));
SELECT pg_temp.chk('anon call refused', pg_temp.as_user('', 'SELECT public.fit_pending_part(11, 1)') LIKE '42501%');

-- ── the gap #408 hit: the floor user cannot issue stock directly ─────────────
-- Assembly floor user receives 4 on its own job (Finish & Transfer is enough for that).
SELECT pg_temp.as_user_j(:ASM, 'SELECT public.receive_pending_part(11, 4)') AS r1 \gset
SELECT pg_temp.chk('Assembly floor user receives 4 → stock 4', (:'r1'::jsonb ->> 'success') = 'true' AND pg_temp.stock('GBX-F') = 4);
SELECT pg_temp.chk('same user is refused a direct production_issue (the #408 gap)',
  pg_temp.as_user(:ASM, $q$SELECT public.record_stock_movement('GBX-F','production_issue',-4,'pending_fit','x')$q$) LIKE '42501%');
SELECT pg_temp.chk('same user is refused a direct outward_log insert',
  pg_temp.as_user(:ASM, $q$INSERT INTO public.outward_log (event_date,type,ref,items) VALUES (current_date,'bom','M-20','[]')$q$) LIKE '42501%');

-- ── allowed department ──────────────────────────────────────────────────────
SELECT (:'r1'::jsonb ->> 'receipt_id') AS rid1 \gset
SELECT pg_temp.as_user_j(:ASM, format('SELECT public.fit_pending_part(11, 4, %s, %L)', :'rid1', 'Assembly')) AS f1 \gset
SELECT pg_temp.chk('assigned department (Finish & Transfer only) fits 4: success', (:'f1'::jsonb ->> 'fitted') = 'true' AND (:'f1'::jsonb ->> 'already_fitted') = 'false');
SELECT pg_temp.chk('stock back to 0 after the fit', pg_temp.stock('GBX-F') = 0);
SELECT pg_temp.chk('one production_issue of -4, reference pending_fit = receipt id',
  (SELECT count(*) = 1 AND sum(qty) = -4 AND bool_and(reference_id = :'rid1') AND bool_and(created_by = :ASM)
     FROM public.stock_movements WHERE reference_type='pending_fit'));
SELECT pg_temp.chk('outward BOM row under the machine serial with the part',
  (SELECT count(*) = 1 AND bool_and(type='bom' AND ref='M-20' AND serial_no='SN-F1' AND label='Pending part fitted' AND dept='Assembly'
           AND items->0->>'code'='GBX-F' AND (items->0->>'issueQty')::numeric = 4 AND note LIKE '%rack M-20-1#1%')
     FROM public.outward_log WHERE label='Pending part fitted'));
SELECT pg_temp.chk('fit row written and linked to the outward row',
  (SELECT count(*) = 1 AND bool_and(qty = 4 AND receipt_id = :'rid1'::bigint AND outward_id = (:'f1'::jsonb->>'outward_id')::bigint AND fitted_by = :ASM)
     FROM public.pending_item_fits WHERE pending_item_id = 11));
SELECT pg_temp.chk('audit row pending_item_fitted written by the caller',
  (SELECT count(*) = 1 AND bool_and(user_id = :ASM AND module='Machine' AND serial_no='SN-F1' AND qty = 4 AND details->>'via'='fit_pending_part')
     FROM public.audit_log WHERE type='pending_item_fitted'));
SELECT pg_temp.chk('stock_rpc_caller flag is off again after the call', COALESCE(current_setting('app.stock_rpc_caller', true), '') <> 'on');

-- ── no double issue ─────────────────────────────────────────────────────────
SELECT pg_temp.as_user_j(:ASM, format('SELECT public.fit_pending_part(11, 4, %s)', :'rid1')) AS f2 \gset
SELECT pg_temp.chk('same receipt again → already_fitted, nothing moved',
  (:'f2'::jsonb ->> 'already_fitted') = 'true' AND pg_temp.stock('GBX-F') = 0
  AND (SELECT count(*) FROM public.stock_movements WHERE reference_type='pending_fit') = 1
  AND (SELECT count(*) FROM public.outward_log WHERE label='Pending part fitted') = 1
  AND (SELECT count(*) FROM public.audit_log WHERE type='pending_item_fitted') = 1);
SELECT pg_temp.as_user_j(:ASM, 'SELECT public.fit_pending_part(11, 4)') AS f3 \gset
SELECT pg_temp.chk('no receipt id, everything already fitted → already_fitted, nothing moved',
  (:'f3'::jsonb ->> 'already_fitted') = 'true' AND (SELECT count(*) FROM public.pending_item_fits WHERE pending_item_id=11) = 1);
SELECT pg_temp.chk('Admin cannot double-issue either (no receipt id, 1 more)',
  (pg_temp.as_user_j(:ADM, 'SELECT public.fit_pending_part(11, 1)') ->> 'already_fitted') = 'true'
  AND (SELECT count(*) FROM public.stock_movements WHERE reference_type='pending_fit') = 1);
SELECT pg_temp.chk('direct insert into pending_item_fits refused',
  pg_temp.as_user(:SA, $q$INSERT INTO public.pending_item_fits (pending_item_id,machine_id,item_code,qty) VALUES (11,201,'GBX-F',1)$q$) LIKE '42501%');
SELECT pg_temp.chk('direct delete of a fit row refused',
  pg_temp.as_user(:SA, 'DELETE FROM public.pending_item_fits') LIKE '42501%'
  AND (SELECT count(*) FROM public.pending_item_fits) = 1);

-- ── quantity cap ────────────────────────────────────────────────────────────
SELECT pg_temp.as_user_j(:ASM, 'SELECT public.receive_pending_part(11, 3)') AS r2 \gset
SELECT (:'r2'::jsonb ->> 'receipt_id') AS rid2 \gset
SELECT pg_temp.chk('more than the receipt (4 > 3) refused, nothing moved',
  pg_temp.as_user(:ASM, format('SELECT public.fit_pending_part(11, 4, %s)', :'rid2')) LIKE '22023%' AND pg_temp.stock('GBX-F') = 3);
SELECT pg_temp.chk('more than received-minus-fitted (4 > 3) refused without receipt id',
  pg_temp.as_user(:ASM, 'SELECT public.fit_pending_part(11, 4)') LIKE '22023%' AND pg_temp.stock('GBX-F') = 3);
SELECT pg_temp.chk('zero / negative qty refused',
  pg_temp.as_user(:ASM, 'SELECT public.fit_pending_part(11, 0)') LIKE '22023%'
  AND pg_temp.as_user(:ASM, 'SELECT public.fit_pending_part(11, -1)') LIKE '22023%');
SELECT pg_temp.chk('a receipt of another job refused',
  pg_temp.as_user(:ADM, format('SELECT public.fit_pending_part(12, 1, %s)', :'rid2')) LIKE '22023%');
SELECT pg_temp.chk('partial fit of 2 of the 3 accepted', pg_temp.as_user(:ASM, 'SELECT public.fit_pending_part(11, 2)') = '00000' AND pg_temp.stock('GBX-F') = 1);
SELECT pg_temp.chk('then only 1 is left: 2 refused, 1 accepted',
  pg_temp.as_user(:ASM, 'SELECT public.fit_pending_part(11, 2)') LIKE '22023%'
  AND pg_temp.as_user(:ASM, 'SELECT public.fit_pending_part(11, 1)') = '00000' AND pg_temp.stock('GBX-F') = 0);
SELECT pg_temp.chk('job 11 fitted total = 7 = received total',
  (SELECT sum(qty) FROM public.pending_item_fits WHERE pending_item_id=11) = 7
  AND (SELECT received_qty FROM public.pending_handover_items WHERE id=11) = 7);
SELECT pg_temp.chk('a job with nothing received cannot be fitted (Admin)',
  pg_temp.as_user(:ADM, 'SELECT public.fit_pending_part(12, 1)') LIKE '22023%');
SELECT pg_temp.chk('a job without an item code is refused',
  pg_temp.as_user(:ADM, 'SELECT public.fit_pending_part(14, 1)') LIKE '22023%');
-- Someone else took the stock in between: the fit fails as a whole (no outward/fit/audit row).
SELECT pg_temp.as_user_j(:ASM, 'SELECT public.receive_pending_part(11, 2)') AS r3 \gset
SELECT pg_temp.as_service($q$SELECT public.record_stock_movement('GBX-F','production_issue',-2,'test','drain')$q$) AS d \gset
SELECT pg_temp.chk('stock gone meanwhile → refused, all or nothing',
  pg_temp.as_user(:ASM, 'SELECT public.fit_pending_part(11, 2)') LIKE '23514%'
  AND (SELECT count(*) FROM public.pending_item_fits WHERE pending_item_id=11) = 3
  AND (SELECT count(*) FROM public.audit_log WHERE type='pending_item_fitted') = 3);

-- ── denied: other department, disabled, unknown job ─────────────────────────
SELECT pg_temp.as_user_j(:MEC, 'SELECT public.receive_pending_part(12, 2)') AS r4 \gset
SELECT (:'r4'::jsonb ->> 'receipt_id') AS rid4 \gset
SELECT pg_temp.chk('Assembly floor user denied on the Mechanical job (machine is in Assembly)',
  pg_temp.as_user(:ASM, format('SELECT public.fit_pending_part(12, 2, %s)', :'rid4')) LIKE '42501%' AND pg_temp.stock('GBX-F') = 2);
SELECT pg_temp.chk('Mechanical floor user denied on the Assembly job',
  pg_temp.as_user(:MEC, 'SELECT public.fit_pending_part(11, 1)') LIKE '42501%');
SELECT pg_temp.chk('Mechanical floor user (assigned dept) fits its own job',
  pg_temp.as_user(:MEC, format('SELECT public.fit_pending_part(12, 2, %s, %L)', :'rid4', 'Mechanical')) = '00000' AND pg_temp.stock('GBX-F') = 0);
SELECT pg_temp.chk('disabled user denied', pg_temp.as_user(:DIS, 'SELECT public.fit_pending_part(11, 1)') LIKE '42501%');
SELECT pg_temp.chk('unknown job → not found', pg_temp.as_user(:ADM, 'SELECT public.fit_pending_part(999, 1)') LIKE 'P0002%');
-- Floor user WITHOUT Finish & Transfer in the right department is denied.
UPDATE public.users SET overrides = jsonb_set(overrides, '{actions,machines,finishTransfer}', 'false') WHERE id = :ASM;
SELECT pg_temp.as_user_j(:ADM, 'SELECT public.receive_pending_part(11, 1)') AS r5 \gset
SELECT pg_temp.chk('Assembly user without Finish & Transfer denied',
  pg_temp.as_user(:ASM, 'SELECT public.fit_pending_part(11, 1)') LIKE '42501%');
UPDATE public.users SET overrides = :FLOOR::jsonb WHERE id = :ASM;

-- ── Stores job: Store Manager (inward.submit) and Admin ─────────────────────
SELECT pg_temp.as_user_j(:STO, 'SELECT public.receive_pending_part(13, 2)') AS r6 \gset
SELECT pg_temp.chk('Store Manager fits a Stores job',
  pg_temp.as_user(:STO, format('SELECT public.fit_pending_part(13, 2, %s)', :'r6'::jsonb ->> 'receipt_id')) = '00000');
SELECT pg_temp.chk('Assembly floor user denied on the Stores job',
  pg_temp.as_user(:ASM, 'SELECT public.fit_pending_part(13, 1)') LIKE '42501%');
SELECT pg_temp.chk('Admin fits any job (the leftover 1 on job 11)',
  pg_temp.as_user(:ADM, 'SELECT public.fit_pending_part(11, 1)') = '00000' AND pg_temp.stock('GBX-F') = 0);

SELECT CASE WHEN count(*) FILTER (WHERE NOT ok) = 0 THEN 'PASSED ' ELSE 'FAILED ' END || count(*) FILTER (WHERE ok) || '/' || count(*) FROM t_results;
