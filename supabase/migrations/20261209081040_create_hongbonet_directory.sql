create schema if not exists private;
revoke all on schema private from public;

create table if not exists public.hongbonet_admins (
  user_id uuid primary key references auth.users(id) on delete cascade,
  created_at timestamptz not null default now()
);

create or replace function public.hongbonet_is_admin()
returns boolean language sql stable security invoker set search_path = ''
as $$
  select exists (select 1 from public.hongbonet_admins a where a.user_id = (select auth.uid()));
$$;
revoke all on function public.hongbonet_is_admin() from public;
grant execute on function public.hongbonet_is_admin() to authenticated, anon;

create table if not exists public.hongbonet_servers (
  id uuid primary key default gen_random_uuid(),
  discord_guild_id text not null unique,
  owner_user_id uuid not null references auth.users(id) on delete cascade,
  guild_name text not null,
  guild_icon text,
  short_description text not null check (char_length(short_description) between 8 and 160),
  description text not null default '' check (char_length(description) <= 5000),
  invite_url text not null check (invite_url ~* '^https?://(discord\.gg|discord\.com/invite)/[A-Za-z0-9-]+/?$'),
  banner_url text check (banner_url is null or banner_url ~* '^https?://'),
  category text not null check (category in ('친목','게임','개발·기술','창작','학습','음악','팬덤','홍보·정보','기타')),
  tags text[] not null default '{}',
  member_count integer check (member_count is null or member_count >= 0),
  bot_in_server boolean not null default false,
  status text not null default 'pending' check (status in ('pending','approved','rejected','suspended')),
  is_public boolean not null default false,
  review_note text,
  reviewed_at timestamptz,
  reviewed_by uuid references auth.users(id) on delete set null,
  bump_count integer not null default 0 check (bump_count >= 0),
  last_bump_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint hongbonet_tags_limit check (cardinality(tags) <= 8),
  constraint hongbonet_tags_nonempty check (array_position(tags, '') is null)
);

create index if not exists hongbonet_servers_public_idx on public.hongbonet_servers (status, is_public, created_at desc);
create index if not exists hongbonet_servers_category_idx on public.hongbonet_servers (category, created_at desc);
create index if not exists hongbonet_servers_tags_idx on public.hongbonet_servers using gin (tags);
create index if not exists hongbonet_servers_owner_idx on public.hongbonet_servers (owner_user_id);

create or replace function public.hongbonet_touch_updated_at()
returns trigger language plpgsql security invoker set search_path = ''
as $$ begin new.updated_at = now(); return new; end; $$;
drop trigger if exists hongbonet_servers_touch_updated_at on public.hongbonet_servers;
create trigger hongbonet_servers_touch_updated_at before update on public.hongbonet_servers
for each row execute function public.hongbonet_touch_updated_at();

create or replace function public.hongbonet_guard_server_changes()
returns trigger language plpgsql security invoker set search_path = ''
as $$
begin
  if auth.uid() is null or public.hongbonet_is_admin() then return new; end if;
  if tg_op = 'INSERT' then
    new.owner_user_id := auth.uid();
    new.status := 'pending';
    new.is_public := false;
    new.review_note := null;
    new.reviewed_at := null;
    new.reviewed_by := null;
    new.bump_count := 0;
    new.last_bump_at := null;
    new.member_count := null;
    new.bot_in_server := false;
    return new;
  end if;
  if new.owner_user_id is distinct from old.owner_user_id
     or new.discord_guild_id is distinct from old.discord_guild_id
     or new.guild_name is distinct from old.guild_name
     or new.guild_icon is distinct from old.guild_icon
     or new.status is distinct from old.status
     or new.review_note is distinct from old.review_note
     or new.reviewed_at is distinct from old.reviewed_at
     or new.reviewed_by is distinct from old.reviewed_by
     or new.bump_count is distinct from old.bump_count
     or new.last_bump_at is distinct from old.last_bump_at
     or new.member_count is distinct from old.member_count
     or new.bot_in_server is distinct from old.bot_in_server then
    raise exception 'Protected server fields cannot be changed by the listing owner';
  end if;
  if new.is_public and new.status <> 'approved' then raise exception 'Only approved listings can be public'; end if;
  return new;
end;
$$;
drop trigger if exists hongbonet_servers_guard on public.hongbonet_servers;
create trigger hongbonet_servers_guard before insert or update on public.hongbonet_servers
for each row execute function public.hongbonet_guard_server_changes();

alter table public.hongbonet_admins enable row level security;
alter table public.hongbonet_servers enable row level security;
create policy hongbonet_admins_read_self on public.hongbonet_admins for select to anon, authenticated
using (user_id = (select auth.uid()));
create policy hongbonet_servers_read on public.hongbonet_servers for select to anon, authenticated
using ((status = 'approved' and is_public = true) or owner_user_id = (select auth.uid()) or public.hongbonet_is_admin());
create policy hongbonet_servers_insert_owner on public.hongbonet_servers for insert to authenticated
with check (owner_user_id = (select auth.uid()));
create policy hongbonet_servers_update_owner on public.hongbonet_servers for update to authenticated
using (owner_user_id = (select auth.uid()) and status in ('pending','approved'))
with check (owner_user_id = (select auth.uid()) and status in ('pending','approved'));
create policy hongbonet_servers_update_admin on public.hongbonet_servers for update to authenticated
using (public.hongbonet_is_admin()) with check (public.hongbonet_is_admin());
create policy hongbonet_servers_delete_owner on public.hongbonet_servers for delete to authenticated
using (owner_user_id = (select auth.uid()) and status = 'pending');
create policy hongbonet_servers_delete_admin on public.hongbonet_servers for delete to authenticated
using (public.hongbonet_is_admin());

create table if not exists public.hongbonet_promo_settings (
  server_id uuid primary key references public.hongbonet_servers(id) on delete cascade,
  enabled boolean not null default false,
  channel_id text,
  cooldown_hours integer not null default 12 check (cooldown_hours between 6 and 48),
  last_sent_at timestamptz,
  updated_at timestamptz not null default now(),
  check (enabled = false or channel_id is not null)
);
alter table public.hongbonet_promo_settings enable row level security;
create policy hongbonet_promo_settings_owner_read on public.hongbonet_promo_settings for select to authenticated
using (exists (select 1 from public.hongbonet_servers s where s.id = server_id and (s.owner_user_id = (select auth.uid()) or public.hongbonet_is_admin())));

create table if not exists public.hongbonet_promo_logs (
  id uuid primary key default gen_random_uuid(),
  source_server_id uuid references public.hongbonet_servers(id) on delete set null,
  destination_server_id uuid references public.hongbonet_servers(id) on delete set null,
  destination_guild_id text not null,
  channel_id text not null,
  message_id text,
  status text not null default 'sent' check (status in ('sent','failed','skipped')),
  error_message text,
  sent_at timestamptz not null default now()
);
create index if not exists hongbonet_promo_logs_pair_idx on public.hongbonet_promo_logs (source_server_id, destination_server_id, sent_at desc);
create index if not exists hongbonet_promo_logs_destination_idx on public.hongbonet_promo_logs (destination_server_id, sent_at desc);
alter table public.hongbonet_promo_logs enable row level security;
create policy hongbonet_promo_logs_owner_read on public.hongbonet_promo_logs for select to authenticated
using (
  public.hongbonet_is_admin()
  or exists (select 1 from public.hongbonet_servers s where s.id = source_server_id and s.owner_user_id = (select auth.uid()))
  or exists (select 1 from public.hongbonet_servers s where s.id = destination_server_id and s.owner_user_id = (select auth.uid()))
);

create or replace function private.hongbonet_bump_server(p_server_id uuid)
returns timestamptz language plpgsql security definer set search_path = ''
as $$
declare v_owner uuid; v_status text; v_last timestamptz; v_now timestamptz := now();
begin
  if (select auth.uid()) is null then raise exception 'Authentication required'; end if;
  select owner_user_id, status, last_bump_at into v_owner, v_status, v_last
  from public.hongbonet_servers where id = p_server_id;
  if not found or v_owner <> (select auth.uid()) then raise exception 'Listing not found or not owned by this account'; end if;
  if v_status <> 'approved' then raise exception 'Only approved listings can be bumped'; end if;
  if v_last is not null and v_last > v_now - interval '6 hours' then raise exception 'Bump cooldown is 6 hours'; end if;
  update public.hongbonet_servers set last_bump_at = v_now, bump_count = bump_count + 1 where id = p_server_id;
  return v_now;
end;
$$;
revoke all on function private.hongbonet_bump_server(uuid) from public;
grant usage on schema private to authenticated;
grant execute on function private.hongbonet_bump_server(uuid) to authenticated;

grant select on public.hongbonet_servers to anon, authenticated;
grant insert, update, delete on public.hongbonet_servers to authenticated;
grant select on public.hongbonet_admins to anon, authenticated;
grant select on public.hongbonet_promo_settings, public.hongbonet_promo_logs to authenticated;
