-- Уведомления второму участнику, когда в сет добавили песню.

alter table public.user_live_events
  drop constraint if exists user_live_events_kind_check;

alter table public.user_live_events
  add constraint user_live_events_kind_check
  check (kind in ('song.created', 'setlist.created', 'setlist.song_added', 'member.added'));

drop function if exists public.publish_workspace_live_added(uuid, uuid, text, text);

create or replace function public.publish_workspace_live_added(
  p_workspace_id uuid,
  p_actor_id uuid,
  p_kind text,
  p_entity_title text,
  p_context_title text default null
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

  v_title := nullif(trim(p_context_title), '');
  if v_title is null then
    select nullif(trim(w.name), '')
      into v_title
    from public.workspaces w
    where w.id = p_workspace_id;
  end if;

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

revoke all on function public.publish_workspace_live_added(uuid, uuid, text, text, text)
  from public, anon, authenticated;

create or replace function public.setlist_child_live_sync()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_setlist_id uuid;
  v_workspace_id uuid;
  v_song_title text;
  v_setlist_title text;
begin
  v_setlist_id := coalesce(new.setlist_id, old.setlist_id);
  select s.workspace_id, nullif(trim(s.title), '')
    into v_workspace_id, v_setlist_title
  from public.setlists s
  where s.id = v_setlist_id;

  perform public.bump_workspace_live(v_workspace_id);

  if tg_table_name = 'setlist_items' and tg_op = 'INSERT' then
    select nullif(trim(sg.title), '')
      into v_song_title
    from public.songs sg
    where sg.id = new.song_id;

    perform public.publish_workspace_live_added(
      v_workspace_id,
      auth.uid(),
      'setlist.song_added',
      coalesce(v_song_title, ''),
      v_setlist_title
    );
  end if;

  if tg_op = 'DELETE' then
    return old;
  end if;
  return new;
end;
$$;
