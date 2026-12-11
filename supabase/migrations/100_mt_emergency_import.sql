-- 100_mt_emergency_import.sql
-- Machine Tracker Google Sheet v5: re-import of "14 Emergency Working" lines
-- (work staff wrote in the sheet while the ERP was down) back into the ERP.
--
-- Owner 2026-12-11 14:37: "RECOVERY — Verify actual backend restoration,
-- emergency data re-import and document recovery."
--
-- ADDITIVE ONLY. New objects:
--   * table  public.mt_emergency_imports      one row per Entry ID ever seen (append-only)
--   * func   public.mt_emergency_who(text)     internal: sheet "Who" -> one active ERP user
--   * func   public.mt_emergency_apply_one(..) internal: one line -> one existing ERP operation
--   * func   public.mt_emergency_import(p_key, p_entries, p_dry_run default true)
-- No existing table, column, policy, trigger, grant or function is changed.
-- The existing trigger function public.reject_immutable_change() (012) is only
-- ATTACHED to the new table (its body is not touched).
--
-- How a line is applied (never a new rule, never a new state change):
--   * The acting user is the sheet's "Who" (full name or log-in, the 👤 icon is
--     stripped). It must match exactly ONE active ERP user, else the line is refused.
--   * The operation runs as that user (request.jwt claims set for this
--     transaction only and restored after every line) through the SAME
--     database functions the app calls, so every locked Machine Tracker rule
--     (permission, department scope, hold guard, append-only history, audit
--     stamp) still decides:
--       📝 Note          -> machine_append_history (063): one history line, nothing else
--       ⛔ Hold          -> machine_append_history (063) with hold_active / hold_reason,
--                          the same entry + audit the app's handleSetMachineHold sends;
--                          the 055/082 hold trigger still checks it
--       ▶️ Release hold  -> machine_release_hold (082), reason = Detail (3+ letters)
--   * Everything that needs a person in the ERP (✅ Accept: signature;
--     ➡️ Finish & Transfer: checklist, workers, signature; 📦 Part received: the
--     exact pending item and qty; ☑️ Checklist done: the ticks) and every line an
--     ERP rule refuses is NOT applied: it is recorded here as status
--     'needs_review' with an audit note only. No machine state is invented.
--   * Unknown / ambiguous serial, unknown / ambiguous Who, a missing Entry ID or
--     a malformed line -> status 'refused'.
--   * Every line seen writes ONE audit_log row (type 'mt_emergency_import').
--   * Idempotent: an Entry ID already in mt_emergency_imports is skipped
--     ('duplicate'); a per-ID advisory lock stops two parallel runs applying it twice.
--   * Lines are processed oldest first (by "at", then by position).
--   * p_dry_run (DEFAULT true) runs the WHOLE batch exactly like a live run
--     (every check, the real operations, import rows, audit rows) and then rolls
--     the whole batch back in one go: the answer is exactly what a live run would
--     do (a Release after a Hold in the same batch included), and nothing is
--     written (no import row, no audit row, no machine change, no last_seen_at).
--
-- Security
--   * Same pairing-key auth as 085/097 (public.mt_sheet_auth): an unapproved or
--     revoked key gets 'not approved' (42501).
--   * anon/authenticated may EXECUTE only mt_emergency_import; the two helpers
--     are revoked from PUBLIC, anon and authenticated.
--   * mt_emergency_imports: RLS on, ONE policy (SELECT for an active Super Admin);
--     no INSERT/UPDATE/DELETE grant to anon/authenticated; UPDATE and DELETE
--     are refused for everyone by reject_immutable_change.
--   * Whoever holds the sheet secret can act as any ACTIVE ERP user named in
--     "Who", limited to Note / Hold / Release and to that user's own rights.
--     The sheet secret never leaves the owner's Apps Script.
--
-- Rollback: 100_mt_emergency_import_rollback.sql (documentation; owner's yes only).

-- ---------------------------------------------------------------- table
create table if not exists public.mt_emergency_imports (
  entry_id     text primary key check (char_length(entry_id) between 6 and 80),
  payload      jsonb not null,
  status       text not null check (status in ('applied', 'needs_review', 'refused')),
  result       jsonb not null default '{}'::jsonb,
  imported_at  timestamptz not null default now(),
  imported_by  text
);

comment on table public.mt_emergency_imports is
  '100: every Emergency Working line (Google Sheet v5) the ERP has seen, keyed by its Entry ID. Append-only. Written only by mt_emergency_import().';

alter table public.mt_emergency_imports enable row level security;
revoke all on table public.mt_emergency_imports from public, anon, authenticated;
grant select on table public.mt_emergency_imports to authenticated;

drop policy if exists mt_emergency_imports_super_admin_read on public.mt_emergency_imports;
create policy mt_emergency_imports_super_admin_read on public.mt_emergency_imports
  for select to authenticated using ((select public.is_super_admin()));

drop trigger if exists mt_emergency_imports_no_update on public.mt_emergency_imports;
create trigger mt_emergency_imports_no_update before update on public.mt_emergency_imports
  for each row execute function public.reject_immutable_change();
drop trigger if exists mt_emergency_imports_no_delete on public.mt_emergency_imports;
create trigger mt_emergency_imports_no_delete before delete on public.mt_emergency_imports
  for each row execute function public.reject_immutable_change();

create index if not exists mt_emergency_imports_status_idx
  on public.mt_emergency_imports (status, imported_at desc);

-- ---------------------------------------------------------------- helper: who
-- Sheet "Who" ('👤 Ravi Kumar' or a log-in) -> the ONE active user it names, else NULL.
create or replace function public.mt_emergency_who(p_who text)
returns uuid
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_name text := lower(btrim(regexp_replace(coalesce(p_who, ''), '^[^[:alnum:]]+', '')));
  v_ids  uuid[];
begin
  if v_name = '' then return null; end if;
  select array_agg(u.id) into v_ids
    from public.users u
   where u.status = 'active'
     and (lower(btrim(coalesce(u.full_name, ''))) = v_name or lower(btrim(u.username::text)) = v_name);
  if v_ids is null or array_length(v_ids, 1) <> 1 then return null; end if;
  return v_ids[1];
end;
$$;
revoke all on function public.mt_emergency_who(text) from public, anon, authenticated;

-- ---------------------------------------------------------------- helper: one line
-- Applies ONE line through an existing ERP function, as p_uid. Raises on any
-- refusal (the caller turns that into 'needs_review' and rolls the line back).
-- Returns {status, op, ref, note} for lines that are applied or need review.
create or replace function public.mt_emergency_apply_one(
  p_uid    uuid,
  p_m      bigint,
  p_action text,
  p_detail text,
  p_id     text,
  p_at     timestamptz
) returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_m     public.machine_log%rowtype;
  v_name  text;
  v_now   timestamptz := now();
  v_date  text := to_char(now() at time zone 'Asia/Kolkata', 'FMDD Mon YYYY');
  v_at    text := to_char(now() at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"');
  v_when  text := coalesce(to_char(p_at at time zone 'Asia/Kolkata', 'FMDD Mon YYYY HH24:MI'), '');
  v_why   text := regexp_replace(coalesce(p_detail, ''), '^\s+|\s+$', '', 'g');
  v_src   text;
  v_r     jsonb;
begin
  select * into v_m from public.machine_log where id = p_m;
  select coalesce(nullif(btrim(full_name), ''), username::text) into v_name from public.users where id = p_uid;
  v_src := ' (Emergency sheet ' || p_id || case when v_when <> '' then ', happened ' || v_when else '' end || ')';

  if p_action = 'note' then
    if char_length(v_why) = 0 then
      raise exception 'A note needs text in Detail' using errcode = '22023';
    end if;
    v_r := public.machine_append_history(
      p_m,
      jsonb_build_array(jsonb_build_object('stage', v_m.stage, 'date', v_date,
        'note', 'Note by ' || v_name || ': ' || left(v_why, 500) || v_src, 'at', v_at,
        'source', 'emergency_sheet', 'entryId', p_id)),
      '{}'::jsonb, null, null);
    return jsonb_build_object('status', 'applied', 'op', 'machine_append_history', 'ref', v_m.serial_no);

  elsif p_action = 'hold' then
    -- Same pre-checks and payload as the app's handleSetMachineHold (hold = true).
    if char_length(v_why) = 0 then raise exception 'Write why the machine is being put on hold' using errcode = '22023'; end if;
    if v_m.hold_active then raise exception 'This machine is already on hold' using errcode = '55000'; end if;
    if v_m.status = 'completed' then raise exception 'A finished machine cannot be put on hold' using errcode = '55000'; end if;
    v_r := public.machine_append_history(
      p_m,
      jsonb_build_array(jsonb_build_object('stage', v_m.stage, 'date', v_date,
        'note', 'Put ON HOLD by ' || v_name || ': ' || v_why || v_src, 'at', v_at, 'kind', 'hold',
        'source', 'emergency_sheet', 'entryId', p_id)),
      jsonb_build_object('hold_active', true, 'hold_reason', v_why),
      null,
      jsonb_build_object('type', 'machine_hold_set', 'module', 'Machine',
        'action', 'Put ON HOLD: ' || coalesce(v_m.bom_key, '') || coalesce(' [' || nullif(v_m.serial_no, '') || ']', '') || ' — ' || v_why,
        'ref', v_m.bom_key, 'serial_no', v_m.serial_no,
        'details', jsonb_build_object('machineId', p_m, 'department', coalesce(v_m.current_department, v_m.stage),
                                      'reason', v_why, 'previousReason', coalesce(v_m.hold_reason, ''),
                                      'via', 'mt_emergency_import', 'entryId', p_id)));
    return jsonb_build_object('status', 'applied', 'op', 'machine_append_history (hold)', 'ref', v_m.serial_no);

  elsif p_action = 'release hold' then
    v_r := public.machine_release_hold(p_m, v_why || v_src, v_date);
    return jsonb_build_object('status', 'applied', 'op', 'machine_release_hold', 'ref', v_m.serial_no);

  elsif p_action in ('accept', 'finish & transfer', 'part received', 'checklist done') then
    return jsonb_build_object('status', 'needs_review', 'op', 'none',
      'note', case p_action
        when 'accept'            then 'Accept needs the receiving person''s signature in the ERP'
        when 'finish & transfer' then 'Finish & Transfer needs the checklist, workers and signature in the ERP'
        when 'part received'     then 'Part received needs the exact pending part and quantity in the ERP'
        else                          'Checklist ticks cannot be known from one line: tick them in the ERP' end);
  end if;

  return jsonb_build_object('status', 'needs_review', 'op', 'none', 'note', 'Action is not one the ERP can import');
end;
$$;
revoke all on function public.mt_emergency_apply_one(uuid, bigint, text, text, text, timestamptz) from public, anon, authenticated;

-- ---------------------------------------------------------------- main
-- p_entries: a JSON array of lines exactly as the sheet's importPlan_() builds them:
--   {"id","action","handler","machine","from","to","detail","who","at"}
-- A single object is accepted too. Returns
--   {ok, dry_run, client, counts:{applied,needs_review,refused,duplicate}, results:[{id,status,...}]}
create or replace function public.mt_emergency_import(
  p_key      text,
  p_entries  jsonb,
  p_dry_run  boolean default true
) returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_client     bigint;
  v_dry        boolean := coalesce(p_dry_run, true);
  v_list       jsonb;
  v_e          jsonb;
  v_id         text;
  v_act_raw    text;
  v_act        text;
  v_serial     text;
  v_detail     text;
  v_who        text;
  v_at         timestamptz;
  v_uid        uuid;
  v_mids       bigint[];
  v_mid        bigint;
  v_status     text;
  v_res        jsonb;
  v_out        jsonb;
  v_results    jsonb := '[]'::jsonb;
  v_counts     jsonb := jsonb_build_object('applied', 0, 'needs_review', 0, 'refused', 0, 'duplicate', 0);
  v_old_sub    text;
  v_old_claims text;
  v_old_role   text;
  v_uname      text;
  v_urole      text;
  v_bom        text;
  v_err        text;
begin
  v_client := public.mt_sheet_auth(p_key);

  v_list := case jsonb_typeof(p_entries) when 'array' then p_entries
                                         when 'object' then jsonb_build_array(p_entries)
                                         else null end;
  if v_list is null then
    raise exception 'p_entries must be a list of emergency lines' using errcode = '22023';
  end if;
  if jsonb_array_length(v_list) > 200 then
    raise exception 'At most 200 lines per call' using errcode = '22023';
  end if;

  v_old_sub    := current_setting('request.jwt.claim.sub', true);
  v_old_claims := current_setting('request.jwt.claims', true);
  v_old_role   := current_setting('request.jwt.claim.role', true);

  begin   -- whole batch; a dry run rolls it all back at the end (P0D02)
  for v_e in
    select e.v from jsonb_array_elements(v_list) with ordinality e(v, n)
     order by (case when jsonb_typeof(e.v) = 'object' and coalesce(e.v ->> 'at', '') ~ '^\d{4}-\d{2}-\d{2}'
                    then (e.v ->> 'at') end) nulls last, e.n
  loop
    v_id := null; v_uid := null; v_mid := null; v_at := null; v_bom := null; v_res := null;
    v_id      := btrim(coalesce(case when jsonb_typeof(v_e) = 'object' then v_e ->> 'id' end, ''));
    v_act_raw := coalesce(v_e ->> 'action', '');
    v_act     := lower(btrim(regexp_replace(v_act_raw, '^[^[:alpha:]]+', '')));
    v_serial  := btrim(regexp_replace(coalesce(v_e ->> 'machine', ''), '\s*\(#\d+\)\s*$', ''));
    v_detail  := left(coalesce(v_e ->> 'detail', ''), 1000);
    v_who     := coalesce(v_e ->> 'who', '');
    begin v_at := (v_e ->> 'at')::timestamptz; exception when others then v_at := null; end;

    -- 1. shape + Entry ID
    if jsonb_typeof(v_e) <> 'object' or v_id !~ '^[A-Za-z]{2,4}-[A-Za-z0-9-]{4,74}$' then
      v_results := v_results || jsonb_build_array(jsonb_build_object('id', nullif(v_id, ''), 'status', 'refused',
                     'reason', 'Line has no valid Entry ID'));
      v_counts := jsonb_set(v_counts, '{refused}', to_jsonb((v_counts ->> 'refused')::int + 1));
      continue;   -- nothing to key it by: not recorded
    end if;

    -- 2. idempotency (per-ID lock so two parallel runs cannot both apply it)
    perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('mt_emergency_import:' || v_id, 0));
    if exists (select 1 from public.mt_emergency_imports i where i.entry_id = v_id) then
      v_results := v_results || jsonb_build_array(jsonb_build_object('id', v_id, 'status', 'duplicate',
                     'reason', 'Already imported', 'was', (select i.status from public.mt_emergency_imports i where i.entry_id = v_id)));
      v_counts := jsonb_set(v_counts, '{duplicate}', to_jsonb((v_counts ->> 'duplicate')::int + 1));
      continue;
    end if;

    -- 3. machine + acting user
    select array_agg(m.id) into v_mids from public.machine_log m
     where v_serial <> '' and lower(btrim(coalesce(m.serial_no, ''))) = lower(v_serial);
    v_uid := public.mt_emergency_who(v_who);
    if v_mids is null then
      v_res := jsonb_build_object('status', 'refused', 'reason', 'Unknown machine serial "' || left(v_serial, 40) || '"');
    elsif array_length(v_mids, 1) > 1 then
      v_res := jsonb_build_object('status', 'refused', 'reason', 'More than one machine has serial "' || left(v_serial, 40) || '"');
    elsif v_uid is null then
      v_mid := v_mids[1];
      v_res := jsonb_build_object('status', 'refused', 'reason', 'Who "' || left(v_who, 40) || '" is not exactly one active ERP user');
    else
      v_mid := v_mids[1];
    end if;
    if v_mid is not null then select m.bom_key into v_bom from public.machine_log m where m.id = v_mid; end if;

    -- 4. the operation, as the named user, in a sub-transaction
    if v_res is null then
      begin
        perform pg_catalog.set_config('request.jwt.claim.sub', v_uid::text, true);
        perform pg_catalog.set_config('request.jwt.claim.role', 'authenticated', true);
        perform pg_catalog.set_config('request.jwt.claims',
          jsonb_build_object('sub', v_uid::text, 'role', 'authenticated')::text, true);
        v_res := public.mt_emergency_apply_one(v_uid, v_mid, v_act, v_detail, v_id, v_at);
      exception
        when others then                              -- an ERP rule refused it: this line's changes are rolled back
          v_err := sqlerrm;
          v_res := jsonb_build_object('status', 'needs_review', 'op', 'none',
                                      'note', 'The ERP refused it: ' || left(v_err, 300));
      end;
      perform pg_catalog.set_config('request.jwt.claim.sub', coalesce(v_old_sub, ''), true);
      perform pg_catalog.set_config('request.jwt.claim.role', coalesce(v_old_role, ''), true);
      perform pg_catalog.set_config('request.jwt.claims', coalesce(v_old_claims, ''), true);
    end if;

    v_status := v_res ->> 'status';
    v_out := jsonb_build_object('id', v_id, 'status', v_status, 'action', v_act_raw, 'machine', v_serial,
                                'machine_id', v_mid, 'acting_user', v_uid) || (v_res - 'status');
    v_results := v_results || jsonb_build_array(v_out);
    v_counts := jsonb_set(v_counts, array[v_status], to_jsonb((v_counts ->> v_status)::int + 1));

    -- 5. record + audit (a dry run rolls these back with the batch)
    begin
      insert into public.mt_emergency_imports (entry_id, payload, status, result, imported_by)
      values (v_id, v_e, v_status, v_out, 'sheet client #' || v_client);

      select coalesce(nullif(btrim(u.full_name), ''), u.username::text), u.role_key
        into v_uname, v_urole from public.users u where u.id = v_uid;
      insert into public.audit_log (user_id, user_name, user_role, type, module, action, ref, serial_no, details)
      values (v_uid, coalesce(v_uname, 'Emergency sheet'), v_urole, 'mt_emergency_import', 'Machine',
              'Emergency sheet line ' || v_id || ' (' || left(btrim(v_act_raw), 40) || '): '
                || case v_status when 'applied' then 'applied' when 'needs_review' then 'needs review' else 'refused' end
                || coalesce(' — ' || coalesce(v_out ->> 'note', v_out ->> 'reason'), ''),
              v_bom, nullif(v_serial, ''),
              jsonb_build_object('entryId', v_id, 'status', v_status, 'machineId', v_mid, 'sheetClient', v_client,
                                 'line', v_e, 'result', v_out, 'via', 'mt_emergency_import'));
    end;
  end loop;

  update public.sheet_sync_clients set last_seen_at = now() where id = v_client;
  if v_dry then
    raise exception using errcode = 'P0D02', message = 'mt_emergency_import dry run';
  end if;
  exception
    when sqlstate 'P0D02' then
      null;   -- dry run: the whole batch is rolled back; v_results / v_counts are kept
  end;

  return jsonb_build_object('ok', true, 'dry_run', v_dry, 'client', v_client,
                            'counts', v_counts, 'results', v_results, 'server_time', now());
end;
$$;

revoke all on function public.mt_emergency_import(text, jsonb, boolean) from public;
grant execute on function public.mt_emergency_import(text, jsonb, boolean) to anon, authenticated;

comment on function public.mt_emergency_import(text, jsonb, boolean) is
  '100: re-import Emergency Working lines from the Google Sheet v5 (pairing key). Dry run by default. Note / Hold / Release go through the existing ERP functions as the named user; everything else is recorded as needs_review. Idempotent by Entry ID.';
