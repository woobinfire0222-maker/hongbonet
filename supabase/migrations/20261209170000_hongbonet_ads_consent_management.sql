create table if not exists public.hongbonet_ad_subscriptions (
  user_id uuid primary key references auth.users(id) on delete cascade,
  discord_user_id text not null unique,
  is_subscribed boolean not null default false,
  consented_at timestamptz,
  withdrawn_at timestamptz,
  terms_version text not null default '2026-12-09',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint hongbonet_ad_subscription_state_check
    check ((is_subscribed = true and consented_at is not null) or is_subscribed = false)
);
create index if not exists hongbonet_ad_subscriptions_active_idx
  on public.hongbonet_ad_subscriptions (is_subscribed, updated_at desc);
create table if not exists public.hongbonet_ad_consent_logs (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  discord_user_id text not null,
  action text not null check (action in ('consented','withdrawn')),
  terms_version text not null,
  created_at timestamptz not null default now()
);
create index if not exists hongbonet_ad_consent_logs_user_created_idx
  on public.hongbonet_ad_consent_logs (user_id, created_at desc);
alter table public.hongbonet_ad_subscriptions enable row level security;
alter table public.hongbonet_ad_consent_logs enable row level security;
drop policy if exists hongbonet_ad_subscriptions_read_self on public.hongbonet_ad_subscriptions;
create policy hongbonet_ad_subscriptions_read_self on public.hongbonet_ad_subscriptions for select to authenticated using ((select auth.uid()) = user_id);
drop policy if exists hongbonet_ad_subscriptions_insert_self on public.hongbonet_ad_subscriptions;
create policy hongbonet_ad_subscriptions_insert_self on public.hongbonet_ad_subscriptions for insert to authenticated with check ((select auth.uid()) = user_id);
drop policy if exists hongbonet_ad_subscriptions_update_self on public.hongbonet_ad_subscriptions;
create policy hongbonet_ad_subscriptions_update_self on public.hongbonet_ad_subscriptions for update to authenticated using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
drop policy if exists hongbonet_ad_consent_logs_read_self on public.hongbonet_ad_consent_logs;
create policy hongbonet_ad_consent_logs_read_self on public.hongbonet_ad_consent_logs for select to authenticated using ((select auth.uid()) = user_id);
drop policy if exists hongbonet_ad_consent_logs_insert_self on public.hongbonet_ad_consent_logs;
create policy hongbonet_ad_consent_logs_insert_self on public.hongbonet_ad_consent_logs for insert to authenticated with check ((select auth.uid()) = user_id);
grant select, insert, update on public.hongbonet_ad_subscriptions to authenticated;
grant select, insert on public.hongbonet_ad_consent_logs to authenticated;
