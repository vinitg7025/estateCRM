-- CR-014 step 6 (brief §10.3, §15.4): the match projection keeps what the Matches table shows; Review gets a code for
-- "contact detail found in text". Expand only.
alter table inbox_matches add column if not exists code text;
alter table inbox_matches add column if not exists score smallint;
alter table inbox_matches add column if not exists match_status text not null default 'Suggested' check (match_status in ('Suggested', 'Confirmed'));
alter table inbox_matches add column if not exists flags text[] not null default '{}';
alter table inbox_matches add column if not exists is_bundle boolean not null default false;
-- GET /v1/match-list: best score first among open matches
create index if not exists inbox_matches_score on inbox_matches (tenant_id, score desc, id) where status = 'open';
