-- 097_mt_sheet_export_v5.sql
-- Machine Tracker Google Sheet v5: a COMPLETE, raw, paged recovery copy.
--
-- Why: the 085/085d sheet export (mt_sheet_export) is shaped for the owner's
-- views. It drops signatures, storage paths, BOM definitions' item lists,
-- checklist templates, ratings, receipts' fits, settings, roles, stock moves,
-- deleted-record snapshots, and truncates big audit details. That is fine for
-- reading but not enough to rebuild Machine Tracker if Supabase is lost.
-- mt_sheet_export_recovery() returns the original rows (original ids and
-- timestamps) of every table Machine Tracker, Pending Jobs and Trial
-- Certificate need, one table per call, paged by key, with an optional
-- "changed since" filter so the one-minute sync stays cheap.
--
-- ADDITIVE ONLY. Three new functions, nothing else:
--   * public.mt_recovery_scrub(jsonb) internal: drops credential-like keys (no grants)
--   * public.mt_recovery_catalog()  internal list of exported tables (no grants)
--   * public.mt_sheet_export_recovery(p_key, p_table, p_after, p_limit, p_since)
-- mt_sheet_export, mt_sheet_version, mt_sheet_auth, every table, policy,
-- trigger, grant and every locked business rule are left exactly as they are.
-- No data is written (not even sheet_sync_clients.last_seen_at).
--
-- Security
--   * Same pairing-key auth as 085 (public.mt_sheet_auth): an unapproved or
--     revoked key gets 'not approved' (42501). anon/authenticated may EXECUTE
--     only mt_sheet_export_recovery; the catalog helper is revoked.
--   * p_table is matched against the fixed catalog; it is never spliced into
--     SQL. Cursor values are passed as bind parameters.
--   * Never returned: backup_secrets, sheet_sync_clients (key hashes),
--     auth.users / password hashes, backup_runs / db_backup_runs, users.mobile,
--     audit_log.ip_address, audit rows of other modules (Auth, Inventory,
--     Purchase, Vendor, Inward). Settings / user / role audit rows ARE
--     returned (checklist template and user-department history) but their
--     old/new/details go through mt_recovery_scrub, and every settings
--     key except a short whitelist (org settings hold WhatsApp / Gemini /
--     Anthropic keys). A second deny-pattern drops any key that looks like a
--     key, token, secret, password, mobile or phone even inside the whitelist.
--   * Signatures ARE returned (handover SVGs, employee_signatures, trial
--     certificate): they are business records the owner asked to preserve,
--     not credentials. They are flagged sensitivity = 'signature' so the sheet
--     keeps them only on the protected recovery tab / PC files.
--
-- Rollback: 097_mt_sheet_export_v5_rollback.sql (drops the three functions).

-- ---------------------------------------------------------------- scrub
-- Removes, at any depth, every object key that looks like a credential or a
-- personal phone number (mobile / phone: User Mgmt audit rows carry the old and
-- new mobile). Used on settings values and non-Machine audit rows only
-- (business tables keep their raw keys such as bom_key / main_employee_ref).
create or replace function public.mt_recovery_scrub(p jsonb)
returns jsonb
language sql
immutable
set search_path = ''
as $scrub$
  select case jsonb_typeof(p)
    when 'object' then (
      select coalesce(jsonb_object_agg(e.k, public.mt_recovery_scrub(e.v)), '{}'::jsonb)
        from jsonb_each(p) e(k, v)
       where e.k !~* '(key|token|secret|passw|pwd|credential|bearer|mobile|phone|^wa)')
    when 'array' then (
      select coalesce(jsonb_agg(public.mt_recovery_scrub(a.v) order by a.o), '[]'::jsonb)
        from jsonb_array_elements(p) with ordinality a(v, o))
    else p end
$scrub$;

revoke all on function public.mt_recovery_scrub(jsonb) from public, anon, authenticated;

-- ---------------------------------------------------------------- catalog
-- One row per exported dataset. Expressions use the alias t.
--   key_expr     unique, stable sort key (paging cursor)
--   key_type     bigint | uuid | text (cursor cast)
--   change_expr  best "last changed" instant for incremental pulls
--   change_exact true when every UPDATE moves change_expr (updated_at trigger
--                or append-only table). false = the client must also compare
--                the manifest fingerprint and re-pull the table when it moves.
--   row_expr     the exported row (jsonb)
--   where_sql    scope filter (null = all rows)
create or replace function public.mt_recovery_catalog()
returns table (
  name text, rel text, key_expr text, key_type text, change_expr text,
  change_exact boolean, row_expr text, where_sql text, sensitivity text,
  kind text, meaning text)
language sql
immutable
set search_path = ''
as $cat$
  values
  -- ── Machine Tracker core
  ('machine_log', 'public.machine_log', 't.id', 'bigint', 'coalesce(t.updated_at, t.created_at)', true,
   'to_jsonb(t)', null, 'business', 'mutable',
   'One row per machine: BOM, serial, stage, department, rack slot, hold, full history, trial certificate'),
  ('handover_events', 'public.handover_events', 't.id', 'bigint',
   'greatest(t.created_at, t.sent_at, t.accepted_at, t.cancelled_at, t.released_at)', false,
   'to_jsonb(t)', null, 'signature', 'mutable',
   'Finish & Transfer / Accept / pull-back / release hand-overs with teams, times and signatures'),
  ('pending_handover_items', 'public.pending_handover_items', 't.id', 'bigint',
   'greatest(t.raised_at, t.resolved_at, t.received_at)', false,
   'to_jsonb(t)', null, 'business', 'mutable',
   'Pending jobs: faults and parts owed, assignment, resolution, receiving'),
  ('pending_item_receipts', 'public.pending_item_receipts', 't.id', 'bigint', 't.received_at', true,
   'to_jsonb(t)', null, 'business', 'append',
   'Each (partial) receipt of an owed part, with verification'),
  ('pending_item_fits', 'public.pending_item_fits', 't.id', 'bigint', 't.fitted_at', true,
   'to_jsonb(t)', null, 'business', 'append',
   'Each received part fitted onto the machine (stock issue link)'),
  ('pending_receipt_requests', 'public.pending_receipt_requests', 't.client_ref', 'text', 't.created_at', true,
   'to_jsonb(t)', null, 'technical', 'append',
   'Idempotency records for receive_pending_part_once (duplicate prevention)'),
  ('pending_log', 'public.pending_log', 't.id', 'bigint', 't.created_at', false,
   'to_jsonb(t)', null, 'business', 'mutable',
   'BOM-issue shortages (legacy pending stock list)'),
  ('checklist_responses', 'public.checklist_responses', 't.id', 'bigint', 't.submitted_at', true,
   'to_jsonb(t)', null, 'business', 'append',
   'Submitted department checklists (answers as given)'),
  ('checklist_templates', 'public.checklist_templates', 't.id', 'bigint', 'coalesce(t.updated_at, t.created_at)', true,
   'to_jsonb(t)', null, 'config', 'mutable',
   'Checklist questions per department / BOM / stage, versioned'),
  ('department_ratings', 'public.department_ratings', 't.id', 'bigint',
   'greatest(t.created_at, t.overridden_at)', true,
   'to_jsonb(t)', null, 'business', 'mutable',
   'Department rating per hand-over, with override'),
  ('machine_attachments', 'public.machine_attachments', 't.id', 'bigint', 't.uploaded_at', false,
   'to_jsonb(t)', null, 'business', 'mutable',
   'Photos / documents per machine: storage path, file name, caption'),
  ('attachment_files', 'public.backup_files', 't.src', 'text', 't.uploaded_at', false,
   'to_jsonb(t)', $w$t.src like 'machine-attachments/%'$w$, 'technical', 'mutable',
   'Where each attachment file is copied on Google Drive (storage path -> Drive file id)'),
  ('attachment_objects', 'storage.objects', 't.id', 'uuid', 't.created_at', false,
   $r$jsonb_build_object('id', t.id, 'bucket_id', t.bucket_id, 'name', t.name, 'metadata', t.metadata, 'created_at', t.created_at)$r$,
   $w$t.bucket_id = 'machine-attachments'$w$, 'technical', 'mutable',
   'Files that exist in the machine-attachments storage bucket'),
  -- ── BOM / stock dependencies
  ('outward_log', 'public.outward_log', 't.id', 'bigint', 't.created_at', true,
   'to_jsonb(t)', null, 'business', 'append',
   'BOM issues (rack / direct production) with every issued item and critical serials'),
  ('bom_definitions', 'public.bom_definitions', 't.key', 'text', 'coalesce(t.updated_at, t.created_at)', true,
   'to_jsonb(t)', null, 'config', 'mutable',
   'BOM master: items, rack capacity, department durations, retired / replaced'),
  ('items', 'public.items', 't.id', 'uuid', 'coalesce(t.updated_at, t.created_at)', true,
   'to_jsonb(t)', null, 'config', 'mutable',
   'Item master (codes used in BOMs, issues, pending parts; critical flags, check points)'),
  ('stock_movements', 'public.stock_movements', 't.id', 'bigint', 't.created_at', true,
   'to_jsonb(t)',
   $w$(t.movement_type in ('production_issue', 'return_in') or t.reference_type in ('BOM', 'Usage', 'Fulfill', 'rack_remove', 'Rack remove', 'Pending part issued'))$w$,
   'business', 'append',
   'Stock issued for BOMs / pending parts and returned by rack removal'),
  -- ── people, roles, settings
  ('users', 'public.users', 't.id', 'uuid', 'coalesce(t.updated_at, t.created_at)', true,
   $r$to_jsonb(t) - 'mobile'$r$, null, 'personal', 'mutable',
   'ERP users: username, name, role, departments, status (no mobile, no password)'),
  ('roles', 'public.roles', 't.key', 'text', 'coalesce(t.updated_at, t.created_at)', true,
   'to_jsonb(t)', null, 'config', 'mutable',
   'Roles with page and action permissions'),
  ('employee_signatures', 'public.employee_signatures', 't.id', 'bigint', 'coalesce(t.updated_at, t.created_at)', true,
   'to_jsonb(t)', null, 'signature', 'mutable',
   'Saved signature of each user (referenced by hand-overs)'),
  ('settings', 'public.settings', 't.key', 'text', 't.updated_at', true,
   $r$jsonb_build_object('key', t.key, 'updated_at', t.updated_at, 'updated_by', t.updated_by,
      'value', case
        when jsonb_typeof(t.value) <> 'object' then
          case when t.key ~* '(key|token|secret|passw|pwd|credential|bearer|mobile|phone)' then null else t.value end
        else (select coalesce(jsonb_object_agg(e.k, public.mt_recovery_scrub(e.v)), '{}'::jsonb)
                from jsonb_each(t.value) e(k, v)
               where e.k !~* '(key|token|secret|passw|pwd|credential|bearer|mobile|phone|^wa)'
                 and (t.key <> 'org' or e.k in ('companyName', 'address', 'gst', 'currency', 'report',
                                                'department_workflow', 'departmentHeads', 'employeeMembers')))
      end)$r$,
   null, 'config', 'mutable',
   'Settings needed by Machine Tracker: department durations, accept timeout, weekly off (Tuesday), holidays, working-day overrides, department heads, employee names. Secrets removed.'),
  -- ── history
  ('audit_log', 'public.audit_log', 't.id', 'bigint', 't.ts', true,
   $r$case when t.module in ('Machine', 'Pending', 'BOM', 'Outward') then to_jsonb(t) - 'ip_address'
      else (to_jsonb(t) - 'ip_address' - 'old_value' - 'new_value' - 'details')
           || jsonb_build_object('old_value', public.mt_recovery_scrub(t.old_value),
                                 'new_value', public.mt_recovery_scrub(t.new_value),
                                 'details',   public.mt_recovery_scrub(t.details)) end$r$,
   $w$t.module in ('Machine', 'Pending', 'BOM', 'Outward', 'Settings', 'User Mgmt', 'Users', 'Role Mgmt')$w$, 'business', 'append',
   'Every Machine Tracker / Pending / BOM / Outward audit event with full old/new values and details (incl. deleted-machine snapshots), plus Settings / user / role history (checklist templates, user departments, roles) with credential-like keys removed'),
  ('deleted_rows_20261031', 'public.cleanup_backup_20261031', $k$(t.src || ':' || t.row_id::text)$k$, 'text', 't.backed_up_at', true,
   $r$case when t.src = 'audit_log' and coalesce(t.data->>'module', '') not in ('Machine', 'Pending', 'BOM', 'Outward')
         then (to_jsonb(t) - 'data') || jsonb_build_object('data', public.mt_recovery_scrub(t.data) - 'ip_address')
         else to_jsonb(t) end$r$,
   $w$t.src in ('machine_log', 'handover_events', 'pending_handover_items', 'checklist_responses', 'department_ratings', 'outward_log', 'machine_attachments', 'pending_item_receipts', 'bom_definitions')
      or (t.src = 'audit_log' and t.data->>'module' in ('Machine', 'Pending', 'BOM', 'Outward', 'Settings', 'User Mgmt', 'Users', 'Role Mgmt'))$w$,
   'business', 'append',
   'Rows removed by the 31 Oct 2026 data cleanup (Machine Tracker tables only)'),
  ('deleted_rows_20261102', 'public.demo_cleanup_backup_20261102', 't.id', 'bigint', 't.backed_up_at', true,
   'to_jsonb(t)',
   $w$t.source_table in ('machine_log', 'handover_events', 'pending_handover_items', 'checklist_responses', 'department_ratings', 'outward_log', 'machine_attachments', 'pending_item_receipts', 'bom_definitions')$w$,
   'business', 'append',
   'Rows removed by the 2 Nov 2026 demo cleanup (Machine Tracker tables only)')
$cat$;

revoke all on function public.mt_recovery_catalog() from public, anon, authenticated;

-- ---------------------------------------------------------------- export
-- p_table:
--   'manifest'  every dataset: rows, max key, max change time, fingerprint
--               (count:sum(hashtext(row))) — the sync compares fingerprints
--               each minute and pulls only datasets that moved.
--   'schema'    columns, constraints, indexes, triggers, RLS policies and
--               function definitions of the exported public tables (so the
--               backend can be rebuilt even without the repo).
--   <dataset>   raw rows, ordered by key, key > p_after, and (if p_since is
--               given) change time >= p_since; at most p_limit (1..1000,
--               default 500) rows. Each row carries "_changed_at".
create or replace function public.mt_sheet_export_recovery(
  p_key   text,
  p_table text,
  p_after text default null,
  p_limit integer default 500,
  p_since timestamptz default null)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
set statement_timeout = '25s'
as $$
declare
  c        record;
  v_limit  integer := least(greatest(coalesce(p_limit, 500), 1), 1000);
  v_key    text;
  v_sql    text;
  v_rows   jsonb;
  v_keys   jsonb;
  v_n      integer;
  v_more   boolean;
  v_tables jsonb := '[]'::jsonb;
  v_one    jsonb;
  v_out    jsonb;
begin
  perform public.mt_sheet_auth(p_key);

  if p_table = 'manifest' then
    for c in select * from public.mt_recovery_catalog() loop
      if to_regclass(c.rel) is null then
        v_tables := v_tables || jsonb_build_array(jsonb_build_object(
          'name', c.name, 'present', false, 'rows', 0, 'fingerprint', '0:0'));
        continue;
      end if;
      execute format(
        'select jsonb_build_object(''rows'', count(*), ''max_key'', max((%1$s)::text collate "C"),'
        ' ''max_changed_at'', max(%2$s),'
        ' ''fingerprint'', count(*) || '':'' || coalesce(sum(hashtext((%3$s)::text)::bigint), 0))'
        ' from %4$s t where %5$s',
        c.key_expr, c.change_expr, c.row_expr, c.rel, coalesce(c.where_sql, 'true'))
        into v_one;
      v_tables := v_tables || jsonb_build_array(v_one || jsonb_build_object(
        'name', c.name, 'present', true, 'source', c.rel, 'key_type', c.key_type,
        'change_exact', c.change_exact, 'sensitivity', c.sensitivity, 'kind', c.kind, 'meaning', c.meaning));
    end loop;
    return jsonb_build_object('format', 'shantaz-mt-recovery/1', 'schema_version', '097',
                              'server_time', now(), 'tables', v_tables);
  end if;

  if p_table = 'schema' then
    with rels as (
      select distinct r.oid, r.relname
        from public.mt_recovery_catalog() k
        join pg_catalog.pg_class r on r.oid = to_regclass(k.rel)
        join pg_catalog.pg_namespace n on n.oid = r.relnamespace and n.nspname = 'public')
    select jsonb_build_object(
      'format', 'shantaz-mt-recovery/1', 'schema_version', '097', 'server_time', now(),
      'tables', (select coalesce(jsonb_agg(jsonb_build_object(
          'table', rels.relname,
          'rls', (select relrowsecurity from pg_catalog.pg_class where oid = rels.oid),
          'columns', (select jsonb_agg(jsonb_build_object(
                         'name', a.attname, 'type', pg_catalog.format_type(a.atttypid, a.atttypmod),
                         'not_null', a.attnotnull,
                         'default', pg_catalog.pg_get_expr(d.adbin, d.adrelid)) order by a.attnum)
                       from pg_catalog.pg_attribute a
                       left join pg_catalog.pg_attrdef d on d.adrelid = a.attrelid and d.adnum = a.attnum
                      where a.attrelid = rels.oid and a.attnum > 0 and not a.attisdropped),
          'constraints', (select coalesce(jsonb_agg(jsonb_build_object('name', x.conname,
                             'def', pg_catalog.pg_get_constraintdef(x.oid)) order by x.conname), '[]'::jsonb)
                           from pg_catalog.pg_constraint x where x.conrelid = rels.oid),
          'indexes', (select coalesce(jsonb_agg(pg_catalog.pg_get_indexdef(i.indexrelid) order by i.indexrelid), '[]'::jsonb)
                       from pg_catalog.pg_index i where i.indrelid = rels.oid),
          'triggers', (select coalesce(jsonb_agg(pg_catalog.pg_get_triggerdef(g.oid) order by g.tgname), '[]'::jsonb)
                        from pg_catalog.pg_trigger g where g.tgrelid = rels.oid and not g.tgisinternal),
          'policies', (select coalesce(jsonb_agg(jsonb_build_object('name', p.polname, 'cmd', p.polcmd,
                          'permissive', p.polpermissive,
                          'roles', (select jsonb_agg(case when ro = 0 then 'public' else pg_catalog.pg_get_userbyid(ro)::text end)
                                      from unnest(p.polroles) ro),
                          'using', pg_catalog.pg_get_expr(p.polqual, p.polrelid),
                          'check', pg_catalog.pg_get_expr(p.polwithcheck, p.polrelid)) order by p.polname), '[]'::jsonb)
                        from pg_catalog.pg_policy p where p.polrelid = rels.oid)
        ) order by rels.relname), '[]'::jsonb) from rels),
      -- Function source only for the Machine Tracker data path. Backup / secret
      -- functions are left out on purpose (their source lives in the repo).
      'functions', (select coalesce(jsonb_agg(jsonb_build_object(
          'name', f.proname, 'args', pg_catalog.pg_get_function_identity_arguments(f.oid),
          'security_definer', f.prosecdef, 'def', pg_catalog.pg_get_functiondef(f.oid)) order by f.proname, f.oid), '[]'::jsonb)
        from pg_catalog.pg_proc f
       where f.pronamespace = 'public'::regnamespace
         and f.prokind = 'f'
         and f.proname !~* '(backup|secret|cleanup|sheet_auth|sheet_pair)'
         and not exists (select 1 from pg_catalog.pg_depend dep
                          where dep.classid = 'pg_catalog.pg_proc'::regclass and dep.objid = f.oid and dep.deptype = 'e'))
    ) into v_out;
    return v_out;
  end if;

  select * into c from public.mt_recovery_catalog() k where k.name = p_table;
  if not found then
    raise exception 'unknown table %', coalesce(p_table, '<null>') using errcode = '22023';
  end if;

  if to_regclass(c.rel) is null then
    return jsonb_build_object('format', 'shantaz-mt-recovery/1', 'table', c.name, 'present', false,
      'rows', '[]'::jsonb, 'count', 0, 'has_more', false, 'next_after', null, 'server_time', now());
  end if;

  v_key := case c.key_type
             when 'text' then format('((%s)::text collate "C")', c.key_expr)
             else format('(%s)', c.key_expr) end;

  -- $1 = p_after, $2 = p_since, $3 = limit + 1
  v_sql := format(
    'select coalesce(jsonb_agg(x.r order by x.k), ''[]''::jsonb), count(*)::int,'
    '       coalesce(jsonb_agg((x.k)::text order by x.k), ''[]''::jsonb) from ('
    '  select %1$s as k, (%2$s) || jsonb_build_object(''_changed_at'', %3$s) as r'
    '    from %4$s t'
    '   where (%5$s)'
    '     and ($1 is null or %1$s > $1::%6$s %7$s)'
    '     and ($2 is null or %3$s >= $2)'
    '   order by %1$s limit $3) x',
    v_key, c.row_expr, c.change_expr, c.rel, coalesce(c.where_sql, 'true'), c.key_type,
    case when c.key_type = 'text' then 'collate "C"' else '' end);

  execute v_sql into v_rows, v_n, v_keys using p_after, p_since, v_limit + 1;

  v_more := v_n > v_limit;
  if v_more then
    v_rows := v_rows - v_limit;        -- drop the look-ahead row
    v_n := v_limit;
  end if;

  return jsonb_build_object(
    'format', 'shantaz-mt-recovery/1', 'schema_version', '097', 'table', c.name, 'present', true,
    'source', c.rel, 'key_type', c.key_type, 'change_exact', c.change_exact,
    'sensitivity', c.sensitivity, 'after', p_after, 'since', p_since, 'limit', v_limit,
    'count', v_n, 'has_more', v_more,
    'next_after', case when v_n > 0 then v_keys ->> (v_n - 1) end,
    'max_changed_at', (select max((e ->> '_changed_at')::timestamptz) from jsonb_array_elements(v_rows) e),
    'server_time', now(),
    'rows', v_rows);
end;
$$;

revoke all on function public.mt_sheet_export_recovery(text, text, text, integer, timestamptz) from public;
grant execute on function public.mt_sheet_export_recovery(text, text, text, integer, timestamptz) to anon, authenticated;

comment on function public.mt_sheet_export_recovery(text, text, text, integer, timestamptz) is
  '097: read-only raw recovery export for the Machine Tracker Google Sheet / PC backup. Same pairing-key auth as mt_sheet_export. No secrets.';
