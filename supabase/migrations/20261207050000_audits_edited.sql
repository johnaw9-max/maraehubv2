-- A recorded audit's result and note can be corrected. The correction is visible: who and when.
alter table public.audits add column if not exists edited_by text;
alter table public.audits add column if not exists edited_at timestamptz;
