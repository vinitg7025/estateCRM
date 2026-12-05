-- CR-014 step 5 (brief §8.5, S5-4): Not interested supply stays in matching; the match explanation says so. Expand only.
alter table offer_mx add column if not exists source_unwilling boolean not null default false;
