-- journeys CR-014 step 1 (additive): contact presence on the record views (records facts hasContact; null = not known
-- yet, treated as reachable) and the hand-added Calls list rows (rank 8).
alter table offer_view add column if not exists has_contact boolean;
alter table demand_view add column if not exists has_contact boolean;

create table if not exists calls_list_additions (
  id uuid primary key,
  tenant_id uuid not null,
  subject_type text not null check (subject_type in ('offer', 'demand')),
  subject_id uuid not null,
  subject_code text not null,
  added_by uuid not null,
  added_at timestamptz not null,
  status text not null default 'open' check (status in ('open', 'done')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
-- one open addition per subject (Add to calls is idempotent per row)
create unique index if not exists calls_list_additions_open on calls_list_additions (tenant_id, subject_id) where status = 'open';
-- Calls list read: open additions
create index if not exists calls_list_additions_list on calls_list_additions (tenant_id, added_at, id) where status = 'open';
-- Calls list read: calls done today (all staff)
create index if not exists calls_tenant_day on calls (tenant_id, logged_at desc);
