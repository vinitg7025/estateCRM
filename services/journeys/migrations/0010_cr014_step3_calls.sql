-- CR-014 step 3 (brief §8.1 ranks 4 and 5, §14.5): the supply facts journeys ranks calls by.
alter table offer_view add column if not exists completeness smallint;
alter table offer_view add column if not exists advertiser_type text;
alter table demand_view add column if not exists completeness smallint;
