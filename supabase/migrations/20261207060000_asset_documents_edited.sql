-- A document's details (title, type, date, note, or the file itself) can be corrected. The
-- correction is visible: who and when.
alter table public.asset_documents add column if not exists edited_by text;
alter table public.asset_documents add column if not exists edited_at timestamptz;
