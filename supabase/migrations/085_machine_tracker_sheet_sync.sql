-- 085_machine_tracker_sheet_sync.sql
-- Read-only mirror of Machine Tracker data into the owner's Google Sheet
-- (backup / business continuity). Data flows ERP -> Sheet only.
--
-- ADDITIVE ONLY: one new table, three new functions (one internal) and one
-- new index on audit_log(module, id desc). No
-- existing object is altered or dropped. No RLS policy on any existing table
-- is changed.
--
-- Security model
--   * The Sheet's Apps Script holds a random 64-char secret that never leaves
--     the script. Only its sha256 hex (the "pairing code") is stored here.
--   * There is NO self-registration endpoint. A human approves a Sheet once in
--     the SQL editor with the pairing code the Sheet shows:
--       insert into public.sheet_sync_clients(key_hash,label,status,approved_at)
--       values ('<pairing code>','<label>','approved',now());
--     and switches it off with:
--       update public.sheet_sync_clients set status = 'revoked' where id = <n>;
--   * anon/authenticated can execute ONLY mt_sheet_version / mt_sheet_export;
--     both raise 'not approved' for any key whose hash is not approved.
--   * sheet_sync_clients: RLS on, no policies, no grants to anon/authenticated.
--   * Export never returns: signature SVGs, user mobile numbers, audit
--     ip_address, attachment files/storage paths, outward `inv` snapshots.
--
-- pgcrypto lives in schema `extensions` on Supabase (verified on Trial
-- 2026-12-10: select extnamespace::regnamespace from pg_extension where
-- extname = 'pgcrypto' -> extensions).

-- ---------------------------------------------------------------- table
create table if not exists public.sheet_sync_clients (
  id            bigserial primary key,
  key_hash      text unique not null check (key_hash ~ '^[0-9a-f]{64}$'),
  label         text,
  status        text not null default 'pending'
                check (status in ('pending', 'approved', 'revoked')),
  created_at    timestamptz default now(),
  approved_at   timestamptz,
  last_seen_at  timestamptz
);

alter table public.sheet_sync_clients enable row level security;
revoke all on table public.sheet_sync_clients from anon, authenticated, public;
revoke all on sequence public.sheet_sync_clients_id_seq from anon, authenticated, public;

comment on table public.sheet_sync_clients is
  'Google Sheet mirror clients (085). Approve by hand: insert (key_hash,label,status,approved_at) values (<pairing code>,<label>,''approved'',now()).';

-- ---------------------------------------------------------------- helper: auth
-- Internal check used by version/export. Not granted to anon/authenticated.
create or replace function public.mt_sheet_auth(p_key text)
returns bigint
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_id bigint;
begin
  if p_key is null or length(p_key) < 40 then
    raise exception 'not approved' using errcode = '42501';
  end if;
  select c.id into v_id
    from public.sheet_sync_clients c
   where c.key_hash = encode(extensions.digest(p_key, 'sha256'), 'hex')
     and c.status = 'approved';
  if v_id is null then
    raise exception 'not approved' using errcode = '42501';
  end if;
  return v_id;
end;
$$;

revoke all on function public.mt_sheet_auth(text) from public, anon, authenticated;

-- ---------------------------------------------------------------- version
-- Cheap per-part fingerprints. Mutable tables use count + sum(hashtext(row))
-- so ANY change (status flip, accept, hold) is detected; append-only
-- audit_log uses count + max(id).
create or replace function public.mt_sheet_version(p_key text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_id bigint;
  v    jsonb;
begin
  v_id := public.mt_sheet_auth(p_key);
  update public.sheet_sync_clients set last_seen_at = now() where id = v_id;

  select jsonb_build_object(
    'machines',     (select count(*) || ':' || coalesce(sum(hashtext(t::text)::bigint), 0) from public.machine_log t),
    'handovers',    (select count(*) || ':' || coalesce(sum(hashtext(
                       concat_ws('|', t.id, t.status, t.accepted_at, t.cancelled_at, t.released_at,
                                 t.overrun_minutes, t.overrun_narration, t.accepted_by_name,
                                 t.main_employee_name, t.actual_duration_minutes))::bigint), 0)
                     from public.handover_events t),
    'pending_items',(select count(*) || ':' || coalesce(sum(hashtext(t::text)::bigint), 0) from public.pending_handover_items t),
    'receipts',     (select count(*) || ':' || coalesce(sum(hashtext(t::text)::bigint), 0) from public.pending_item_receipts t),
    'bom_issues',   (select count(*) || ':' || coalesce(max(t.id), 0) || ':' ||
                            coalesce(sum(hashtext(concat_ws('|', t.id, t.serial_no, t.units, t.event_date, md5(t.items::text)))::bigint), 0)
                     from public.outward_log t),
    'checklists',   (select count(*) || ':' || coalesce(max(t.id), 0) || ':' || coalesce(max(t.submitted_at)::text, '')
                     from public.checklist_responses t),
    'attachments',  (select count(*) || ':' || coalesce(max(t.id), 0) from public.machine_attachments t),
    'activity',     (select count(*) || ':' || coalesce(max(t.id), 0) from public.audit_log t
                      where t.module in ('Machine', 'Pending', 'BOM', 'Outward')),
    'users',        (select count(*) || ':' || coalesce(sum(hashtext(
                       concat_ws('|', u.id, u.username::text, u.full_name, u.role_key, u.status))::bigint), 0)
                     from public.users u),
    'boms',         (select count(*) || ':' || coalesce(sum(hashtext(
                       concat_ws('|', b.key, b.label, b.color, b.rack_capacity, b.retired_at, b.dept_durations::text))::bigint), 0)
                     from public.bom_definitions b),
    'server_time',  now()
  ) into v;
  return v;
end;
$$;

-- ---------------------------------------------------------------- export
create or replace function public.mt_sheet_export(p_key text, p_parts text[])
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_id  bigint;
  v_out jsonb := jsonb_build_object('server_time', now());
  parts text[] := coalesce(p_parts, array[]::text[]);
begin
  v_id := public.mt_sheet_auth(p_key);

  if 'machines' = any(parts) then
    v_out := v_out || jsonb_build_object('machines', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', m.id, 'issue_id', m.issue_id, 'bom_key', m.bom_key, 'bom_label', m.bom_label,
        'serial_no', m.serial_no, 'stage', m.stage, 'status', m.status,
        'current_department', m.current_department, 'department_entered_at', m.department_entered_at,
        'created_date', m.created_date, 'completed_date', m.completed_date,
        'created_at', m.created_at, 'updated_at', m.updated_at,
        'rack_slot', m.rack_slot, 'hold_active', m.hold_active, 'hold_reason', m.hold_reason,
        'hold_at', m.hold_at, 'hold_by', m.hold_by, 'pending_handover_id', m.pending_handover_id,
        'dept_durations', m.dept_durations,
        'trial_certificate', case when m.trial_certificate is null then null else (
            select coalesce(jsonb_object_agg(e.k, e.v), '{}'::jsonb)
              from jsonb_each(m.trial_certificate) e(k, v)
             where e.k !~* '(signature|svg|photo|image)') end
      ) order by m.id desc)
      from public.machine_log m), '[]'::jsonb));
  end if;

  if 'handovers' = any(parts) then
    v_out := v_out || jsonb_build_object('handovers', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', h.id, 'machine_id', h.machine_id, 'bom_key', h.bom_key, 'serial_no', h.serial_no,
        'from_department', h.from_department, 'to_department', h.to_department,
        'sent_by', h.sent_by, 'sent_at', h.sent_at,
        'expected_duration_minutes', h.expected_duration_minutes,
        'actual_duration_minutes', h.actual_duration_minutes,
        'overrun_minutes', h.overrun_minutes, 'overrun_narration', h.overrun_narration,
        'accepted_by', h.accepted_by, 'accepted_by_name', h.accepted_by_name, 'accepted_at', h.accepted_at,
        'accepted_in_department', h.accepted_in_department,
        'status', h.status, 'cancelled_at', h.cancelled_at, 'cancellation_reason', h.cancellation_reason,
        'accept_timeout_minutes', h.accept_timeout_minutes, 'created_at', h.created_at,
        'worked_by_snapshot', h.worked_by_snapshot, 'accepted_by_team_snapshot', h.accepted_by_team_snapshot,
        'main_employee_name', h.main_employee_name, 'main_employee_ref', h.main_employee_ref,
        'release_required', h.release_required, 'released_at', h.released_at, 'released_by', h.released_by
      ) order by h.sent_at desc nulls last, h.id desc)
      from public.handover_events h), '[]'::jsonb));
  end if;

  if 'pending_items' = any(parts) then
    v_out := v_out || jsonb_build_object('pending_items', coalesce((
      select jsonb_agg((to_jsonb(p) - 'critical_checks') || jsonb_build_object(
        'critical_checks', case when p.critical_checks is null then null
          when jsonb_typeof(p.critical_checks) <> 'object' then p.critical_checks
          else (select coalesce(jsonb_object_agg(e.k, e.v), '{}'::jsonb)
                  from jsonb_each(p.critical_checks) e(k, v)
                 where e.k !~* '(signature|svg|photo|image|dataurl)') end
      ) order by p.id desc)
      from public.pending_handover_items p), '[]'::jsonb));
  end if;

  if 'receipts' = any(parts) then
    v_out := v_out || jsonb_build_object('receipts', coalesce((
      select jsonb_agg((to_jsonb(r) - 'verification') || jsonb_build_object(
        'verification', case when r.verification is null then null
          when jsonb_typeof(r.verification) <> 'object' then r.verification
          else (select coalesce(jsonb_object_agg(e.k, e.v), '{}'::jsonb)
                  from jsonb_each(r.verification) e(k, v)
                 where e.k !~* '(signature|svg|photo|image|dataurl)') end
      ) order by r.received_at desc nulls last, r.id desc)
      from public.pending_item_receipts r), '[]'::jsonb));
  end if;

  if 'bom_issues' = any(parts) then
    v_out := v_out || jsonb_build_object('bom_issues', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', o.id, 'event_date', o.event_date, 'type', o.type, 'ref', o.ref, 'label', o.label,
        'units', o.units, 'dept', o.dept, 'serial_no', o.serial_no, 'issue_id', o.issue_id,
        'created_at', o.created_at,
        'items', coalesce((
          select jsonb_agg(jsonb_build_object(
            'code', i->>'code', 'name', i->>'name', 'unit', i->>'unit', 'category', i->>'category',
            'issueQty', i->'issueQty', 'required', i->'required', 'pendingQty', i->'pendingQty',
            'criticalInput', i->'criticalInput'))
          from jsonb_array_elements(case when jsonb_typeof(o.items) = 'array' then o.items else '[]'::jsonb end) i
        ), '[]'::jsonb)
      ) order by o.created_at desc nulls last, o.id desc)
      from public.outward_log o), '[]'::jsonb));
  end if;

  if 'checklists' = any(parts) then
    v_out := v_out || jsonb_build_object('checklists', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', c.id, 'machine_id', c.machine_id, 'handover_id', c.handover_id,
        'department', c.department, 'template_name', c.template_name, 'stage', c.stage,
        'bom_key', c.bom_key, 'answers', c.answers,
        'submitted_by', c.submitted_by, 'submitted_at', c.submitted_at
      ) order by c.submitted_at desc nulls last, c.id desc)
      from public.checklist_responses c), '[]'::jsonb));
  end if;

  if 'attachments' = any(parts) then
    v_out := v_out || jsonb_build_object('attachments', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', a.id, 'machine_id', a.machine_id, 'department', a.department, 'stage', a.stage,
        'kind', a.kind, 'file_name', a.file_name, 'file_size', a.file_size, 'mime_type', a.mime_type,
        'caption', a.caption, 'uploaded_by', a.uploaded_by, 'uploaded_at', a.uploaded_at
      ) order by a.uploaded_at desc nulls last, a.id desc)
      from public.machine_attachments a), '[]'::jsonb));
  end if;

  if 'activity' = any(parts) then
    v_out := v_out || jsonb_build_object('activity', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', x.id, 'ts', x.ts, 'user_name', x.user_name, 'user_role', x.user_role,
        'type', x.type, 'module', x.module, 'action', x.action, 'ref', x.ref,
        'serial_no', x.serial_no, 'item_code', x.item_code, 'item_name', x.item_name, 'qty', x.qty,
        'details', case when x.details is null then null
                        when length(x.details::text) <= 1500 then x.details
                        else jsonb_build_object('truncated', true) end
      ) order by x.id desc)
      from (select a.* from public.audit_log a
             where a.module in ('Machine', 'Pending', 'BOM', 'Outward')
             order by a.id desc limit 5000) x), '[]'::jsonb));
  end if;

  -- 'recent': the newest 15 Machine Tracker audit rows with a few short detail keys
  -- (department from/to, item, qty, reason). Used by the Overview Live Feed on every change,
  -- so the big 'activity' part can be fetched rarely. Each detail value is capped at 120 chars.
  if 'recent' = any(parts) then
    v_out := v_out || jsonb_build_object('recent', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', x.id, 'ts', x.ts, 'user_name', x.user_name, 'user_role', x.user_role,
        'type', x.type, 'module', x.module, 'action', left(x.action, 200), 'ref', x.ref,
        'serial_no', x.serial_no,
        'details', case when jsonb_typeof(x.details) = 'object' then (
          select coalesce(jsonb_object_agg(e.k, case when jsonb_typeof(e.v) = 'string' then to_jsonb(left(e.v #>> '{}', 120)) else e.v end), '{}'::jsonb)
            from jsonb_each(x.details) e(k, v)
           where e.k in ('fromDepartment', 'toDepartment', 'from', 'to', 'department', 'assignedDepartment',
                         'raisedInDepartment', 'itemName', 'itemCode', 'description', 'qty', 'qtyReceived',
                         'reason', 'rating', 'kind')
             and jsonb_typeof(e.v) in ('string', 'number', 'boolean')) else null end
      ) order by x.id desc)
      from (select a.* from public.audit_log a
             where a.module in ('Machine', 'Pending', 'BOM', 'Outward')
             order by a.id desc limit 15) x), '[]'::jsonb));
  end if;

  if 'users' = any(parts) then
    v_out := v_out || jsonb_build_object('users', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', u.id, 'username', u.username::text, 'full_name', u.full_name, 'role_key', u.role_key
      ) order by u.username::text)
      from public.users u), '[]'::jsonb));
  end if;

  if 'boms' = any(parts) then
    v_out := v_out || jsonb_build_object('boms', coalesce((
      select jsonb_agg(jsonb_build_object(
        'key', b.key, 'label', b.label, 'color', b.color, 'rack_capacity', b.rack_capacity,
        'retired_at', b.retired_at, 'dept_durations', b.dept_durations
      ) order by b.key)
      from public.bom_definitions b), '[]'::jsonb));
  end if;

  return v_out;
end;
$$;

-- ---------------------------------------------------------------- index
-- mt_sheet_version counts Machine Tracker audit rows every minute; with this
-- index that is an index-only scan (checked with EXPLAIN on Trial 2026-12-10).
create index if not exists audit_log_module_id_idx on public.audit_log (module, id desc);

-- ---------------------------------------------------------------- grants
revoke all on function public.mt_sheet_version(text)         from public;
revoke all on function public.mt_sheet_export(text, text[])  from public;
grant execute on function public.mt_sheet_version(text)        to anon, authenticated;
grant execute on function public.mt_sheet_export(text, text[]) to anon, authenticated;
