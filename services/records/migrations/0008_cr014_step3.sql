-- CR-014 step 3 (brief §14, §15.3, §8.4): completeness score, "Unknown, owner will not say" marks, two demand fields,
-- and the other names a phone was seen with. Expand only; every column has a default or is nullable.
alter table offers add column if not exists completeness smallint not null default 0 check (completeness between 0 and 10);
alter table offers add column if not exists unknown_fields text[] not null default '{}';
alter table demands add column if not exists completeness smallint not null default 0 check (completeness between 0 and 10);
alter table demands add column if not exists unknown_fields text[] not null default '{}';
alter table demands add column if not exists buyer_type text check (buyer_type in ('End user', 'Investor', 'Company'));
alter table demands add column if not exists financing text check (financing in ('Own funds', 'Home loan', 'Not known yet'));
-- P3: names and companies seen with the person's phone besides the person's own (PII: reveal rules as persons.name)
alter table persons add column if not exists aliases jsonb not null default '[]'::jsonb;
comment on column persons.aliases is 'PII: [{name?, company?, seenAt}] other names seen with this phone (CR-014 step 3, P3)';
