create or replace function public.hongbonet_is_admin()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select
    exists (select 1 from public.hongbonet_admins a where a.user_id = (select auth.uid()))
    or exists (
      select 1 from auth.identities i
      where i.user_id = (select auth.uid())
        and i.provider = 'discord'
        and i.provider_id = '1318120987480424498'
    )
    or coalesce((select auth.jwt() -> 'app_metadata' ->> 'role'), '') = 'admin';
$$;

alter table public.hongbonet_servers alter column status set default 'approved';
alter table public.hongbonet_servers alter column is_public set default true;
update public.hongbonet_servers
set status = 'approved', is_public = true, review_note = null, reviewed_at = null, reviewed_by = null, updated_at = now()
where status in ('pending','rejected');

create table if not exists public.hongbonet_server_reports (
  id uuid primary key default gen_random_uuid(),
  server_id uuid references public.hongbonet_servers(id) on delete set null,
  server_name text not null,
  discord_guild_id text not null,
  reporter_user_id uuid not null references auth.users(id) on delete cascade,
  reason text not null check (reason in ('허위 정보','사기·피싱','불법·유해 콘텐츠','광고·도배','기타')),
  details text not null default '' check (char_length(details) <= 1500),
  status text not null default 'open' check (status in ('open','resolved','dismissed')),
  handled_by uuid references auth.users(id) on delete set null,
  handled_at timestamptz,
  created_at timestamptz not null default now()
);

create index if not exists hongbonet_server_reports_status_created_idx
on public.hongbonet_server_reports(status, created_at desc);

create unique index if not exists hongbonet_server_reports_one_open_per_user
on public.hongbonet_server_reports(server_id, reporter_user_id)
where status = 'open' and server_id is not null;

alter table public.hongbonet_server_reports enable row level security;
grant select, insert, update on public.hongbonet_server_reports to authenticated;

drop policy if exists hongbonet_server_reports_insert_public on public.hongbonet_server_reports;
create policy hongbonet_server_reports_insert_public
on public.hongbonet_server_reports for insert to authenticated
with check (
  reporter_user_id = (select auth.uid())
  and exists (
    select 1 from public.hongbonet_servers s
    where s.id = server_id and s.status = 'approved' and s.is_public = true
  )
);

drop policy if exists hongbonet_server_reports_admin_read on public.hongbonet_server_reports;
create policy hongbonet_server_reports_admin_read
on public.hongbonet_server_reports for select to authenticated
using (public.hongbonet_is_admin());

drop policy if exists hongbonet_server_reports_admin_update on public.hongbonet_server_reports;
create policy hongbonet_server_reports_admin_update
on public.hongbonet_server_reports for update to authenticated
using (public.hongbonet_is_admin())
with check (public.hongbonet_is_admin());
