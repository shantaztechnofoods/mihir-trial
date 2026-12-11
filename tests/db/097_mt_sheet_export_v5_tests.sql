-- Tests for migration 097 (mt_sheet_export_recovery: raw paged recovery export for the
-- Machine Tracker Google Sheet v5 / PC backup). This file applies 097 ITSELF, after
-- recording the 085/085d export, so it can prove the existing parts are byte-identical.
--   bash tests/db/build_local_db.sh 096
--   su postgres -c "psql -q -d erp_test -f tests/db/097_mt_sheet_export_v5_tests.sql" | grep -E 'FAIL|PASSED|FAILED'
\set ON_ERROR_STOP off
\pset format unaligned
\pset tuples_only on
CREATE TEMP TABLE t_results (name text, ok boolean);
GRANT ALL ON t_results TO PUBLIC;
CREATE OR REPLACE FUNCTION pg_temp.chk(p_name text, p_ok boolean) RETURNS void LANGUAGE plpgsql AS $$
BEGIN INSERT INTO t_results VALUES (p_name, coalesce(p_ok,false));
      RAISE NOTICE '%  %', CASE WHEN coalesce(p_ok,false) THEN 'PASS' ELSE 'FAIL' END, p_name; END $$;
-- Run p_sql as anon (the Apps Script calls with the anon key). Returns SQLSTATE or '00000'.
CREATE OR REPLACE FUNCTION pg_temp.as_anon(p_sql text) RETURNS text LANGUAGE plpgsql AS $$
DECLARE v text;
BEGIN
  PERFORM set_config('request.jwt.claim.role', 'anon', true);
  SET LOCAL ROLE anon;
  BEGIN EXECUTE p_sql; v := '00000'; EXCEPTION WHEN OTHERS THEN v := SQLSTATE || ' ' || SQLERRM; END;
  RESET ROLE; PERFORM set_config('request.jwt.claim.role', '', true);
  RETURN v;
END $$;
CREATE TEMP TABLE t_out (name text, v jsonb);
GRANT ALL ON t_out TO PUBLIC;
-- strip the volatile server_time so two calls can be compared
CREATE OR REPLACE FUNCTION pg_temp.nt(j jsonb) RETURNS jsonb LANGUAGE sql AS $$ SELECT j - 'server_time' $$;

-- local stand-in for Supabase's extensions.digest (pgcrypto lives in public here)
CREATE OR REPLACE FUNCTION extensions.digest(text, text) RETURNS bytea LANGUAGE sql IMMUTABLE
  AS $$ SELECT public.digest($1, $2) $$;
GRANT USAGE ON SCHEMA extensions TO anon, authenticated;

\set KEY  '''k-approved-0123456789012345678901234567890123456789'''
\set KEY2 '''k-revoked-01234567890123456789012345678901234567890'''
INSERT INTO public.sheet_sync_clients (key_hash, label, status, approved_at, last_seen_at) VALUES
  (encode(public.digest(:KEY, 'sha256'), 'hex'), 'v5 test', 'approved', now(), '2026-01-01 00:00+00'),
  (encode(public.digest(:KEY2, 'sha256'), 'hex'), 'old', 'revoked', now(), NULL);

-- ── seed ──────────────────────────────────────────────────────────────────────
\set SA  '''d0000000-0000-0000-0000-000000000001'''
\set PRD '''d0000000-0000-0000-0000-000000000002'''
INSERT INTO auth.users (id, email) VALUES (:SA,'sa@t'),(:PRD,'prd@t');
UPDATE public.users SET role_key='super_admin', status='active', full_name='Owner', mobile='9999911111' WHERE id=:SA;
UPDATE public.users SET role_key='Production', status='active', full_name='Ravi', mobile='9999922222', departments='{Assembly}' WHERE id=:PRD;
INSERT INTO public.employee_signatures (id, user_id, signature_svg) VALUES (701, :PRD, '<svg>RAVI-SIGNATURE</svg>');
INSERT INTO public.backup_secrets (key, value) VALUES ('db_backup_cron_token', 'TOP-SECRET-BACKUP-TOKEN') ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value;
INSERT INTO public.settings (key, value) VALUES ('org', jsonb_build_object(
  'companyName', 'Shantaz', 'waApiKey', 'SECRET-WA-KEY', 'waGeminiKey', 'SECRET-GEMINI', 'waAnthropicKey', 'SECRET-ANTHROPIC',
  'waDirectory', jsonb_build_array('+91-SECRET-PHONE'), 'email', 'office@x',
  'employeeMembers', jsonb_build_array(jsonb_build_object('id', 'e1', 'name', 'Mohan', 'departments', jsonb_build_array('Assembly'), 'active', true)),
  'departmentHeads', jsonb_build_object('Assembly', 'Ravi', 'workCalendar', jsonb_build_object('working_days', jsonb_build_array('2026-12-09'))),
  'department_workflow', jsonb_build_object('dept_durations', jsonb_build_object('Assembly', jsonb_build_object('minutes', 1440)),
       'weekly_off_days', jsonb_build_array(2), 'holidays', jsonb_build_array(jsonb_build_object('date', '2026-12-25', 'name', 'Christmas')),
       'accept_timeout_minutes', 120, 'apiToken', 'SECRET-NESTED-TOKEN')))
  ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value;
INSERT INTO public.settings (key, value) VALUES ('integration_api_key', '"SECRET-ROW-KEY"') ON CONFLICT DO NOTHING;
INSERT INTO public.bom_definitions (key, label, rack_capacity, items, dept_durations) VALUES
  ('M-10', 'Kneading', 4, '[{"code":"GBX-T","qty":1}]', '{"Assembly":{"minutes":1440}}'),
  ('M-2', 'Sheeter', 2, '[]', NULL), ('m-3', 'lower', 1, '[]', NULL)
  ON CONFLICT (key) DO NOTHING;
INSERT INTO public.items (code, name, category, unit, stock, min_stock, is_critical) VALUES
  ('GBX-T', 'Gearbox T', 'Mech', 'Nos', 10, 1, true), ('BLT-T', 'Bolt T', 'Mech', 'Set', 20, 1, false);
INSERT INTO public.outward_log (id, event_date, type, ref, label, units, serial_no, issue_id, items) VALUES
  (9001, current_date, 'bom', 'M-10', 'Kneading', 1, 'SN-R1', 9001,
   '[{"code":"GBX-T","issueQty":1,"criticalInput":"GB-778","inv":{"stock":9}},{"code":"BLT-T","issueQty":2}]');
INSERT INTO public.machine_log (id, issue_id, bom_key, bom_label, serial_no, stage, status, created_date, history, current_department, rack_slot, trial_certificate)
VALUES (100, 9001, 'M-10', 'Kneading', 'SN-R1', 'Assembly', 'active', current_date,
        '[{"stage":"Assembly","note":"Production started"}]', 'Assembly', NULL,
        '{"r":"230","y":"231","b":"229","operatorSignature":"<svg>TRIAL-SIG</svg>"}'),
       (101, NULL, 'M-10', 'Kneading', 'SN-A1', 'Mechanical', 'active', current_date, '[]', 'Mechanical', NULL, NULL);
INSERT INTO public.handover_events (id, machine_id, bom_key, serial_no, from_department, to_department, sent_by, sent_at,
   expected_duration_minutes, actual_duration_minutes, status, accept_timeout_minutes, main_employee_signature_svg, main_employee_name)
VALUES (501, 101, 'M-10', 'SN-A1', 'Assembly', 'Mechanical', :PRD, now() - interval '2 hours', 1440, 1300, 'pending', 120,
        '<svg>HANDOVER-SIG</svg>', 'Ravi');
INSERT INTO public.pending_handover_items (id, machine_id, raised_in_handover_id, raised_in_department, raised_by, description, kind, item_code, item_name, qty, assigned_department)
VALUES (601, 101, 501, 'Assembly', :PRD, 'Gearbox owed', 'owed', 'GBX-T', 'Gearbox T', 1, 'Stores');
INSERT INTO public.checklist_responses (id, machine_id, handover_id, department, template_name, answers, submitted_by)
VALUES (801, 101, 501, 'Assembly', 'Before Transfer', '[{"q":"Bolts tight","a":true}]', :PRD);
INSERT INTO public.department_ratings (id, machine_id, department, handover_id, rating) VALUES (901, 101, 'Assembly', 501, 4);
INSERT INTO storage.buckets (id, name) VALUES ('machine-attachments', 'machine-attachments') ON CONFLICT DO NOTHING;
INSERT INTO public.machine_attachments (id, machine_id, department, stage, kind, storage_path, file_name, file_size, mime_type, uploaded_by)
VALUES (301, 101, 'Assembly', 'Assembly', 'photo', '101/abc.jpg', 'abc.jpg', 1234, 'image/jpeg', :PRD);
INSERT INTO storage.objects (bucket_id, name, metadata) VALUES ('machine-attachments', '101/abc.jpg', '{"size":1234}');
INSERT INTO public.backup_files (src, drive_id, size) VALUES ('machine-attachments/101/abc.jpg', 'drv-1', 1234), ('item-media/x.png', 'drv-2', 5);
INSERT INTO public.stock_movements (item_id, item_code, item_name, movement_type, qty, before_stock, after_stock, reference_type, reference_id)
SELECT id, code, name, 'production_issue', -1, 10, 9, 'BOM', '9001' FROM public.items WHERE code = 'GBX-T';
INSERT INTO public.stock_movements (item_id, item_code, item_name, movement_type, qty, before_stock, after_stock, reference_type, reference_id)
SELECT id, code, name, 'purchase_in', 5, 9, 14, 'PO', 'PO-1' FROM public.items WHERE code = 'GBX-T';
-- 25 Machine audit rows (paging) + a Settings row holding a secret (must never leave)
INSERT INTO public.audit_log (user_name, type, module, action, ref, serial_no, details, ip_address)
SELECT 'Ravi', 'handover_sent', 'Machine', 'sent ' || g, 'M-10', 'SN-A1',
       jsonb_build_object('big', repeat('x', 3000), 'n', g), '10.9.8.7'
  FROM generate_series(1, 25) g;
INSERT INTO public.audit_log (user_name, type, module, action, old_value, new_value)
VALUES ('Owner', 'user_edit', 'User Mgmt', 'User Updated: ravi',
        '{"waApiKey":"SECRET-AUDIT-OLD","mobile":"9999911111","role":"Production"}',
        '{"waApiKey":"SECRET-AUDIT-NEW","mobile":"9999922222","contact":{"phone":"9999922222"}}');
INSERT INTO public.audit_log (user_name, type, module, action, details)
VALUES ('Owner', 'user_departments_updated', 'Settings', 'Ravi -> Assembly', '{"departments":["Assembly"],"nested":{"apiToken":"SECRET-AUDIT-NESTED"}}'),
       ('Owner', 'login', 'Auth', 'login', '{"who":"AUTH-ROW-OUT-OF-SCOPE"}');
-- ad-hoc cleanup table as on Trial (only the 31 Oct one; the 2 Nov one is absent here)
CREATE TABLE IF NOT EXISTS public.cleanup_backup_20261031 (src text, row_id bigint, data jsonb, backed_up_at timestamptz default now());
INSERT INTO public.cleanup_backup_20261031 (src, row_id, data) VALUES
  ('machine_log', 77, '{"id":77,"serial_no":"SN-OLD"}'),
  ('audit_log', 5, '{"id":5,"module":"Machine","action":"old"}'),
  ('audit_log', 6, '{"id":6,"module":"Settings","new_value":{"waApiKey":"SECRET-CLEANUP","mobile":"9999911111"}}');
ALTER TABLE public.cleanup_backup_20261031 ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.cleanup_backup_20261031 FROM anon, authenticated;

-- ── BEFORE 097: record the existing sheet export ─────────────────────────────
INSERT INTO t_out SELECT 'export_before', pg_temp.nt(public.mt_sheet_export(:KEY,
  ARRAY['machines','handovers','pending_items','receipts','bom_issues','checklists','attachments','activity','recent','users','boms']));
INSERT INTO t_out SELECT 'version_before', pg_temp.nt(public.mt_sheet_version(:KEY));
INSERT INTO t_out SELECT 'src_before', jsonb_build_object(
  'export', md5(pg_get_functiondef('public.mt_sheet_export(text,text[])'::regprocedure)),
  'version', md5(pg_get_functiondef('public.mt_sheet_version(text)'::regprocedure)),
  'auth', md5(pg_get_functiondef('public.mt_sheet_auth(text)'::regprocedure)));
-- mt_sheet_version (085) stamps last_seen_at; reset it so section 2 can prove 097 writes nothing
UPDATE public.sheet_sync_clients SET last_seen_at = '2026-01-01 00:00+00' WHERE label = 'v5 test';
CREATE TEMP TABLE t_counts AS
  SELECT relname, (xpath('/row/c/text()', query_to_xml(format('select count(*) as c from public.%I', relname), false, true, '')))[1]::text::bigint AS n
    FROM pg_class WHERE relnamespace = 'public'::regnamespace AND relkind = 'r';

-- ── apply 097 ────────────────────────────────────────────────────────────────
\ir ../../supabase/migrations/097_mt_sheet_export_v5.sql
SELECT pg_temp.chk('097 applied: function exists', to_regprocedure('public.mt_sheet_export_recovery(text,text,text,integer,timestamptz)') IS NOT NULL);
\ir ../../supabase/migrations/097_mt_sheet_export_v5.sql
SELECT pg_temp.chk('097 is safe to run twice', to_regprocedure('public.mt_sheet_export_recovery(text,text,text,integer,timestamptz)') IS NOT NULL);

-- ── 1. existing parts byte-compatible ────────────────────────────────────────
SELECT pg_temp.chk('1 mt_sheet_export output identical after 097 (all 11 parts)',
  (SELECT v FROM t_out WHERE name='export_before') = pg_temp.nt(public.mt_sheet_export(:KEY,
    ARRAY['machines','handovers','pending_items','receipts','bom_issues','checklists','attachments','activity','recent','users','boms'])));
SELECT pg_temp.chk('1 mt_sheet_version output identical after 097',
  (SELECT v FROM t_out WHERE name='version_before') = pg_temp.nt(public.mt_sheet_version(:KEY)));
SELECT pg_temp.chk('1 mt_sheet_export / version / auth source unchanged',
  (SELECT v FROM t_out WHERE name='src_before') = jsonb_build_object(
    'export', md5(pg_get_functiondef('public.mt_sheet_export(text,text[])'::regprocedure)),
    'version', md5(pg_get_functiondef('public.mt_sheet_version(text)'::regprocedure)),
    'auth', md5(pg_get_functiondef('public.mt_sheet_auth(text)'::regprocedure))));
SELECT pg_temp.chk('1 no table row count changed by 097', NOT EXISTS (
  SELECT 1 FROM t_counts c WHERE c.n <> (xpath('/row/c/text()', query_to_xml(format('select count(*) as c from public.%I', c.relname), false, true, '')))[1]::text::bigint));

-- ── 2. auth + grants ─────────────────────────────────────────────────────────
UPDATE public.sheet_sync_clients SET last_seen_at = '2026-01-01 00:00+00' WHERE label = 'v5 test';
SELECT pg_temp.chk('2 anon with approved key can read the manifest',
  pg_temp.as_anon(format('SELECT public.mt_sheet_export_recovery(%L, %L)', :KEY, 'manifest')) = '00000');
SELECT pg_temp.chk('2 revoked key refused (42501)',
  pg_temp.as_anon(format('SELECT public.mt_sheet_export_recovery(%L, %L)', :KEY2, 'machine_log')) LIKE '42501%');
SELECT pg_temp.chk('2 unknown key refused (42501)',
  pg_temp.as_anon(format('SELECT public.mt_sheet_export_recovery(%L, %L)', 'nope-nope-nope-nope-nope-nope-nope-nope-nope', 'machine_log')) LIKE '42501%');
SELECT pg_temp.chk('2 null key refused (42501)',
  pg_temp.as_anon($q$SELECT public.mt_sheet_export_recovery(NULL, 'machine_log')$q$) LIKE '42501%');
SELECT pg_temp.chk('2 anon cannot call the internal catalog',
  pg_temp.as_anon('SELECT * FROM public.mt_recovery_catalog()') LIKE '42501%');
SELECT pg_temp.chk('2 PUBLIC has no EXECUTE on the export (only anon/authenticated)',
  NOT has_function_privilege('public', 'public.mt_sheet_export_recovery(text,text,text,integer,timestamptz)', 'EXECUTE')
  AND has_function_privilege('anon', 'public.mt_sheet_export_recovery(text,text,text,integer,timestamptz)', 'EXECUTE')
  AND has_function_privilege('authenticated', 'public.mt_sheet_export_recovery(text,text,text,integer,timestamptz)', 'EXECUTE'));
SELECT pg_temp.chk('2 export is SECURITY DEFINER with empty search_path',
  (SELECT prosecdef AND proconfig @> ARRAY['search_path=""'] FROM pg_proc WHERE oid = 'public.mt_sheet_export_recovery(text,text,text,integer,timestamptz)'::regprocedure));
SELECT pg_temp.chk('2 unknown table refused (22023)',
  pg_temp.as_anon(format('SELECT public.mt_sheet_export_recovery(%L, %L)', :KEY, 'backup_secrets')) LIKE '22023%');
SELECT pg_temp.chk('2 sheet_sync_clients not exportable (22023)',
  pg_temp.as_anon(format('SELECT public.mt_sheet_export_recovery(%L, %L)', :KEY, 'sheet_sync_clients')) LIKE '22023%');
SELECT pg_temp.chk('2 injection in p_table refused (22023)',
  pg_temp.as_anon(format('SELECT public.mt_sheet_export_recovery(%L, %L)', :KEY, 'machine_log; drop table public.machine_log')) LIKE '22023%');
SELECT pg_temp.chk('2 injection in p_after is only a bad number (22P02), nothing runs',
  pg_temp.as_anon(format('SELECT public.mt_sheet_export_recovery(%L, %L, %L)', :KEY, 'machine_log', '1; drop table public.machine_log')) LIKE '22P02%'
  AND to_regclass('public.machine_log') IS NOT NULL);
SELECT pg_temp.chk('2 recovery calls write nothing (last_seen_at untouched)',
  (SELECT last_seen_at = '2026-01-01 00:00+00' FROM public.sheet_sync_clients WHERE label = 'v5 test'));

-- ── 3. manifest ──────────────────────────────────────────────────────────────
INSERT INTO t_out SELECT 'manifest', public.mt_sheet_export_recovery(:KEY, 'manifest');
SELECT pg_temp.chk('3 manifest lists all 24 datasets', (SELECT jsonb_array_length(v->'tables') FROM t_out WHERE name='manifest') = 24);
SELECT pg_temp.chk('3 manifest machine_log rows = 2', (SELECT (e->>'rows')::int FROM t_out, jsonb_array_elements(v->'tables') e WHERE name='manifest' AND e->>'name'='machine_log') = 2);
SELECT pg_temp.chk('3 manifest audit_log = 25 Machine + 1 Settings + 1 User Mgmt row (Auth out)', (SELECT (e->>'rows')::int FROM t_out, jsonb_array_elements(v->'tables') e WHERE name='manifest' AND e->>'name'='audit_log') = 27);
SELECT pg_temp.chk('3 missing ad-hoc table reported present=false', (SELECT e->>'present' FROM t_out, jsonb_array_elements(v->'tables') e WHERE name='manifest' AND e->>'name'='deleted_rows_20261102') = 'false');
SELECT pg_temp.chk('3 manifest has format + schema_version', (SELECT v->>'format' = 'shantaz-mt-recovery/1' AND v->>'schema_version' = '097' FROM t_out WHERE name='manifest'));
UPDATE public.handover_events SET overrun_narration = 'late: motor' WHERE id = 501;
SELECT pg_temp.chk('3 fingerprint moves when a non-timestamp column changes (handover narration)',
  (SELECT e->>'fingerprint' FROM t_out, jsonb_array_elements(v->'tables') e WHERE name='manifest' AND e->>'name'='handover_events')
  <> (SELECT e->>'fingerprint' FROM jsonb_array_elements(public.mt_sheet_export_recovery(:KEY, 'manifest')->'tables') e WHERE e->>'name'='handover_events'));
SELECT pg_temp.chk('3 fingerprint stable when nothing changed (machine_log)',
  (SELECT e->>'fingerprint' FROM t_out, jsonb_array_elements(v->'tables') e WHERE name='manifest' AND e->>'name'='machine_log')
  = (SELECT e->>'fingerprint' FROM jsonb_array_elements(public.mt_sheet_export_recovery(:KEY, 'manifest')->'tables') e WHERE e->>'name'='machine_log'));

-- ── 4. raw fidelity ──────────────────────────────────────────────────────────
SELECT pg_temp.chk('4 machine row = original row (ids, timestamps, history, trial certificate incl. signature)',
  (SELECT (r - '_changed_at') FROM jsonb_array_elements(public.mt_sheet_export_recovery(:KEY, 'machine_log')->'rows') r WHERE (r->>'id')::int = 100)
  = (SELECT to_jsonb(m) FROM public.machine_log m WHERE id = 100));
SELECT pg_temp.chk('4 handover row keeps signature SVG and original id',
  (SELECT r->>'main_employee_signature_svg' = '<svg>HANDOVER-SIG</svg>' AND (r->>'id')::int = 501
     FROM jsonb_array_elements(public.mt_sheet_export_recovery(:KEY, 'handover_events')->'rows') r));
SELECT pg_temp.chk('4 outward items kept whole (criticalInput + inv snapshot)',
  (SELECT r->'items'->0->>'criticalInput' = 'GB-778' AND r->'items'->0 ? 'inv'
     FROM jsonb_array_elements(public.mt_sheet_export_recovery(:KEY, 'outward_log')->'rows') r));
SELECT pg_temp.chk('4 Settings history kept, secrets scrubbed (user departments row)',
  (SELECT r->'details'->'departments' = '["Assembly"]' AND r->'details'->'nested' = '{}'
     FROM jsonb_array_elements(public.mt_sheet_export_recovery(:KEY, 'audit_log', NULL, 1000)->'rows') r WHERE r->>'type' = 'user_departments_updated'));
SELECT pg_temp.chk('4 audit details NOT truncated (3000-char value kept)',
  (SELECT bool_and(length(r->'details'->>'big') = 3000) FILTER (WHERE r->>'module' = 'Machine') FROM jsonb_array_elements(public.mt_sheet_export_recovery(:KEY, 'audit_log', NULL, 1000)->'rows') r));
SELECT pg_temp.chk('4 storage path + Drive copy + bucket object exported',
  (SELECT r->>'storage_path' FROM jsonb_array_elements(public.mt_sheet_export_recovery(:KEY, 'machine_attachments')->'rows') r) = '101/abc.jpg'
  AND (SELECT jsonb_agg(r->>'src') FROM jsonb_array_elements(public.mt_sheet_export_recovery(:KEY, 'attachment_files')->'rows') r) = '["machine-attachments/101/abc.jpg"]'
  AND (SELECT r->>'name' FROM jsonb_array_elements(public.mt_sheet_export_recovery(:KEY, 'attachment_objects')->'rows') r) = '101/abc.jpg');
SELECT pg_temp.chk('4 stock_movements: BOM issue in, PO receipt out of scope',
  (SELECT jsonb_agg(r->>'reference_type') FROM jsonb_array_elements(public.mt_sheet_export_recovery(:KEY, 'stock_movements')->'rows') r) = '["BOM"]');
SELECT pg_temp.chk('4 every dataset readable (24 calls, no error)', (
  SELECT bool_and(pg_temp.as_anon(format('SELECT public.mt_sheet_export_recovery(%L, %L)', :KEY, e->>'name')) = '00000')
    FROM t_out, jsonb_array_elements(v->'tables') e WHERE name='manifest'));
SELECT pg_temp.chk('4 absent ad-hoc table returns present=false, no rows',
  (SELECT v->>'present' = 'false' AND jsonb_array_length(v->'rows') = 0 FROM (SELECT public.mt_sheet_export_recovery(:KEY, 'deleted_rows_20261102') v) x));
SELECT pg_temp.chk('4 cleanup history: Machine rows in, Settings audit row in but scrubbed',
  (SELECT jsonb_agg(r->>'src' || ':' || (r->>'row_id') ORDER BY r->>'row_id') FROM jsonb_array_elements(public.mt_sheet_export_recovery(:KEY, 'deleted_rows_20261031')->'rows') r)
  = '["audit_log:5", "audit_log:6", "machine_log:77"]');
SELECT pg_temp.chk('4 settings keep durations, Tuesday off, holidays, working days, heads, employees',
  (SELECT r->'value'->'department_workflow'->'weekly_off_days' = '[2]'
      AND r->'value'->'department_workflow'->'holidays'->0->>'name' = 'Christmas'
      AND r->'value'->'department_workflow'->'dept_durations' ? 'Assembly'
      AND r->'value'->'departmentHeads'->'workCalendar'->'working_days' = '["2026-12-09"]'
      AND r->'value'->'employeeMembers'->0->>'name' = 'Mohan'
      AND r->'value'->>'companyName' = 'Shantaz'
     FROM jsonb_array_elements(public.mt_sheet_export_recovery(:KEY, 'settings')->'rows') r WHERE r->>'key' = 'org'));

-- ── 5. no secrets anywhere ───────────────────────────────────────────────────
CREATE TEMP TABLE t_all AS
  SELECT string_agg(public.mt_sheet_export_recovery(:KEY, e->>'name', NULL, 1000)::text, ' ') AS txt
    FROM jsonb_array_elements(public.mt_sheet_export_recovery(:KEY, 'manifest')->'tables') e;
INSERT INTO t_all SELECT public.mt_sheet_export_recovery(:KEY, 'manifest')::text || public.mt_sheet_export_recovery(:KEY, 'schema')::text;
SELECT pg_temp.chk('5 no WhatsApp / Gemini / Anthropic key', NOT EXISTS (SELECT 1 FROM t_all WHERE txt ~ 'SECRET-(WA-KEY|GEMINI|ANTHROPIC)'));
SELECT pg_temp.chk('5 no nested token inside a whitelisted setting', NOT EXISTS (SELECT 1 FROM t_all WHERE txt LIKE '%SECRET-NESTED-TOKEN%'));
SELECT pg_temp.chk('5 no key-named settings row value', NOT EXISTS (SELECT 1 FROM t_all WHERE txt LIKE '%SECRET-ROW-KEY%'));
SELECT pg_temp.chk('5 no WhatsApp directory phones', NOT EXISTS (SELECT 1 FROM t_all WHERE txt LIKE '%SECRET-PHONE%'));
SELECT pg_temp.chk('5 no backup secret', NOT EXISTS (SELECT 1 FROM t_all WHERE txt LIKE '%TOP-SECRET-BACKUP-TOKEN%'));
SELECT pg_temp.chk('5 no sheet key hashes', NOT EXISTS (SELECT 1 FROM t_all a, public.sheet_sync_clients c WHERE a.txt LIKE '%' || c.key_hash || '%'));
SELECT pg_temp.chk('5 no Settings audit secrets (live, nested or cleanup copy)', NOT EXISTS (SELECT 1 FROM t_all WHERE txt ~ 'SECRET-(AUDIT|CLEANUP)'));
SELECT pg_temp.chk('5 Auth-module audit rows not exported', NOT EXISTS (SELECT 1 FROM t_all WHERE txt LIKE '%AUTH-ROW-OUT-OF-SCOPE%'));
SELECT pg_temp.chk('5 no user mobile numbers (users table, User Mgmt audit old/new, cleanup copy)', NOT EXISTS (SELECT 1 FROM t_all WHERE txt ~ '99999(11111|22222)'));
SELECT pg_temp.chk('5 User Mgmt audit row kept, non-secret fields intact', EXISTS (SELECT 1 FROM t_all WHERE txt LIKE '%User Updated: ravi%' AND txt LIKE '%"role": "Production"%'));
SELECT pg_temp.chk('5 no audit IP address', NOT EXISTS (SELECT 1 FROM t_all WHERE txt LIKE '%10.9.8.7%'));
SELECT pg_temp.chk('5 schema part omits backup / secret function source',
  NOT EXISTS (SELECT 1 FROM jsonb_array_elements(public.mt_sheet_export_recovery(:KEY, 'schema')->'functions') f WHERE f->>'name' ~* 'backup|secret|sheet_auth'));

-- ── 6. paging ────────────────────────────────────────────────────────────────
CREATE TEMP TABLE t_pages (n int, v jsonb);
DO $$
DECLARE v jsonb; cur text := NULL; i int := 0;
BEGIN
  LOOP
    i := i + 1;
    v := public.mt_sheet_export_recovery('k-approved-0123456789012345678901234567890123456789', 'audit_log', cur, 10);
    INSERT INTO t_pages VALUES (i, v);
    EXIT WHEN NOT (v->>'has_more')::boolean OR i > 10;
    cur := v->>'next_after';
  END LOOP;
END $$;
SELECT pg_temp.chk('6 27 rows / limit 10 = 3 pages (10, 10, 7)', (SELECT array_agg((v->>'count')::int ORDER BY n) FROM t_pages) = ARRAY[10,10,7]);
SELECT pg_temp.chk('6 has_more true, true, false', (SELECT array_agg((v->>'has_more')::boolean ORDER BY n) FROM t_pages) = ARRAY[true,true,false]);
SELECT pg_temp.chk('6 pages cover every row once, in id order', (
  SELECT array_agg((r->>'id')::bigint ORDER BY p.n, o) FROM t_pages p, jsonb_array_elements(p.v->'rows') WITH ORDINALITY x(r, o))
  = (SELECT array_agg(id ORDER BY id) FROM public.audit_log WHERE module IN ('Machine','Pending','BOM','Outward','Settings','User Mgmt','Users','Role Mgmt')));
SELECT pg_temp.chk('6 next_after = last id of the page', (SELECT v->>'next_after' = (v->'rows'->9->>'id') FROM t_pages WHERE n = 1));
SELECT pg_temp.chk('6 limit clamps to 1..1000',
  (public.mt_sheet_export_recovery(:KEY, 'audit_log', NULL, 5000)->>'limit')::int = 1000
  AND (public.mt_sheet_export_recovery(:KEY, 'audit_log', NULL, 0)->>'limit')::int = 1
  AND (public.mt_sheet_export_recovery(:KEY, 'audit_log', NULL, 0)->>'count')::int = 1);
SELECT pg_temp.chk('6 text keys page in byte order (M-10, M-2, m-3)',
  (SELECT jsonb_agg(r->>'key') FROM jsonb_array_elements(public.mt_sheet_export_recovery(:KEY, 'bom_definitions', NULL, 2)->'rows') r) = '["M-10", "M-2"]'
  AND (SELECT jsonb_agg(r->>'key') FROM jsonb_array_elements(public.mt_sheet_export_recovery(:KEY, 'bom_definitions', 'M-2', 2)->'rows') r) = '["m-3"]');
SELECT pg_temp.chk('6 uuid keys page (users, 1 per page)',
  (SELECT count(DISTINCT x) FROM (
     SELECT public.mt_sheet_export_recovery(:KEY, 'users', NULL, 1)->'rows'->0->>'id' x
     UNION ALL
     SELECT public.mt_sheet_export_recovery(:KEY, 'users', public.mt_sheet_export_recovery(:KEY, 'users', NULL, 1)->>'next_after', 1)->'rows'->0->>'id') y) = 2);

-- ── 7. changed since ─────────────────────────────────────────────────────────
ALTER TABLE public.machine_log DISABLE TRIGGER machine_log_updated_at;
UPDATE public.machine_log SET updated_at = '2026-01-01 00:00+00' WHERE id IN (100, 101);
ALTER TABLE public.machine_log ENABLE TRIGGER machine_log_updated_at;
UPDATE public.machine_log SET hold_reason = 'waiting motor' WHERE id = 101;  -- set_updated_at trigger → now()
SELECT pg_temp.chk('7 since returns only the machine changed after the cursor',
  (SELECT jsonb_agg((r->>'id')::int) FROM jsonb_array_elements(public.mt_sheet_export_recovery(:KEY, 'machine_log', NULL, 500, now() - interval '1 minute')->'rows') r) = '[101]');
SELECT pg_temp.chk('7 max_changed_at reported for the next cursor',
  (public.mt_sheet_export_recovery(:KEY, 'machine_log', NULL, 500, now() - interval '1 minute')->>'max_changed_at')::timestamptz >= now() - interval '1 minute');
SELECT pg_temp.chk('7 since in the future returns nothing',
  (public.mt_sheet_export_recovery(:KEY, 'machine_log', NULL, 500, now() + interval '1 day')->>'count')::int = 0);
SELECT pg_temp.chk('7 append-only audit since filter',
  (public.mt_sheet_export_recovery(:KEY, 'audit_log', NULL, 500, now() + interval '1 day')->>'count')::int = 0
  AND (public.mt_sheet_export_recovery(:KEY, 'audit_log', NULL, 500, now() - interval '1 day')->>'count')::int = 27);

-- ── 8. schema part ───────────────────────────────────────────────────────────
INSERT INTO t_out SELECT 'schema', public.mt_sheet_export_recovery(:KEY, 'schema');
SELECT pg_temp.chk('8 schema has machine_log columns, FKs, triggers and RLS policies', (
  SELECT jsonb_array_length(t->'columns') >= 20 AND jsonb_array_length(t->'policies') >= 1 AND jsonb_array_length(t->'triggers') >= 1
         AND (t->>'rls')::boolean
    FROM t_out, jsonb_array_elements(v->'tables') t WHERE name='schema' AND t->>'table' = 'machine_log'));
SELECT pg_temp.chk('8 schema has handover FK to machine_log', EXISTS (
  SELECT 1 FROM t_out, jsonb_array_elements(v->'tables') t, jsonb_array_elements(t->'constraints') c
   WHERE name='schema' AND t->>'table' = 'handover_events' AND c->>'def' ~ 'REFERENCES (public\.)?machine_log\(id\)'));
SELECT pg_temp.chk('8 schema has Machine Tracker function source (machine_append_history, rack_remove_machine)', (
  SELECT count(*) = 2 FROM t_out, jsonb_array_elements(v->'functions') f WHERE name='schema' AND f->>'name' IN ('machine_append_history','rack_remove_machine')));
SELECT pg_temp.chk('8 schema does not describe secret tables', NOT EXISTS (
  SELECT 1 FROM t_out, jsonb_array_elements(v->'tables') t WHERE name='schema' AND t->>'table' IN ('backup_secrets','sheet_sync_clients','backup_runs','db_backup_runs')));

-- ── 9. rollback ──────────────────────────────────────────────────────────────
\ir ../../supabase/migrations/097_mt_sheet_export_v5_rollback.sql
SELECT pg_temp.chk('9 rollback drops all three functions', to_regprocedure('public.mt_sheet_export_recovery(text,text,text,integer,timestamptz)') IS NULL AND to_regprocedure('public.mt_recovery_scrub(jsonb)') IS NULL
  AND to_regprocedure('public.mt_recovery_catalog()') IS NULL);
SELECT pg_temp.chk('9 existing sheet export still works after rollback',
  public.mt_sheet_export(:KEY, ARRAY['machines']) ? 'machines');

SELECT CASE WHEN count(*) FILTER (WHERE NOT ok) = 0 THEN 'PASSED ' ELSE 'FAILED ' END || count(*) FILTER (WHERE ok) || '/' || count(*) FROM t_results;
SELECT 'FAIL ' || name FROM t_results WHERE NOT ok;
