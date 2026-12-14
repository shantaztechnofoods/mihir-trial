-- Tests for migration 105: trial report template per BOM + BOMs linked for Trial share it
-- (owner 2026-12-14 14:04 / 14:07 IST). Runs against erp_test built with 001..105:
--   bash tests/db/build_local_db.sh 105
--   su postgres -c "psql -q -d erp_test -f tests/db/105_bom_trial_template_tests.sql" 2>&1 | grep -E 'FAIL|PASSED|FAILED'
-- On a 104 build every check fails (no columns, no functions).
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
CREATE OR REPLACE FUNCTION pg_temp.as_anon(p_sql text) RETURNS text LANGUAGE plpgsql AS $$
DECLARE v text;
BEGIN
  PERFORM set_config('request.jwt.claim.role', 'anon', true);
  SET LOCAL ROLE anon;
  BEGIN EXECUTE p_sql; v := '00000'; EXCEPTION WHEN OTHERS THEN v := SQLSTATE || ' ' || SQLERRM; END;
  RESET ROLE; PERFORM set_config('request.jwt.claim.role', '', true);
  RETURN v;
END $$;

\set SA  '''c0000000-0000-0000-0000-000000000001'''
\set ADM '''c0000000-0000-0000-0000-000000000002'''
\set ASM '''c0000000-0000-0000-0000-000000000004'''
\set DIS '''c0000000-0000-0000-0000-000000000005'''
\set STO '''c0000000-0000-0000-0000-000000000006'''
INSERT INTO auth.users (id, email) VALUES (:SA,'sa@t'),(:ADM,'adm@t'),(:ASM,'asm@t'),(:DIS,'dis@t'),(:STO,'sto@t');
UPDATE public.users SET role_key='super_admin', status='active', full_name='Owner SA' WHERE id=:SA;
UPDATE public.users SET role_key='Admin', status='active' WHERE id=:ADM;
UPDATE public.users SET role_key='dept_staff', status='active', departments='{Assembly}' WHERE id=:ASM;
UPDATE public.users SET role_key='Admin', status='disabled' WHERE id=:DIS;
UPDATE public.users SET role_key='Store Manager', status='active' WHERE id=:STO;

INSERT INTO public.bom_definitions (key, label, items) VALUES
 ('TT-M10','K','[]'),('TT-R10','R','[]'),('TT-D10','D','[]'),('TT-M15','K','[]'),('TT-X','X','[]');
\set TPL '''''''{"v":1,"sections":[{"id":"checks","on":false}]}'''''''

SELECT pg_temp.chk('columns exist, NULL on every BOM (today''s full form, not linked)',
  (SELECT count(*)=0 FROM public.bom_definitions WHERE trial_template IS NOT NULL OR trial_link_group IS NOT NULL));
SELECT pg_temp.chk('anon cannot save a template', pg_temp.as_anon($q$SELECT public.bom_save_trial_template('TT-M10','{"sections":[]}')$q$) LIKE '42501%');
SELECT pg_temp.chk('disabled Admin refused', pg_temp.as_user(:DIS,$q$SELECT public.bom_save_trial_template('TT-M10','{"sections":[]}')$q$) LIKE '42501%');
SELECT pg_temp.chk('department staff refused', pg_temp.as_user(:ASM,$q$SELECT public.bom_save_trial_template('TT-M10','{"sections":[]}')$q$) LIKE '42501%');
SELECT pg_temp.chk('Store Manager (no editBOM) refused', pg_temp.as_user(:STO,$q$SELECT public.bom_set_trial_links('TT-M10',ARRAY['TT-R10'])$q$) LIKE '42501%');
SELECT pg_temp.chk('Admin cannot write trial_template directly (guard)', pg_temp.as_user(:ADM,$q$UPDATE public.bom_definitions SET trial_template='{"sections":[]}' WHERE key='TT-M10'$q$) LIKE '42501%');
SELECT pg_temp.chk('Admin cannot write trial_link_group directly (guard)', pg_temp.as_user(:ADM,$q$UPDATE public.bom_definitions SET trial_link_group='g' WHERE key='TT-M10'$q$) LIKE '42501%');
SELECT pg_temp.chk('normal BOM edit (label / items) still works for Admin — call ok', pg_temp.as_user(:ADM,$q$UPDATE public.bom_definitions SET label='K10' WHERE key='TT-M10'$q$) = '00000');
SELECT pg_temp.chk('normal BOM edit (label / items) still works for Admin', (SELECT label='K10' FROM public.bom_definitions WHERE key='TT-M10'));
SELECT pg_temp.chk('invalid template refused (22023)', pg_temp.as_user(:ADM,$q$SELECT public.bom_save_trial_template('TT-M10','[1]')$q$) LIKE '22023%');
SELECT pg_temp.chk('unknown BOM refused', pg_temp.as_user(:ADM,$q$SELECT public.bom_save_trial_template('NOPE','{"sections":[]}')$q$) LIKE 'P0002%');
SELECT pg_temp.chk('nothing written by the refusals', (SELECT count(*)=0 FROM public.bom_definitions WHERE trial_template IS NOT NULL OR trial_link_group IS NOT NULL)
  AND (SELECT count(*)=0 FROM public.audit_log WHERE type IN ('bom_trial_template_updated','bom_link_updated')));

SELECT pg_temp.chk('Admin saves a template on a single BOM', pg_temp.as_user(:ADM,'SELECT public.bom_save_trial_template(''TT-M15'',' || :TPL || ')') = '00000');
SELECT pg_temp.chk('only that BOM got it', (SELECT count(*)=1 FROM public.bom_definitions WHERE trial_template IS NOT NULL)
  AND (SELECT trial_template->'sections'->0->>'id'='checks' FROM public.bom_definitions WHERE key='TT-M15'));
SELECT pg_temp.chk('audit bom_trial_template_updated with who + keys',
  (SELECT count(*)=1 FROM public.audit_log WHERE type='bom_trial_template_updated' AND user_role='Admin' AND ref='TT-M15' AND details->'keys'='["TT-M15"]'::jsonb));

SELECT pg_temp.chk('self link refused', pg_temp.as_user(:SA,$q$SELECT public.bom_set_trial_links('TT-M10',ARRAY['TT-M10'])$q$) LIKE '22023%');
SELECT pg_temp.chk('4 BOMs in one group refused', pg_temp.as_user(:SA,$q$SELECT public.bom_set_trial_links('TT-M10',ARRAY['TT-R10','TT-D10','TT-X'])$q$) LIKE '22023%');
SELECT pg_temp.chk('unknown partner refused', pg_temp.as_user(:SA,$q$SELECT public.bom_set_trial_links('TT-M10',ARRAY['NOPE'])$q$) LIKE 'P0002%');
SELECT pg_temp.chk('Super Admin links M10 + R10 (M10''s template is shared)', pg_temp.as_user(:SA,$q$SELECT public.bom_set_trial_links('TT-M10',ARRAY['TT-R10'])$q$) = '00000');
SELECT pg_temp.chk('M10 and R10 carry one link group, nothing else linked',
  (SELECT count(DISTINCT trial_link_group)=1 AND count(*)=2 FROM public.bom_definitions WHERE key IN ('TT-M10','TT-R10') AND trial_link_group IS NOT NULL)
  AND (SELECT count(*)=2 FROM public.bom_definitions WHERE trial_link_group IS NOT NULL));
SELECT pg_temp.chk('audit bom_link_updated', (SELECT count(*)=1 FROM public.audit_log WHERE type='bom_link_updated' AND action LIKE 'BOMs linked for Trial: TT-M10 + TT-R10%'));
SELECT pg_temp.chk('saving on R10 writes the SAME template on M10 (linked edit shared) — call ok', pg_temp.as_user(:ADM,'SELECT public.bom_save_trial_template(''TT-R10'',' || :TPL || ')') = '00000');
SELECT pg_temp.chk('saving on R10 writes the SAME template on M10 (linked edit shared)', (SELECT count(DISTINCT trial_template::text)=1 AND count(*)=2 FROM public.bom_definitions WHERE key IN ('TT-M10','TT-R10') AND trial_template IS NOT NULL)
  AND (SELECT details->'keys'='["TT-M10","TT-R10"]'::jsonb FROM public.audit_log WHERE type='bom_trial_template_updated' ORDER BY id DESC LIMIT 1));
SELECT pg_temp.chk('a 3rd BOM (D10) joins the group and gets the shared template — call ok', pg_temp.as_user(:SA,$q$SELECT public.bom_set_trial_links('TT-M10',ARRAY['TT-R10','TT-D10'])$q$) = '00000');
SELECT pg_temp.chk('a 3rd BOM (D10) joins the group and gets the shared template', (SELECT count(DISTINCT trial_link_group)=1 AND count(*)=3 AND count(DISTINCT trial_template::text)=1 FROM public.bom_definitions WHERE key IN ('TT-M10','TT-R10','TT-D10')));
SELECT pg_temp.chk('saving NULL resets the whole group to the full form — call ok', pg_temp.as_user(:ADM,$q$SELECT public.bom_save_trial_template('TT-D10',NULL)$q$) = '00000');
SELECT pg_temp.chk('saving NULL resets the whole group to the full form', (SELECT count(*)=0 FROM public.bom_definitions WHERE key IN ('TT-M10','TT-R10','TT-D10') AND trial_template IS NOT NULL));
SELECT pg_temp.chk('re-link M10 with only R10: D10 leaves the group — call ok', pg_temp.as_user(:SA,$q$SELECT public.bom_set_trial_links('TT-M10',ARRAY['TT-R10'])$q$) = '00000');
SELECT pg_temp.chk('re-link M10 with only R10: D10 leaves the group', (SELECT trial_link_group IS NULL FROM public.bom_definitions WHERE key='TT-D10')
  AND (SELECT count(*)=2 FROM public.bom_definitions WHERE trial_link_group IS NOT NULL));
SELECT pg_temp.chk('linking R10 into a new group with X dissolves the old group of one (M10 unlinked) — call ok', pg_temp.as_user(:SA,$q$SELECT public.bom_set_trial_links('TT-X',ARRAY['TT-R10'])$q$) = '00000');
SELECT pg_temp.chk('linking R10 into a new group with X dissolves the old group of one (M10 unlinked)', (SELECT trial_link_group IS NULL FROM public.bom_definitions WHERE key='TT-M10')
  AND (SELECT count(DISTINCT trial_link_group)=1 AND count(*)=2 FROM public.bom_definitions WHERE key IN ('TT-X','TT-R10') AND trial_link_group IS NOT NULL));
SELECT pg_temp.chk('empty partners unlinks both — call ok', pg_temp.as_user(:ADM,$q$SELECT public.bom_set_trial_links('TT-X','{}')$q$) = '00000');
SELECT pg_temp.chk('empty partners unlinks both', (SELECT count(*)=0 FROM public.bom_definitions WHERE trial_link_group IS NOT NULL));
SELECT pg_temp.chk('BOM rename still works with the guard — call ok', pg_temp.as_user(:ADM,$q$UPDATE public.bom_definitions SET key='TT-M15B' WHERE key='TT-M15'$q$) = '00000');
SELECT pg_temp.chk('BOM rename still works with the guard', (SELECT trial_template IS NOT NULL FROM public.bom_definitions WHERE key='TT-M15B'));
SELECT pg_temp.chk('functions: SECURITY DEFINER, anon no, authenticated yes, internals hidden',
  (SELECT bool_and(prosecdef) FROM pg_proc WHERE proname IN ('bom_save_trial_template','bom_set_trial_links','bom_trial_caller'))
  AND NOT has_function_privilege('anon','public.bom_save_trial_template(text,jsonb)','EXECUTE')
  AND NOT has_function_privilege('anon','public.bom_set_trial_links(text,text[])','EXECUTE')
  AND has_function_privilege('authenticated','public.bom_save_trial_template(text,jsonb)','EXECUTE')
  AND has_function_privilege('authenticated','public.bom_set_trial_links(text,text[])','EXECUTE')
  AND NOT has_function_privilege('authenticated','public.bom_trial_caller()','EXECUTE'));

SELECT 'FAILED: ' || count(*) FROM t_results WHERE NOT ok;
SELECT 'PASSED: ' || count(*) FROM t_results WHERE ok;
