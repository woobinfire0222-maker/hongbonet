drop policy if exists hongbonet_servers_update_owner_or_admin on public.hongbonet_servers;
create policy hongbonet_servers_update_owner_or_admin
on public.hongbonet_servers for update to authenticated
using (
  (owner_user_id = (select auth.uid()) and status in ('pending','approved','rejected'))
  or public.hongbonet_is_admin()
)
with check (
  (owner_user_id = (select auth.uid()) and status in ('pending','approved','rejected'))
  or public.hongbonet_is_admin()
);

drop policy if exists hongbonet_servers_delete_owner_or_admin on public.hongbonet_servers;
create policy hongbonet_servers_delete_owner_or_admin
on public.hongbonet_servers for delete to authenticated
using (
  (owner_user_id = (select auth.uid()) and status in ('pending','rejected'))
  or public.hongbonet_is_admin()
);
