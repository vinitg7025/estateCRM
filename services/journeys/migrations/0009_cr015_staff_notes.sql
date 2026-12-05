-- CR-015 C15-4: staff notes on a record, beside the notes imported from uploads (CR-012). Expand only: upload columns
-- become optional for staff notes; author and edit times are added; the existing subject index serves the list.
alter table subject_notes drop constraint if exists subject_notes_source_check;
alter table subject_notes add constraint subject_notes_source_check check (source in ('upload', 'staff'));
alter table subject_notes alter column upload_id drop not null;
alter table subject_notes alter column row_no drop not null;
alter table subject_notes add column if not exists author_user_id uuid;
alter table subject_notes add column if not exists edited_at timestamptz;
alter table subject_notes add constraint subject_notes_staff_author check (source <> 'staff' or author_user_id is not null) not valid;
comment on column subject_notes.author_user_id is 'Staff note author (CR-015); null for imported notes';
