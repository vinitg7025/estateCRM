// Inbox read side (CR-014 step 1, records LLD §4.20): one list over offers and demands, built from records' own tables
// and the Inbox projection (inbox_signals, inbox_matches). Every statement is tenant-filtered; pages are bounded
// (≤ 1,000 rows on export, 100 otherwise). Sorting is over computed columns, so the opaque cursor carries an offset.
import { sql } from 'kysely';
import type { Kysely, RawBuilder, Transaction } from 'kysely';
import type { InboxContactRow, InboxFilter, InboxQueryRow, InboxSort, InboxTileCounts } from '../../application/inbox-model.js';
import { SCHEMA } from '../../config.js';
import type { RecordsDb } from './schema.js';

type Db = Transaction<RecordsDb> | Kysely<RecordsDb>;
const T = (name: string) => sql.table(`${SCHEMA}.${name}`);

/** Rows of every active (or not relevant) offer and demand with the fields the Inbox shows and filters on. */
function base(t: string, now: Date): RawBuilder<unknown> {
  return sql`
    with b as (
      select 'offer'::text as subject_type, o.id, o.code, o.created_at, o.status, o.void_reason,
        o.needs_review, o.review_reason, o.review_reason_code, p.segment, array[o.deal_type]::text[] as deal_types, o.market,
        p.property_types, array_remove(array[p.locality], null)::text[] || p.extra_localities as localities, p.bhk_min, p.bhk_max,
        p.area_sqft_min, p.area_sqft_max, p.area_basis,
        case when o.deal_type = 'Lease' then 'rent' else 'sale' end as price_kind,
        case when o.deal_type = 'Lease' then o.rent_monthly_inr_min else o.sale_price_inr_min end as price_min,
        case when o.deal_type = 'Lease' then o.rent_monthly_inr_max else o.sale_price_inr_max end as price_max,
        o.price_text, o.record_stage, o.publication_level, (p.outside_launch_area or not o.in_scope) as outside, o.source_ad_id, o.times_seen,
        coalesce(o.last_seen_at::date, o.first_seen_date) as seen_on, p.building_name as project_name,
        o.tags, o.row_flags, p.city as region, null::text as business, o.completeness, o.listable, o.list_block_reason,
        (select rp.person_id from ${T('record_parties')} rp
          where rp.tenant_id = o.tenant_id and rp.subject_type = 'property' and rp.subject_id = o.property_id
          order by rp.created_at, rp.id limit 1) as person_id
      from ${T('offers')} o join ${T('properties')} p on p.id = o.property_id and p.tenant_id = o.tenant_id
      where o.tenant_id = ${t} and (o.status = 'active' or (o.status = 'voided' and o.void_reason = 'not_relevant'))
      union all
      select 'demand'::text, d.id, d.code, d.created_at, d.status, d.void_reason,
        d.needs_review, d.review_reason, d.review_reason_code, d.segment, d.deal_types, d.market,
        d.property_types, d.localities, d.bhk_min, d.bhk_max,
        d.area_sqft_min, d.area_sqft_max, d.area_basis,
        case when d.budget_inr_min is null and d.budget_inr_max is null
             and (d.rent_monthly_inr_min is not null or d.rent_monthly_inr_max is not null) then 'budget_rent' else 'budget' end,
        coalesce(d.budget_inr_min, d.rent_monthly_inr_min), coalesce(d.budget_inr_max, d.rent_monthly_inr_max),
        null::text, d.record_stage, d.publication_level, (d.outside_launch_area or not d.in_scope), d.source_ad_id, d.touch_count,
        d.last_seen_at::date, null::text,
        d.tags, d.row_flags, null::text, null::text, d.completeness, null::boolean, null::text,
        coalesce(d.person_id, (select rp.person_id from ${T('record_parties')} rp
          where rp.tenant_id = d.tenant_id and rp.subject_type = 'demand' and rp.subject_id = d.id
          order by rp.created_at, rp.id limit 1))
      from ${T('demands')} d
      where d.tenant_id = ${t} and (d.status = 'active' or (d.status = 'voided' and d.void_reason = 'not_relevant'))
    ),
    x as (
      select b.*,
        case when b.status = 'voided' then 'NotRelevant'
             when b.needs_review and b.review_reason_code in ('side_defaulted', 'side_unclear') then 'Unsure'
             when b.subject_type = 'offer' then 'Supply' else 'Demand' end as side,
        per.name as person_name, per.name_initials, per.company_name, per.party_type,
        sa.source_name, sa.source_date,
        sig.last_call_at,
        (select max(e.received_at) from ${T('enquiries')} e
          where e.tenant_id = ${t} and (e.offer_id = b.id or e.demand_id = b.id)) as last_enquiry_at,
        (case when b.subject_type = 'offer'
          then (select count(*) from ${T('inbox_matches')} m where m.tenant_id = ${t} and m.status = 'open' and b.id = any (m.offer_ids))
          else (select count(*) from ${T('inbox_matches')} m where m.tenant_id = ${t} and m.status = 'open' and m.demand_id = b.id) end)::int
          as match_count,
        (case when b.subject_type = 'offer'
          then (select max(m.suggested_at) from ${T('inbox_matches')} m where m.tenant_id = ${t} and m.status = 'open' and b.id = any (m.offer_ids))
          else (select max(m.suggested_at) from ${T('inbox_matches')} m where m.tenant_id = ${t} and m.status = 'open' and m.demand_id = b.id) end)
          as last_match_at,
        (b.person_id is not null and (
          exists (select 1 from ${T('person_phones')} pp where pp.tenant_id = ${t} and pp.person_id = b.person_id)
          or exists (select 1 from ${T('person_emails')} pe where pe.tenant_id = ${t} and pe.person_id = b.person_id))) as has_contact,
        (b.person_id is not null and
          exists (select 1 from ${T('person_phones')} pp where pp.tenant_id = ${t} and pp.person_id = b.person_id)) as has_phone,
        b.created_at >= (date_trunc('day', ${now}::timestamptz at time zone 'Asia/Kolkata') at time zone 'Asia/Kolkata') as today
      from b
      left join ${T('persons')} per on per.id = b.person_id and per.tenant_id = ${t}
      left join ${T('source_ads')} sa on sa.id = b.source_ad_id and sa.tenant_id = ${t}
      left join ${T('inbox_signals')} sig on sig.id = b.id and sig.tenant_id = ${t}
    ),
    r as (
      select x.*,
        (x.publication_level in ('Anonymous', 'Public') and x.last_enquiry_at is not null
          and (x.last_call_at is null or x.last_call_at < x.last_enquiry_at)) as enquiry_waiting,
        (x.last_match_at is not null and x.last_match_at > ${new Date(now.getTime() - 7 * 86_400_000)}
          and (x.last_call_at is null or x.last_call_at < x.last_match_at)) as has_new_match,
        -- CR-014 step 4 (T30): listings' answer to rules L1 to L9, for supply not listed yet
        (x.side = 'Supply' and x.publication_level = 'Private' and coalesce(x.listable, false)) as ready_to_list,
        -- CR-014 step 6 (brief 15.4): the five Review groups, most useful first
        case when x.side = 'NotRelevant' then null
             when exists (select 1 from ${T('merge_candidates')} mc
                    where mc.tenant_id = ${t} and mc.status = 'open' and mc.aggregate_type = x.subject_type and (mc.left_id = x.id or mc.right_id = x.id))
                  and (x.publication_level in ('Anonymous', 'Public')
                    or exists (select 1 from ${T('merge_candidates')} mc join ${T('offers')} o2 on o2.tenant_id = mc.tenant_id
                         and o2.id = (case when mc.left_id = x.id then mc.right_id else mc.left_id end)
                         where mc.tenant_id = ${t} and mc.status = 'open' and mc.aggregate_type = 'offer' and x.subject_type = 'offer'
                           and (mc.left_id = x.id or mc.right_id = x.id) and o2.publication_level in ('Anonymous', 'Public'))) then 1
             when x.side = 'Unsure' and x.has_phone and (x.price_min is not null or x.price_max is not null) then 2
             when exists (select 1 from ${T('merge_candidates')} mc
                    where mc.tenant_id = ${t} and mc.status = 'open' and mc.aggregate_type = x.subject_type and (mc.left_id = x.id or mc.right_id = x.id)) then 3
             when x.side = 'Unsure' then 4
             when x.needs_review and x.review_reason_code = 'contact_in_text' then 5
             else null end as review_group,
        case when x.side = 'NotRelevant' then 'Not relevant'
             when x.publication_level = 'Public' then 'Listed with details'
             when x.publication_level = 'Anonymous' then 'Listed anonymous'
             when x.record_stage in ('Verified', 'Qualified') then 'Verified'
             when x.record_stage = 'Contacted' or x.last_call_at is not null then 'Called'
             else 'New' end as state
      from x
    )`;
}

function where(f: InboxFilter): RawBuilder<unknown> {
  const c: RawBuilder<unknown>[] = [sql`true`];
  if (f.ids?.length) c.push(sql`r.id = any (${f.ids}::uuid[])`);
  if (!f.includeNotRelevant && !f.ids?.length) c.push(sql`r.side <> 'NotRelevant'`);
  if (f.side?.length) c.push(sql`r.side = any (${f.side}::text[])`);
  if (f.locality?.length) c.push(sql`exists (select 1 from unnest(r.localities) l where lower(l) = any (${f.locality.map((l) => l.toLowerCase())}::text[]))`);
  if (f.segment?.length) c.push(sql`r.segment = any (${f.segment}::text[])`);
  if (f.deal === 'Resale') c.push(sql`'Sale' = any (r.deal_types) and coalesce(r.market, '') <> 'Primary'`);
  if (f.deal === 'Lease') c.push(sql`'Lease' = any (r.deal_types)`);
  if (f.deal === 'NewProject') c.push(sql`r.market = 'Primary'`);
  if (f.ownerOnly) c.push(sql`r.party_type = 'Owner'`);
  if (f.readyToList) c.push(sql`r.ready_to_list`);
  if (f.todaysFile) c.push(sql`r.today`);
  if (f.hasPhone) c.push(sql`r.has_phone`);
  if (f.priceMissing) c.push(sql`r.price_min is null and r.price_max is null`);
  if (f.scope === 'mumbai') c.push(sql`not r.outside`);
  if (f.scope === 'other') c.push(sql`r.outside`);
  if (f.tile === 'newToday') c.push(sql`r.today`);
  if (f.tile === 'readyToList') c.push(sql`r.ready_to_list`);
  if (f.tile === 'needsSide') c.push(sql`r.side = 'Unsure'`);
  if (f.tile === 'enquiriesToCall') c.push(sql`r.enquiry_waiting`);
  if (f.review) c.push(sql`r.review_group is not null`);
  if (f.q) {
    const like = `%${f.q.replace(/[\\%_]/g, (m) => `\\${m}`)}%`;
    const digits = f.q.replace(/\D/g, '');
    const parts: RawBuilder<unknown>[] = [
      sql`exists (select 1 from unnest(r.localities) l where l ilike ${like})`,
      sql`r.person_name ilike ${like}`,
      sql`r.company_name ilike ${like}`,
      sql`r.project_name ilike ${like}`,
      sql`r.code ilike ${like}`,
      sql`exists (select 1 from ${T('source_ads')} sa2 where sa2.id = r.source_ad_id and sa2.raw_text ilike ${like})`,
    ];
    if (digits.length >= 4)
      parts.push(sql`exists (select 1 from ${T('person_phones')} pp where pp.person_id = r.person_id and pp.phone_e164 like ${`%${digits}%`})`);
    c.push(sql`(${sql.join(parts, sql` or `)})`);
  }
  return sql.join(c, sql` and `);
}

const SORTS: Record<string, string> = {
  side: 'r.side',
  type: 'r.segment, r.deal_types[1], r.market',
  locality: 'r.localities[1]',
  config: 'r.bhk_min, r.property_types[1]',
  area: 'r.area_sqft_min',
  price: 'coalesce(r.price_min, r.price_max)',
  advertiser: 'coalesce(r.person_name, r.company_name)',
  seenIn: 'r.seen_on',
  matches: 'r.match_count',
  state: 'r.state',
};

function orderBy(sort: InboxSort): RawBuilder<unknown> {
  if (sort === 'review') return sql.raw('r.review_group asc nulls last, r.created_at desc, r.id desc');
  if (sort === 'default')
    return sql.raw(`case when r.side = 'NotRelevant' then 6 when r.enquiry_waiting then 1 when r.has_new_match then 2
      when r.today and r.ready_to_list then 3 when r.today then 4 else 5 end, r.created_at desc, r.id desc`);
  const desc = sort.startsWith('-');
  const cols = SORTS[desc ? sort.slice(1) : sort] ?? 'r.created_at';
  const dir = desc ? 'desc nulls last' : 'asc nulls last';
  return sql.raw(`${cols.split(', ').map((col) => `${col} ${dir}`).join(', ')}, r.created_at desc, r.id desc`);
}

export async function listInbox(
  db: Db,
  tenantId: string,
  now: Date,
  filter: InboxFilter,
  sort: InboxSort,
  page: { offset: number; limit: number },
): Promise<{ rows: InboxQueryRow[]; total: number }> {
  const r = await sql<InboxQueryRow & { total: string | number }>`
    ${base(tenantId, now)}
    select r.subject_type, r.id, r.code, r.created_at, r.side, r.segment, r.deal_types, r.market, r.property_types,
      r.localities, r.bhk_min, r.bhk_max, r.area_sqft_min, r.area_sqft_max, r.area_basis, r.price_kind, r.price_min, r.price_max,
      r.price_text, r.person_id, r.person_name, r.name_initials, r.company_name, r.party_type, r.source_name, r.source_date,
      r.seen_on, r.times_seen, r.match_count, r.has_new_match, r.state, r.review_reason, r.review_reason_code, r.needs_review,
      r.ready_to_list, r.enquiry_waiting, r.has_contact, r.today, r.outside, r.tags, r.row_flags, r.region, r.business, r.completeness, r.list_block_reason, r.review_group,
      count(*) over () as total
    from r where ${where(filter)}
    order by ${orderBy(sort)}
    offset ${page.offset} limit ${page.limit}`.execute(db);
  const total = r.rows.length ? Number(r.rows[0]!.total) : 0;
  return {
    rows: r.rows.map((row) => {
      const { total: _total, ...rest } = row;
      void _total;
      return rest as InboxQueryRow;
    }),
    total,
  };
}

export async function inboxTiles(db: Db, tenantId: string, now: Date, matchesSeenAt: Date): Promise<InboxTileCounts> {
  const r = await sql<Record<string, string | number>>`
    ${base(tenantId, now)}
    select
      count(*) filter (where r.today) as new_today,
      count(*) filter (where r.today and r.subject_type = 'offer') as new_supply,
      count(*) filter (where r.today and r.subject_type = 'demand') as new_demand,
      count(*) filter (where r.ready_to_list) as ready_to_list,
      count(*) filter (where r.side = 'Unsure') as needs_side,
      count(*) filter (where r.side = 'Unsure' and r.today) as needs_side_today,
      count(*) filter (where r.enquiry_waiting) as enquiries_to_call
    from r where r.side <> 'NotRelevant' and not r.outside`.execute(db);
  const m = await sql<{ n: string | number }>`
    select count(*) as n from ${T('inbox_matches')} m
    where m.tenant_id = ${tenantId} and m.status = 'open' and m.suggested_at > ${matchesSeenAt}`.execute(db);
  const row = r.rows[0] ?? {};
  const n = (k: string) => Number(row[k] ?? 0);
  return {
    newToday: n('new_today'),
    newSupply: n('new_supply'),
    newDemand: n('new_demand'),
    readyToList: n('ready_to_list'),
    needsSide: n('needs_side'),
    needsSideToday: n('needs_side_today'),
    enquiriesToCall: n('enquiries_to_call'),
    newMatches: Number(m.rows[0]?.n ?? 0),
  };
}

/** Contacts of the given people and the number of other active records sharing any of their phones. */
export async function inboxContacts(db: Db, tenantId: string, personIds: readonly string[]): Promise<InboxContactRow[]> {
  if (!personIds.length) return [];
  const ids = [...new Set(personIds)];
  const r = await sql<InboxContactRow>`
    select p.id as person_id,
      coalesce((select array_agg(pp.phone_e164 order by pp.is_primary desc, pp.created_at) from ${T('person_phones')} pp
        where pp.tenant_id = ${tenantId} and pp.person_id = p.id and pp.kind = 'phone'), '{}') as phones,
      (select pp.phone_e164 from ${T('person_phones')} pp
        where pp.tenant_id = ${tenantId} and pp.person_id = p.id and pp.kind = 'whatsapp' order by pp.created_at limit 1) as whatsapp,
      coalesce((select array_agg(pe.email order by pe.created_at) from ${T('person_emails')} pe
        where pe.tenant_id = ${tenantId} and pe.person_id = p.id), '{}') as emails,
      (with same as (
         select distinct o.person_id from ${T('person_phones')} mine
         join ${T('person_phones')} o on o.tenant_id = mine.tenant_id and o.phone_hash = mine.phone_hash
         where mine.tenant_id = ${tenantId} and mine.person_id = p.id)
       select
         (select count(distinct off.id) from ${T('record_parties')} rp
            join ${T('offers')} off on off.tenant_id = rp.tenant_id and off.property_id = rp.subject_id and off.status = 'active'
            where rp.tenant_id = ${tenantId} and rp.subject_type = 'property' and rp.person_id in (select person_id from same))
       + (select count(*) from ${T('demands')} d
            where d.tenant_id = ${tenantId} and d.status = 'active' and d.person_id in (select person_id from same))
      )::int as linked_records
    from ${T('persons')} p where p.tenant_id = ${tenantId} and p.id = any (${ids}::uuid[])`.execute(db);
  return r.rows;
}
