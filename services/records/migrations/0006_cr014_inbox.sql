-- records CR-014 step 1 (expand only: older code neither reads nor writes the new tables; the widened checks accept every
-- value older code writes).

-- 1. Not relevant (Inbox): a voided record with reason not_relevant (stays visible in the Inbox with includeNotRelevant).
alter table offers drop constraint if exists offers_void_reason_check;
alter table offers add constraint offers_void_reason_check
  check (void_reason in ('side_changed', 'scope_changed', 'duplicate_discarded', 'not_relevant'));
alter table demands drop constraint if exists demands_void_reason_check;
alter table demands add constraint demands_void_reason_check
  check (void_reason in ('side_changed', 'scope_changed', 'duplicate_discarded', 'not_relevant'));
create index if not exists offers_not_relevant on offers (tenant_id, created_at desc, id desc)
  where status = 'voided' and void_reason = 'not_relevant';                                  -- Inbox includeNotRelevant
create index if not exists demands_not_relevant on demands (tenant_id, created_at desc, id desc)
  where status = 'voided' and void_reason = 'not_relevant';
create index if not exists demands_created on demands (tenant_id, created_at desc, id desc);  -- Inbox New today, default sort

-- 2. Tenant settings (copy of web's settings from tenant.settings_changed.v1). id = tenant_id. No row = defaults
--    (pilot_mode from the environment, keep_crm_notes false).
create table if not exists tenant_settings (
  id uuid primary key,
  tenant_id uuid not null,
  pilot_mode boolean not null,
  keep_crm_notes boolean not null default false,
  source_version integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index if not exists tenant_settings_tenant on tenant_settings (tenant_id);       -- one row per tenant

-- 3. Inbox signals: last call per record (call.logged.v1). One row per record that had a call.
create table if not exists inbox_signals (
  id uuid primary key,                    -- = subject id
  tenant_id uuid not null,
  subject_type text not null check (subject_type in ('offer', 'demand')),
  last_call_at timestamptz,
  calls integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists inbox_signals_tenant on inbox_signals (tenant_id, subject_type);    -- Inbox join (by id)

-- 4. Inbox matches: open matches per record (match.suggested/confirmed/rejected/closed/reopened.v1). id = match id.
create table if not exists inbox_matches (
  id uuid primary key,
  tenant_id uuid not null,
  demand_id uuid not null,
  offer_ids uuid[] not null default '{}',
  status text not null check (status in ('open', 'closed')),
  suggested_at timestamptz not null,
  source_version integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists inbox_matches_demand on inbox_matches (tenant_id, demand_id) where status = 'open';  -- demand match count
create index if not exists inbox_matches_offers on inbox_matches using gin (offer_ids) where status = 'open';    -- offer match count
create index if not exists inbox_matches_new on inbox_matches (tenant_id, suggested_at desc) where status = 'open';  -- New matches tile
