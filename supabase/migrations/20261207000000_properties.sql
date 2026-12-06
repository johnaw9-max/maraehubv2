-- Properties (buildings / sites): where non-asset records such as first aid kits and fire
-- extinguishers belong. Additive only: one new table and a nullable property_id on
-- compliance_items and assets. Nothing existing changes.
create table if not exists public.properties (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  notes text,
  entity_id uuid,
  created_at timestamptz default now()
);

alter table public.properties enable row level security;

drop policy if exists "properties: trustees only" on public.properties;
create policy "properties: trustees only" on public.properties
  for all
  using (exists (select 1 from public.profiles where profiles.id = auth.uid() and profiles.role = 'trustee'))
  with check (exists (select 1 from public.profiles where profiles.id = auth.uid() and profiles.role = 'trustee'));

alter table public.compliance_items add column if not exists property_id uuid references public.properties(id) on delete set null;
alter table public.assets add column if not exists property_id uuid references public.properties(id) on delete set null;
