-- Tests for migration 108: machine_log.rack_left_slot / rack_left_at — when a rack unit was emptied
-- (owner 2026-12-14 17:56 / 17:58 IST: "Fill Rack" red after 2 days). Runs against erp_test built
-- with 001..108:
--   bash tests/db/build_local_db.sh 108
--   su postgres -c "psql -q -d erp_test -f tests/db/108_rack_left_stamp_tests.sql" 2>&1 | grep -E 'FAIL|PASSED|FAILED'
-- On a build without 108 every check fails (no rack_left_* columns).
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
  PERFORM set_config('request.jwt.claim.sub', p_uid, true); PERFORM set_config('request.jwt.claim.role', 'authenticated', true);
  SET LOCAL ROLE authenticated;
  BEGIN EXECUTE p_sql; v := '00000'; EXCEPTION WHEN OTHERS THEN v := SQLSTATE || ' ' || SQLERRM; END;
  RESET ROLE; PERFORM set_config('request.jwt.claim.sub', '', true); PERFORM set_config('request.jwt.claim.role', '', true);
  RETURN v;
END $$;

\set SA  '''b0000000-0000-0000-0000-000000000001'''
\set ASM '''b0000000-0000-0000-0000-000000000004'''
INSERT INTO auth.users (id, email) VALUES (:SA,'sa@t'),(:ASM,'asm@t');
UPDATE public.users SET role_key='super_admin', status='active', full_name='Owner SA' WHERE id=:SA;
UPDATE public.users SET role_key='dept_staff', status='active', departments='{Assembly}' WHERE id=:ASM;

-- 601 on M-10 (1), 602 on R-10 (1) in Assembly, 603 Direct Production (no slot), 604 M-15 (2) on the rack.
INSERT INTO public.machine_log (id,bom_key,bom_label,serial_no,stage,status,created_date,history,current_department,rack_slot) VALUES
 (601,'M-10','K','SZKM101026601','BOM Issued','active',current_date,'[]','Assembly','M-10-1#1'),
 (602,'R-10','R','SZKR101126602','Assembly','active',current_date,'[]','Assembly','R-10-1#1'),
 (603,'M-20','K','SZKM201026603','Assembly','active',current_date,'[]','Assembly',NULL),
 (604,'M-15','K','SZKM151026604','BOM Issued','active',current_date,'[]','Assembly','M-15-1#2');

SELECT pg_temp.chk('a new machine starts with no stamp',
  (SELECT bool_and(rack_left_slot IS NULL AND rack_left_at IS NULL) FROM public.machine_log WHERE id BETWEEN 601 AND 604));

UPDATE public.machine_log SET rack_left_slot='X-1-1#1', rack_left_at='2020-01-01' WHERE id=604;
SELECT pg_temp.chk('a write that keeps the machine on the rack cannot set the stamp',
  (SELECT rack_left_slot IS NULL AND rack_left_at IS NULL FROM public.machine_log WHERE id=604));

UPDATE public.machine_log SET stage='Assembly', current_department='Assembly' WHERE id=601;
SELECT pg_temp.chk('BOM Issued → Assembly with the slot kept is still on the rack (no stamp)',
  (SELECT rack_left_slot IS NULL FROM public.machine_log WHERE id=601));

UPDATE public.machine_log SET rack_slot=NULL WHERE id=601;
SELECT pg_temp.chk('clearing rack_slot stamps the old slot with now()',
  (SELECT rack_left_slot='M-10-1#1' AND rack_left_at > now() - interval '1 minute' FROM public.machine_log WHERE id=601));

UPDATE public.machine_log SET stage='Mechanical', current_department='Mechanical' WHERE id=602;
SELECT pg_temp.chk('leaving Assembly with rack_slot still set stamps that slot',
  (SELECT rack_left_slot='R-10-1#1' AND rack_left_at IS NOT NULL FROM public.machine_log WHERE id=602));

UPDATE public.machine_log SET rack_left_at='2026-01-01T00:00:00Z' WHERE id=602;
UPDATE public.machine_log SET stage='Electrical', current_department='Electrical' WHERE id=602;
SELECT pg_temp.chk('a later move keeps the stamp (no overwrite, no forge)',
  (SELECT rack_left_slot='R-10-1#1' AND rack_left_at > now() - interval '1 minute' FROM public.machine_log WHERE id=602));

UPDATE public.machine_log SET stage='Mechanical' WHERE id=603;
SELECT pg_temp.chk('a Direct Production machine (no slot) never gets a stamp',
  (SELECT rack_left_slot IS NULL FROM public.machine_log WHERE id=603));

UPDATE public.machine_log SET rack_slot='M-15-1#1' WHERE id=604;
SELECT pg_temp.chk('moving to another unit stamps the unit it left',
  (SELECT rack_left_slot='M-15-1#2' FROM public.machine_log WHERE id=604));

-- Each as_user call is its own statement: a check in the same SELECT would read the row from
-- before the call (statement snapshot).
CREATE TEMP TABLE t_calls (k text, v text);
GRANT ALL ON t_calls TO authenticated;
INSERT INTO t_calls SELECT 'clear', pg_temp.as_user(:SA, 'UPDATE public.machine_log SET rack_slot=NULL WHERE id=604');
SELECT pg_temp.chk('an app user clearing the slot (RLS path) also stamps it',
  (SELECT v FROM t_calls WHERE k='clear') = '00000'
  AND (SELECT rack_left_slot='M-15-1#1' FROM public.machine_log WHERE id=604));

INSERT INTO t_calls SELECT 'forge', pg_temp.as_user(:SA, 'UPDATE public.machine_log SET rack_left_slot=''M-20-1#1'', rack_left_at=''2020-01-01'' WHERE id=604');
SELECT pg_temp.chk('an app user cannot forge the stamp',
  (SELECT v FROM t_calls WHERE k='forge') = '00000'
  AND (SELECT rack_left_slot='M-15-1#1' AND rack_left_at > now() - interval '1 minute' FROM public.machine_log WHERE id=604));

SELECT pg_temp.chk('trigger function is not callable by app roles',
  NOT has_function_privilege('authenticated','public.machine_rack_left_stamp()','EXECUTE')
  AND NOT has_function_privilege('anon','public.machine_rack_left_stamp()','EXECUTE'));

SELECT 'FAILED: ' || count(*) FROM t_results WHERE NOT ok;
SELECT 'PASSED: ' || count(*) FROM t_results WHERE ok;
