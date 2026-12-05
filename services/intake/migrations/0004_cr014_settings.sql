-- intake CR-014 step 1 (additive): copy of web's tenant settings (tenant.settings_changed.v1) for the upload defaults,
-- and the review-item lookup by external ref (ingested_record.reclassified.v1 closes the row's open item).
create table if not exists tenant_settings (
  tenant_id uuid primary key,
  pilot_mode boolean not null,
  keep_crm_notes boolean not null default false,
  source_version integer not null default 0,
  updated_at timestamptz not null default now()
);
-- ingested_record.reclassified.v1: open items of one row by its external ref
create index if not exists review_items_ref on review_items (tenant_id, external_ref) where status = 'open';
