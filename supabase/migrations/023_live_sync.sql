-- Live-sync: stamp пользователя растёт после сохранения в команде,
-- клиент по нему тихо перечитывает открытый экран.
-- События — всплывашки «другой участник добавил …».

create table if not exists public.user_live_stamps (
  user_id uuid primary key references auth.users (id) on delete cascade,
  stamp bigint not null default 0
);

comment on table public.user_live_stamps is
  'Monotonic stamp per user; bumped after domain mutations visible to that user.';

alter table public.user_live_stamps enable row level security;

revoke all on table public.user_live_stamps from anon, authenticated;

create or replace function public.bump_live_stamps(p_user_ids uuid[])
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if p_user_ids is null or coalesce(array_length(p_user_ids, 1), 0) = 0 then
    return;
  end if;

  insert into public.user_live_stamps (user_id, stamp)
  select distinct uid, 1
  from unnest(p_user_ids) as uid
  where uid is not null
  on conflict (user_id)
  do update set stamp = public.user_live_stamps.stamp + 1;
end;
$$;

revoke all on function public.bump_live_stamps(uuid[]) from public, anon, authenticated;
grant execute on function public.bump_live_stamps(uuid[]) to service_role;

create table if not exists public.user_live_events (
  id bigserial primary key,
  user_id uuid not null references auth.users (id) on delete cascade,
  actor_id uuid references auth.users (id) on delete set null,
  kind text not null,
  entity_title text not null default '',
  workspace_title text,
  created_at timestamptz not null default now(),
  constraint user_live_events_kind_check
    check (kind in ('song.created', 'setlist.created', 'member.added'))
);

create index if not exists user_live_events_user_id_id_idx
  on public.user_live_events (user_id, id);

comment on table public.user_live_events is
  'Per-recipient live notifications for collaborative adds.';

alter table public.user_live_events enable row level security;

revoke all on table public.user_live_events from anon, authenticated;
revoke all on sequence public.user_live_events_id_seq from anon, authenticated;

create or replace function public.workspace_member_user_ids(p_workspace_id uuid)
returns uuid[]
language sql
stable
security definer
set search_path = public
as $$
  select coalesce(array_agg(m.user_id), '{}'::uuid[])
  from public.workspace_members m
  where m.workspace_id = p_workspace_id;
$$;

revoke all on function public.workspace_member_user_ids(uuid) from public, anon, authenticated;

create or replace function public.bump_workspace_live(
  p_workspace_id uuid,
  p_extra_user_ids uuid[] default '{}'::uuid[]
)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if p_workspace_id is null then
    return;
  end if;

  perform public.bump_live_stamps(
    public.workspace_member_user_ids(p_workspace_id) || coalesce(p_extra_user_ids, '{}'::uuid[])
  );
end;
$$;

revoke all on function public.bump_workspace_live(uuid, uuid[]) from public, anon, authenticated;

create or replace function public.live_actor_user_id(p_fallback uuid)
returns uuid
language sql
stable
security definer
set search_path = public
as $$
  select coalesce(auth.uid(), p_fallback);
$$;

revoke all on function public.live_actor_user_id(uuid) from public, anon, authenticated;

create or replace function public.publish_workspace_live_added(
  p_workspace_id uuid,
  p_actor_id uuid,
  p_kind text,
  p_entity_title text
)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_title text;
  v_actor uuid := public.live_actor_user_id(p_actor_id);
begin
  if p_workspace_id is null or p_kind is null then
    return;
  end if;

  select nullif(trim(w.name), '')
    into v_title
  from public.workspaces w
  where w.id = p_workspace_id;

  insert into public.user_live_events (
    user_id,
    actor_id,
    kind,
    entity_title,
    workspace_title
  )
  select
    m.user_id,
    v_actor,
    p_kind,
    coalesce(nullif(trim(p_entity_title), ''), ''),
    v_title
  from public.workspace_members m
  where m.workspace_id = p_workspace_id
    and (v_actor is null or m.user_id <> v_actor);
end;
$$;

revoke all on function public.publish_workspace_live_added(uuid, uuid, text, text)
  from public, anon, authenticated;

create or replace function public.songs_live_sync()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if tg_op = 'DELETE' then
    perform public.bump_workspace_live(old.workspace_id);
    return old;
  end if;

  perform public.bump_workspace_live(new.workspace_id);
  if tg_op = 'INSERT' then
    perform public.publish_workspace_live_added(
      new.workspace_id,
      new.created_by,
      'song.created',
      new.title
    );
  end if;
  return new;
end;
$$;

drop trigger if exists songs_live_sync on public.songs;
create trigger songs_live_sync
after insert or update or delete on public.songs
for each row execute function public.songs_live_sync();

create or replace function public.setlists_live_sync()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if tg_op = 'DELETE' then
    perform public.bump_workspace_live(old.workspace_id);
    return old;
  end if;

  perform public.bump_workspace_live(new.workspace_id);
  if tg_op = 'INSERT' then
    perform public.publish_workspace_live_added(
      new.workspace_id,
      new.created_by,
      'setlist.created',
      new.title
    );
  end if;
  return new;
end;
$$;

drop trigger if exists setlists_live_sync on public.setlists;
create trigger setlists_live_sync
after insert or update or delete on public.setlists
for each row execute function public.setlists_live_sync();

create or replace function public.setlist_child_live_sync()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_setlist_id uuid;
  v_workspace_id uuid;
begin
  v_setlist_id := coalesce(new.setlist_id, old.setlist_id);
  select s.workspace_id into v_workspace_id
  from public.setlists s
  where s.id = v_setlist_id;

  perform public.bump_workspace_live(v_workspace_id);
  if tg_op = 'DELETE' then
    return old;
  end if;
  return new;
end;
$$;

drop trigger if exists setlist_items_live_sync on public.setlist_items;
create trigger setlist_items_live_sync
after insert or update or delete on public.setlist_items
for each row execute function public.setlist_child_live_sync();

drop trigger if exists setlist_rsvps_live_sync on public.setlist_rsvps;
create trigger setlist_rsvps_live_sync
after insert or update or delete on public.setlist_rsvps
for each row execute function public.setlist_child_live_sync();

create or replace function public.workspace_members_live_sync()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if tg_op = 'DELETE' then
    perform public.bump_workspace_live(old.workspace_id, array[old.user_id]);
    return old;
  end if;

  perform public.bump_workspace_live(new.workspace_id, array[new.user_id]);
  if tg_op = 'INSERT' then
    perform public.publish_workspace_live_added(
      new.workspace_id,
      new.user_id,
      'member.added',
      coalesce(new.display_name, '')
    );
  end if;
  return new;
end;
$$;

drop trigger if exists workspace_members_live_sync on public.workspace_members;
create trigger workspace_members_live_sync
after insert or update or delete on public.workspace_members
for each row execute function public.workspace_members_live_sync();

create or replace function public.workspaces_live_sync()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  perform public.bump_workspace_live(new.id);
  return new;
end;
$$;

drop trigger if exists workspaces_live_sync on public.workspaces;
create trigger workspaces_live_sync
after update on public.workspaces
for each row execute function public.workspaces_live_sync();
