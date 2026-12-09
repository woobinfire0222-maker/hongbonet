drop policy if exists hongbonet_ad_subscriptions_insert_self on public.hongbonet_ad_subscriptions;
drop policy if exists hongbonet_ad_subscriptions_update_self on public.hongbonet_ad_subscriptions;
drop policy if exists hongbonet_ad_consent_logs_insert_self on public.hongbonet_ad_consent_logs;
revoke insert, update on public.hongbonet_ad_subscriptions from authenticated;
revoke insert on public.hongbonet_ad_consent_logs from authenticated;
grant select on public.hongbonet_ad_subscriptions to authenticated;
grant select on public.hongbonet_ad_consent_logs to authenticated;
