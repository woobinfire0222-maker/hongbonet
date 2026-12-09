drop function if exists public.hongbonet_bump_server(uuid);
drop function if exists private.hongbonet_bump_server(uuid);
revoke usage on schema private from authenticated;

drop policy if exists hongbonet_servers_update_owner on public.hongbonet_servers;
drop policy if exists hongbonet_servers_update_admin on public.hongbonet_servers;
create policy hongbonet_servers_update_owner_or_admin
on public.hongbonet_servers for update to authenticated
using (
  (owner_user_id = (select auth.uid()) and status in ('pending','approved'))
  or public.hongbonet_is_admin()
)
with check (
  (owner_user_id = (select auth.uid()) and status in ('pending','approved'))
  or public.hongbonet_is_admin()
);

drop policy if exists hongbonet_servers_delete_owner on public.hongbonet_servers;
drop policy if exists hongbonet_servers_delete_admin on public.hongbonet_servers;
create policy hongbonet_servers_delete_owner_or_admin
on public.hongbonet_servers for delete to authenticated
using (
  (owner_user_id = (select auth.uid()) and status = 'pending')
  or public.hongbonet_is_admin()
);

create table if not exists public.hongbonet_bump_events (
  id uuid primary key default gen_random_uuid(),
  server_id uuid not null references public.hongbonet_servers(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  created_at timestamptz not null default now()
);
create index if not exists hongbonet_bump_events_server_idx
  on public.hongbonet_bump_events (server_id, created_at desc);
alter table public.hongbonet_bump_events enable row level security;
create policy hongbonet_bump_events_insert_owner
on public.hongbonet_bump_events for insert to authenticated
with check (
  user_id = (select auth.uid())
  and exists (
    select 1 from public.hongbonet_servers s
    where s.id = server_id
      and s.owner_user_id = (select auth.uid())
      and s.status = 'approved'
  )
);
grant insert on public.hongbonet_bump_events to authenticated;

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
  where id = new.server_id;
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
drop trigger if exists hongbonet_bump_event_apply on public.hongbonet_bump_events;
create trigger hongbonet_bump_event_apply
before insert on public.hongbonet_bump_events
for each row execute function private.hongbonet_apply_bump();
