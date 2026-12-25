-- Who holds each role. Optional. A trustee name picked from the trustee list.
alter table role_notes add column if not exists held_by text;
alter table role_notes drop constraint if exists role_notes_held_by_length;
alter table role_notes add constraint role_notes_held_by_length check (held_by is null or char_length(held_by) <= 120);
