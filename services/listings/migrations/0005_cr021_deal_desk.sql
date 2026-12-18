-- CR-021 (Share on Deal Desk): net yield as an offer input fact and the masked Deal Desk projection. Expand only.
alter table offer_input add column if not exists yield_pct numeric(6, 2);
-- who owns the offer: a Supply agent may share only their own (CR-021 D3)
alter table offer_input add column if not exists owner_user_id uuid;

-- The only table the public /v1/mandates feed reads. One row per shared offer; unsharing deletes the row (the audit log
-- and deal_desk.unshared.v1 keep the history). `payload` is the exact public JSON built from the field allow-list.
create table if not exists deal_desk_item (
  tenant_id uuid not null,
  offer_id uuid not null,
  code text not null,                            -- INV-… for staff lists only; never in the payload
  public_id text not null,
  payload jsonb not null,
  payload_hash text not null,
  segment text not null,
  deal_type text not null,                       -- Sale | Lease | Sale|Lease
  shared_at timestamptz not null,
  shared_by uuid not null,
  updated_at timestamptz not null default now(),
  primary key (tenant_id, offer_id)
);
-- public feed and staff list: newest shared first, keyset on (shared_at, offer_id)
create index if not exists deal_desk_item_feed on deal_desk_item (tenant_id, shared_at desc, offer_id desc);
-- the feed's segment filter keeps the same order
create index if not exists deal_desk_item_segment on deal_desk_item (tenant_id, segment, shared_at desc, offer_id desc);
-- the REF shown on the card resolves to one row
create unique index if not exists deal_desk_item_public_id on deal_desk_item (tenant_id, public_id);
