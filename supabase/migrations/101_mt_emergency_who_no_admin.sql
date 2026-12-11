-- 101_mt_emergency_who_no_admin.sql — 2026-12-11 (security hardening of 100)
-- Owner 2026-12-11 15:26: "dono me kar do … manager decision"
-- Owner 2026-12-11 15:28: "strictly … jahan galti lag rahi hai vo theek karwao"
--
-- Problem (AUDIT-TODAY point 6): mt_emergency_import (100) is callable with the
-- Google Sheet pairing key and runs each line AS the user named in the sheet's
-- free-text "Who" column. That user could be a Super Admin or an Admin, so
-- whoever holds the sheet key could act in Machine Tracker with full rights.
--
-- Fix (only tightens): public.mt_emergency_who(text) still resolves "Who" to
-- exactly ONE active ERP user, and then returns NULL when that user's role is
-- Super Admin ('super_admin') or Admin ('Admin') — the real role keys in
-- public.roles (007_seed). The caller already turns NULL into the existing
-- refusal: 'Who "…" is not exactly one active ERP user' (status 'refused').
-- Lines naming department staff / Production users work exactly as before.
--
-- Unchanged: the signature (text) -> uuid, STABLE, SECURITY DEFINER,
-- search_path = '', and the revoke from PUBLIC, anon and authenticated.
-- No table, row, policy, trigger or other function is changed.
-- Rollback (documentation only, owner's yes): 101_mt_emergency_who_no_admin_rollback.sql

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
  v_role text;
begin
  if v_name = '' then return null; end if;
  select array_agg(u.id) into v_ids
    from public.users u
   where u.status = 'active'
     and (lower(btrim(coalesce(u.full_name, ''))) = v_name or lower(btrim(u.username::text)) = v_name);
  if v_ids is null or array_length(v_ids, 1) <> 1 then return null; end if;
  -- 101: the sheet may never act as a Super Admin or an Admin.
  select lower(btrim(coalesce(u.role_key, ''))) into v_role from public.users u where u.id = v_ids[1];
  if v_role is null or v_role in ('super_admin', 'admin') then return null; end if;
  return v_ids[1];
end;
$$;
revoke all on function public.mt_emergency_who(text) from public, anon, authenticated;
