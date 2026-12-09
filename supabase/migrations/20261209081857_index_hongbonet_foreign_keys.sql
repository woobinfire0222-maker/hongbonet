create index if not exists hongbonet_bump_events_user_idx
  on public.hongbonet_bump_events (user_id);
create index if not exists hongbonet_servers_reviewed_by_idx
  on public.hongbonet_servers (reviewed_by);
