-- 101_mt_emergency_who_no_admin_rollback.sql
-- Undo 101: puts back the 100 body of public.mt_emergency_who(text), which lets
-- the sheet's "Who" name ANY active user, Super Admin and Admin included.
-- That re-opens the AUDIT-TODAY point 6 risk.
--
-- Documentation only: apply only with the owner's yes, in the SQL editor of the right project.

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
