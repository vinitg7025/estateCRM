-- CR-014 step 6 (brief §12): what the Overview dashboard groups by (additive). source_name is the newspaper or channel
-- of the ad (no PII); completeness the stored 0 to 10 score; listable whether listings says the offer can be listed.
alter table rm_offer add column if not exists source_name text;
alter table rm_offer add column if not exists completeness smallint;
alter table rm_offer add column if not exists listable boolean;
alter table rm_demand add column if not exists source_name text;
alter table rm_demand add column if not exists completeness smallint;
-- Source quality: offers per newspaper
create index if not exists rm_offer_source on rm_offer (tenant_id, source_name) where source_name is not null;
