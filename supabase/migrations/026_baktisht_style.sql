-- Team display mode: plain lyrics + chords sheet instead of the chord chart.

alter table public.workspaces
  add column if not exists baktisht_style boolean not null default false;

comment on column public.workspaces.baktisht_style is
  'When true, songs are shown and edited as a plain lyrics + chords sheet';

alter table public.songs
  add column if not exists chord_sheet text;

comment on column public.songs.chord_sheet is
  'Plain-text lyrics with chord lines above them (null = derive from chart + lyrics)';
