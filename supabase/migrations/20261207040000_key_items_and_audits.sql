-- Quarterly key-equipment audit. A schedule item can be marked Key (included in the audit),
-- one schedule item can be the repeating audit task itself, and each audit is recorded with
-- who checked, the result and a snapshot of what was checked. Additive; nothing existing changes.
alter table public.compliance_items add column if not exists is_key boolean not null default false;
alter table public.compliance_items add column if not exists is_audit boolean not null default false;

create table if not exists public.audits (
  id uuid primary key default gen_random_uuid(),
  audited_on date not null,
  auditor_name text,
  result text not null check (result in ('all_good','issues')),
  note text,
  checked jsonb not null default '[]'::jsonb,
  created_at timestamptz default now()
);
alter table public.audits enable row level security;
drop policy if exists "audits: trustees only" on public.audits;
create policy "audits: trustees only" on public.audits
  for all
  using (exists (select 1 from public.profiles where profiles.id = auth.uid() and profiles.role = 'trustee'))
  with check (exists (select 1 from public.profiles where profiles.id = auth.uid() and profiles.role = 'trustee'));
