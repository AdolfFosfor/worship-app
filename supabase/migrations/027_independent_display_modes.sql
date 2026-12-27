-- Independent keys for the plain (familiar) display mode.

alter table public.songs
  add column if not exists chord_sheet_key text;

-- One-time snapshot for sheets saved before the keys were split.
update public.songs
set chord_sheet_key = key
where chord_sheet is not null and chord_sheet_key is null;

alter table public.songs
  add column if not exists chord_sheet_sounding_key text
  generated always as (public.song_sounding_key(coalesce(chord_sheet_key, 'G'), 0)) stored;

alter table public.setlist_items
  add column if not exists chord_sheet_key text;

-- One-time display-mode chooser for team administrators.
alter table public.workspace_members
  add column if not exists display_mode_prompt_seen boolean not null default false;
