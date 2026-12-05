-- records CR-014 step 2 (expand only): where the side came from, tags, row flags, the Other opportunities scope and
-- every locality an ad names. Older code neither reads nor writes these columns.
alter table offers add column if not exists side_source text check (side_source in ('File', 'Rule', 'User'));
alter table offers add column if not exists tags text[] not null default '{}';
alter table offers add column if not exists row_flags text[] not null default '{}';
alter table offers add column if not exists in_scope boolean not null default true;
alter table demands add column if not exists side_source text check (side_source in ('File', 'Rule', 'User'));
alter table demands add column if not exists tags text[] not null default '{}';
alter table demands add column if not exists row_flags text[] not null default '{}';
alter table demands add column if not exists in_scope boolean not null default true;
alter table properties add column if not exists extra_localities text[] not null default '{}';
-- Inbox scope=other: rows marked Other opportunities (outside the launch area is served by *_outside)
create index if not exists offers_out_of_scope on offers (tenant_id, created_at desc, id desc) where in_scope = false;
create index if not exists demands_out_of_scope on demands (tenant_id, created_at desc, id desc) where in_scope = false;
