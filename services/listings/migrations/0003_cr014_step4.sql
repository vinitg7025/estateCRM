-- CR-014 step 4 (brief §11.2, §17.4, §32.6): facts for listing rules L1, L2, L6, L9 and the honest wording rule;
-- Show price and Show photos per listing; a views counter. Expand only.
alter table offer_input add column if not exists side_confirmed boolean not null default true;
alter table offer_input add column if not exists in_scope boolean not null default true;
alter table offer_input add column if not exists has_contact boolean;
alter table offer_input add column if not exists extraction_confidence numeric(4, 3);
alter table offer_input add column if not exists confirmed_by_person boolean not null default false;
alter table offer_input add column if not exists tags text[] not null default '{}';
alter table offer_input add column if not exists advertiser_type text;
alter table publication add column if not exists show_price boolean not null default true;
alter table publication add column if not exists show_photos boolean;               -- null: the level's default
alter table publication add column if not exists views integer not null default 0;
alter table publication add column if not exists listable_sent text;                -- last listability sent to records
