-- web CR-014 step 1 (additive): tenant settings (Pilot mode, Keep crm_notes) and the Export log.
create table if not exists tenant_settings (
  tenant_id uuid primary key,
  pilot_mode boolean not null,
  keep_crm_notes boolean not null default false,
  version integer not null default 1,
  updated_by uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists export_log (
  tenant_id uuid not null,
  id uuid not null,
  user_id uuid not null,
  at timestamptz not null default now(),
  row_count integer not null,
  screen text not null check (screen in ('inbox', 'chat', 'other')),
  filters jsonb not null default '{}',   -- query filters; never PII values (q is replaced by its length)
  primary key (tenant_id, id)
);
-- GET /v1/export-log newest first, cursor
create index if not exists export_log_at on export_log (tenant_id, at desc, id desc);
