-- CR-024: an issued display code (INV-03081, DEM-000127, ...) is attached to its record for good. Expand only.
-- The counter in code_sequences already only grows. This adds a registry no one can edit and triggers that make a reuse
-- impossible even when the record is deleted by hand or the counter is rewound.
create table if not exists issued_codes (
  tenant_id uuid not null,
  code text not null,
  entity text not null,
  entity_id uuid not null,
  issued_at timestamptz not null default now(),
  primary key (tenant_id, code)
);

-- Back fill every code already in use before the triggers exist.
insert into issued_codes (tenant_id, code, entity, entity_id)
select tenant_id, code, 'persons', id from persons
union all select tenant_id, code, 'projects', id from projects
union all select tenant_id, code, 'properties', id from properties
union all select tenant_id, code, 'demands', id from demands
union all select tenant_id, code, 'offers', id from offers
union all select tenant_id, code, 'desk_items', id from desk_items
union all select tenant_id, code, 'enquiries', id from enquiries
union all select tenant_id, code, 'source_ads', id from source_ads
on conflict (tenant_id, code) do nothing;

-- The registry is append only.
create or replace function issued_codes_append_only() returns trigger language plpgsql as $$
begin
  raise exception 'issued_codes is append only: a code is never released' using errcode = '55000';
end $$;
drop trigger if exists issued_codes_no_change on issued_codes;
create trigger issued_codes_no_change before update or delete on issued_codes
  for each row execute function issued_codes_append_only();

-- A record registers its code on insert; a code that already belongs to another record is refused.
create or replace function register_code() returns trigger language plpgsql set search_path from current as $$
declare owner uuid;
begin
  if tg_op = 'UPDATE' and new.code is distinct from old.code then
    raise exception 'a code never changes: % stays %', old.code, old.code using errcode = '55000';
  end if;
  insert into issued_codes (tenant_id, code, entity, entity_id)
  values (new.tenant_id, new.code, tg_table_name, new.id)
  on conflict (tenant_id, code) do nothing;
  select entity_id into owner from issued_codes where tenant_id = new.tenant_id and code = new.code;
  if owner is distinct from new.id then
    raise exception 'code % was already issued to another record and cannot be reused', new.code using errcode = '23505';
  end if;
  return new;
end $$;

do $$
declare t text;
begin
  foreach t in array array['persons', 'projects', 'properties', 'demands', 'offers', 'desk_items', 'enquiries', 'source_ads'] loop
    execute format('drop trigger if exists register_code on %I', t);
    execute format('create trigger register_code before insert or update of code on %I for each row execute function register_code()', t);
  end loop;
end $$;

-- The counters only grow and are never deleted.
create or replace function code_sequences_forward_only() returns trigger language plpgsql as $$
begin
  if tg_op = 'DELETE' then
    raise exception 'code_sequences rows are never deleted' using errcode = '55000';
  end if;
  if new.next_value < old.next_value then
    raise exception 'code counter % cannot go back from % to %', old.prefix, old.next_value, new.next_value using errcode = '55000';
  end if;
  return new;
end $$;
drop trigger if exists code_sequences_forward_only on code_sequences;
create trigger code_sequences_forward_only before update or delete on code_sequences
  for each row execute function code_sequences_forward_only();
