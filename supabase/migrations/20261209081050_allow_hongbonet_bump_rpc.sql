create or replace function public.hongbonet_guard_server_changes()
returns trigger language plpgsql security invoker set search_path = ''
as $$
begin
  if auth.uid() is null or current_user = 'postgres' or public.hongbonet_is_admin() then return new; end if;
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
