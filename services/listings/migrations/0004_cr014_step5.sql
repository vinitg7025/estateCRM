-- CR-014 step 5 (brief §8.5, S5-4): Not interested marks the source unwilling; the offer is never listed. Expand only.
alter table offer_input add column if not exists source_unwilling boolean not null default false;
