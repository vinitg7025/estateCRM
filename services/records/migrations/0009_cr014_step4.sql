-- CR-014 step 4 (brief §11, §32.6): photo check, order and hide; the listability listings computes (rules L1 to L9).
-- Expand only.
alter table photos add column if not exists checked_by uuid;
alter table photos add column if not exists checked_at timestamptz;
alter table photos add column if not exists hidden_at timestamptz;
alter table photos add column if not exists sort integer not null default 0;
-- property photo strip in order (cover first); hidden photos are kept but never shown
create index if not exists photos_property_order on photos (tenant_id, property_id, sort, created_at, id) where hidden_at is null;
alter table offers add column if not exists listable boolean;
alter table offers add column if not exists with_details_allowed boolean;
alter table offers add column if not exists list_block_reason text;
alter table offers add column if not exists listability_version bigint not null default 0;
