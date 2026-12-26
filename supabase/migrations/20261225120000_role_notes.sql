-- Role notes (REACT_APP_ROLE_NOTES): what each role looks after (a short list of duties) and a short note
-- with the same five questions for every role, so the next person is not starting from nothing.
-- One row per role, keyed by role_key (the Role Setup role keys, plus trustee_1, trustee_2 and unassigned).
-- A role with no row shows suggested duties from the app. Trustees only. No passwords or private details.
-- Additive: a new table. Safe to leave in place if the feature is switched off.
-- Revert: DROP TABLE public.role_notes;
create table if not exists public.role_notes (
  id               uuid primary key default gen_random_uuid(),
  role_key         text not null unique check (role_key ~ '^[a-z0-9_]{1,40}$'),
  role_name        text not null check (char_length(btrim(role_name)) between 1 and 60),
  duties           jsonb not null default '[]'::jsonb check (jsonb_typeof(duties) = 'array' and jsonb_array_length(duties) <= 40),
  what_it_does     text not null default '' check (char_length(what_it_does) <= 2000),
  where_things_are text not null default '' check (char_length(where_things_are) <= 2000),
  who_to_ask       text not null default '' check (char_length(who_to_ask) <= 2000),
  due_this_year    text not null default '' check (char_length(due_this_year) <= 2000),
  open_now         text not null default '' check (char_length(open_now) <= 2000),
  updated_by       text,
  updated_at       timestamptz not null default now(),
  created_at       timestamptz not null default now()
);

alter table public.role_notes enable row level security;

drop policy if exists "Trustees can manage role_notes" on public.role_notes;
create policy "Trustees can manage role_notes" on public.role_notes
  for all to authenticated
  using (exists (select 1 from public.profiles where profiles.id = auth.uid() and profiles.role = 'trustee'))
  with check (exists (select 1 from public.profiles where profiles.id = auth.uid() and profiles.role = 'trustee'));

revoke all on public.role_notes from public, anon;
grant select, insert, update, delete on public.role_notes to authenticated;
grant all on public.role_notes to service_role;
