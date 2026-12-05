-- CR-014 step 5 (brief §8.3 to §8.5): price history, Not interested, Facing and Age of building, demand value lists.
-- Expand and migrate in one release: old buyer type and financing values stay valid until the contract step.
alter table offers add column if not exists source_unwilling boolean not null default false;
alter table properties add column if not exists facing text;
alter table properties add column if not exists building_age_years smallint;

create table if not exists offer_price_history (
  id uuid primary key,
  tenant_id uuid not null,
  offer_id uuid not null,
  field text not null,
  previous_inr bigint,
  current_inr bigint,
  source text not null check (source in ('edit', 'call', 'price_sheet', 'upload')),
  changed_by uuid,
  changed_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
-- GET /v1/offers/{id}/price-history: newest first, keyset on (changed_at, id)
create index if not exists offer_price_history_offer on offer_price_history (tenant_id, offer_id, changed_at desc, id desc);

alter table demands drop constraint if exists demands_buyer_type_check;
alter table demands add constraint demands_buyer_type_check
  check (buyer_type in ('End user', 'Investor', 'Tenant (company)', 'Tenant (family)', 'Company'));
alter table demands drop constraint if exists demands_financing_check;
alter table demands add constraint demands_financing_check
  check (financing in ('Self funded', 'Bank loan', 'Not sure', 'Own funds', 'Home loan', 'Not known yet'));
update demands set buyer_type = 'Tenant (company)' where buyer_type = 'Company';
update demands set financing = case financing when 'Own funds' then 'Self funded' when 'Home loan' then 'Bank loan' else 'Not sure' end
  where financing in ('Own funds', 'Home loan', 'Not known yet');
