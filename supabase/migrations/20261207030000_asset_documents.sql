-- Evidence for an asset or non-asset record: service records, invoices, warranties,
-- certificates, photos. Files live in the existing compliance-docs storage bucket.
-- Additive: one new table. Nothing existing changes.
create table if not exists public.asset_documents (
  id uuid primary key default gen_random_uuid(),
  asset_id uuid not null references public.assets(id) on delete cascade,
  title text not null,
  doc_type text,
  service_date date,
  note text,
  document_url text,
  document_name text,
  uploaded_by text,
  created_at timestamptz default now()
);
alter table public.asset_documents enable row level security;
drop policy if exists "asset_documents: trustees only" on public.asset_documents;
create policy "asset_documents: trustees only" on public.asset_documents
  for all
  using (exists (select 1 from public.profiles where profiles.id = auth.uid() and profiles.role = 'trustee'))
  with check (exists (select 1 from public.profiles where profiles.id = auth.uid() and profiles.role = 'trustee'));
