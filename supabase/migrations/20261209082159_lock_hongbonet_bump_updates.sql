create or replace function private.hongbonet_apply_bump()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_owner uuid;
  v_status text;
  v_last timestamptz;
  v_now timestamptz := now();
begin
  if (select auth.uid()) is null or new.user_id <> (select auth.uid()) then
    raise exception 'Authentication required';
  end if;
  select owner_user_id, status, last_bump_at
    into v_owner, v_status, v_last
  from public.hongbonet_servers
  where id = new.server_id
  for update;
  if not found or v_owner <> new.user_id then
    raise exception 'Listing not found or not owned by this account';
  end if;
  if v_status <> 'approved' then
    raise exception 'Only approved listings can be bumped';
  end if;
  if v_last is not null and v_last > v_now - interval '6 hours' then
    raise exception 'Bump cooldown is 6 hours';
  end if;
  update public.hongbonet_servers
     set last_bump_at = v_now, bump_count = bump_count + 1
   where id = new.server_id;
  new.created_at := v_now;
  return new;
end;
$$;
revoke all on function private.hongbonet_apply_bump() from public, anon, authenticated;
