// DashboardReader: aggregates for the dashboards from the rollups, daily facts and small tables (LLD §4.8). Every
// query leads with tenant_id and is served by a tenant-first index; grouping columns come from constant allow-lists.
import { sql } from 'kysely';
import type { Kysely, RawBuilder } from 'kysely';
import type { DashboardReader, DimFilter } from '../application/ports.js';
import { istMidnight, addDays } from '../domain/dates.js';
import type { InsightDb } from './db.js';

const OFFER_DIM_COLUMNS: Record<keyof DimFilter, string | null> = {
  segment: 'segment',
  dealType: 'deal_type',
  market: 'market',
  propertyType: 'property_type_primary',
  micromarket: 'micromarket',
  ownerUserId: 'owner_user_id',
  saleMode: 'sale_mode',
  tenancyStatus: 'tenancy_status',
};
const DEMAND_DIM_COLUMNS: Record<keyof DimFilter, string | null> = {
  ...OFFER_DIM_COLUMNS,
  dealType: 'deal_type_primary',
  saleMode: null,
  tenancyStatus: null,
};
const FACT_DIM_COLUMNS: Record<keyof DimFilter, string | null> = {
  ...OFFER_DIM_COLUMNS,
  propertyType: null,
  saleMode: null,
  tenancyStatus: null,
};
const GROUPABLE = new Set([
  'segment',
  'deal_type',
  'deal_type_primary',
  'market',
  'property_type_primary',
  'micromarket',
  'life_stage',
  'commercial_status',
  'record_stage',
  'publication_level',
  'source_type',
  'sale_mode',
  'tenancy_status',
  'exit_type',
]);

function dimWhere(f: DimFilter, map: Record<keyof DimFilter, string | null>): RawBuilder<unknown> {
  const parts: RawBuilder<unknown>[] = [];
  for (const [k, v] of Object.entries(f) as [keyof DimFilter, string | undefined][]) {
    const c = map[k];
    if (v !== undefined && c) parts.push(sql`${sql.ref(c)} = ${v}`);
  }
  return parts.length ? sql` and ${sql.join(parts, sql` and `)}` : sql``;
}

function groupCols(by: readonly string[]) {
  for (const c of by) if (!GROUPABLE.has(c)) throw new Error(`not groupable: ${c}`);
  return by;
}

const num = (v: unknown) => Number(v ?? 0);

export function createDashboardReader(db: Kysely<InsightDb>): DashboardReader {
  const rollup = async (table: 'rm_offer_rollup' | 'rm_demand_rollup', tenantId: string, extra: RawBuilder<unknown>, by: readonly string[]) => {
    const cols = groupCols(by);
    const select = cols.length ? sql`${sql.join(cols.map((c) => sql.ref(c)))}, ` : sql``;
    const group = cols.length ? sql` group by ${sql.join(cols.map((c) => sql.ref(c)))}` : sql``;
    const r = await sql<Record<string, string | null> & { n: string }>`
      select ${select}coalesce(sum(n), 0)::bigint as n from ${sql.table(table)}
       where tenant_id = ${tenantId}${extra}${group}`.execute(db);
    return r.rows.map((row) => ({ ...row, n: num(row.n) })) as unknown as (Record<string, string | null> & { n: number })[];
  };
  const range = (column: string, from: string, to: string) =>
    sql`${sql.ref(column)} >= ${istMidnight(from)} and ${sql.ref(column)} < ${istMidnight(addDays(to, 1))}`;

  return {
    offerRollup: (tenantId, f, by, statuses) =>
      rollup(
        'rm_offer_rollup',
        tenantId,
        sql`${dimWhere(f, OFFER_DIM_COLUMNS)}${statuses ? sql` and commercial_status = any(${[...statuses]})` : sql``}`,
        by,
      ),
    demandRollup: (tenantId, f, by) =>
      rollup(
        'rm_demand_rollup',
        tenantId,
        sql` and exit_type is null and commercial_status is distinct from 'Closed'${dimWhere(f, DEMAND_DIM_COLUMNS)}`,
        by,
      ),
    async facts(tenantId, metrics, r, f, by) {
      const res = await sql<{ key: string | null; n: string }>`
        select ${sql.ref(by)} as key, sum(n)::bigint as n from rm_daily_fact
         where tenant_id = ${tenantId} and metric = any(${[...metrics]}) and day between ${r.from} and ${r.to}${dimWhere(f, FACT_DIM_COLUMNS)}
         group by 1 order by 2 desc limit 200`.execute(db);
      return res.rows.map((x) => ({ key: x.key, n: num(x.n) }));
    },
    async queueCounts(tenantId, userId) {
      const res = await sql<{ section: string; n: string }>`
        select e.key as section, sum((e.value)::bigint)::bigint as n
          from rm_queue_counts q, jsonb_each_text(q.counts) e
         where q.tenant_id = ${tenantId}${userId ? sql` and q.user_id = ${userId}` : sql``}
         group by e.key`.execute(db);
      return Object.fromEntries(res.rows.map((x) => [x.section, num(x.n)]));
    },
    async openSourcingRequests(tenantId) {
      const r = await sql<{ n: number }>`select count(*)::int as n from rm_sourcing_request
        where tenant_id = ${tenantId} and status = any(${['open', 'in_progress']})`.execute(db);
      return num(r.rows[0]?.n);
    },
    async siteVisitsScheduled(tenantId, r) {
      const res = await sql<{ n: number }>`select count(*)::int as n from rm_site_visit
        where tenant_id = ${tenantId} and ${range('scheduled_for', r.from, r.to)}`.execute(db);
      return num(res.rows[0]?.n);
    },
    async followUpsDue(tenantId, today, ownerUserId) {
      const res = await sql<{ n: number }>`select count(*)::int as n from rm_deal
        where tenant_id = ${tenantId} and status = 'open' and follow_up_date <= ${today}${ownerUserId ? sql` and owner_user_id = ${ownerUserId}` : sql``}`.execute(db);
      return num(res.rows[0]?.n);
    },
    async stock(tenantId) {
      const res = await sql<{ properties: number | null; projects: number }>`
        select (select property_count from rm_state where tenant_id = ${tenantId}) as properties,
               (select count(*)::int from rm_project where tenant_id = ${tenantId}) as projects`.execute(db);
      const row = res.rows[0];
      return { properties: row?.properties === null || row?.properties === undefined ? null : num(row.properties), projects: num(row?.projects) };
    },
    async deskItems(tenantId) {
      const res = await sql<{ record_scope: string | null; side: string | null; sector: string | null; participant_role: string | null; with_property: boolean; n: number }>`
        select record_scope, side, sector, participant_role, (linked_property_id is not null) as with_property, count(*)::int as n
          from rm_desk_item where tenant_id = ${tenantId} and status <> 'archived'
         group by 1, 2, 3, 4, 5 limit 1000`.execute(db);
      return res.rows.map((x) => ({ ...x, n: num(x.n) }));
    },
    async watchlist(tenantId, today, horizon) {
      const [by, soon, open] = await Promise.all([
        sql<{ key: string | null; n: number }>`select signal_type as key, count(*)::int as n from rm_watchlist_item
          where tenant_id = ${tenantId} group by 1 order by 2 desc limit 50`.execute(db),
        sql<{ n: number }>`select count(*)::int as n from rm_watchlist_item
          where tenant_id = ${tenantId} and task_open and deadline_date between ${today} and ${horizon}`.execute(db),
        sql<{ n: number }>`select count(*)::int as n from rm_watchlist_item where tenant_id = ${tenantId} and task_open`.execute(db),
      ]);
      return { bySignal: by.rows.map((x) => ({ key: x.key, n: num(x.n) })), deadlinesSoon: num(soon.rows[0]?.n), openTasks: num(open.rows[0]?.n) };
    },
    async uploads(tenantId, r) {
      const [bySource, reasons, repeats] = await Promise.all([
        sql<{ source: string | null; uploads: number; accepted: string; rejected: string; needs_review: string; last_started_at: Date | null }>`
          select source_type as source, count(*)::int as uploads, coalesce(sum(accepted), 0)::bigint as accepted,
                 coalesce(sum(rejected), 0)::bigint as rejected, coalesce(sum(needs_review), 0)::bigint as needs_review,
                 max(started_at) as last_started_at
            from rm_upload where tenant_id = ${tenantId} and ${range('started_at', r.from, r.to)}
           group by 1 order by 1 limit 50`.execute(db),
        sql<{ key: string; n: string }>`
          select e.key, sum((e.value)::bigint)::bigint as n
            from rm_upload u, jsonb_each_text(u.rejection_reasons) e
           where u.tenant_id = ${tenantId} and ${range('u.started_at', r.from, r.to)}
           group by 1 order by 2 desc limit 20`.execute(db),
        sql<{ n: string | null }>`
          select sum(s.count)::bigint as n from rm_upload u join rm_row_stat s on s.tenant_id = u.tenant_id and s.upload_id = u.id
           where u.tenant_id = ${tenantId} and ${range('u.started_at', r.from, r.to)} and s.possible_repeat`.execute(db),
      ]);
      return {
        bySource: bySource.rows.map((x) => ({
          source: x.source,
          uploads: num(x.uploads),
          accepted: num(x.accepted),
          rejected: num(x.rejected),
          needsReview: num(x.needs_review),
          lastStartedAt: x.last_started_at,
        })),
        rejectionReasons: reasons.rows.map((x) => ({ key: x.key, n: num(x.n) })),
        possibleRepeats: num(repeats.rows[0]?.n),
      };
    },
    async reviewOpenByReason(tenantId) {
      const r = await sql<{ key: string | null; n: number }>`select reason_code as key, count(*)::int as n from rm_review_item
        where tenant_id = ${tenantId} and status = 'open' group by 1 order by 2 desc limit 50`.execute(db);
      return r.rows.map((x) => ({ key: x.key, n: num(x.n) }));
    },
    async mergeCandidates(tenantId, r) {
      const res = await sql<{ key: string; n: number }>`select kind as key, count(*)::int as n from rm_merge_candidate
        where tenant_id = ${tenantId} and ${range('raised_at', r.from, r.to)} group by 1`.execute(db);
      return res.rows.map((x) => ({ key: x.key, n: num(x.n) }));
    },
    async calls(tenantId, r) {
      const res = await sql<{ total: number; confirming: number }>`
        select count(*)::int as total, (count(*) filter (where outcome = any(${['confirmed', 'price_changed']})))::int as confirming
          from rm_call where tenant_id = ${tenantId} and ${range('occurred_at', r.from, r.to)}`.execute(db);
      return { total: num(res.rows[0]?.total), confirming: num(res.rows[0]?.confirming) };
    },
    async matchesIn(tenantId, r) {
      const res = await sql<{ suggested: number; confirmed: number }>`
        select (count(*) filter (where ${range('suggested_at', r.from, r.to)}))::int as suggested,
               (count(*) filter (where ${range('confirmed_at', r.from, r.to)}))::int as confirmed
          from rm_match where tenant_id = ${tenantId}`.execute(db);
      return { suggested: num(res.rows[0]?.suggested), confirmed: num(res.rows[0]?.confirmed) };
    },
    async proposalsSent(tenantId, r) {
      const res = await sql<{ n: number }>`select count(*)::int as n from rm_proposal
        where tenant_id = ${tenantId} and sent_at is not null and ${range('sent_at', r.from, r.to)}`.execute(db);
      return num(res.rows[0]?.n);
    },
    async visitsDone(tenantId, r) {
      const res = await sql<{ n: number }>`select count(*)::int as n from rm_site_visit
        where tenant_id = ${tenantId} and completed_at is not null and ${range('completed_at', r.from, r.to)}`.execute(db);
      return num(res.rows[0]?.n);
    },
    async visitsPlanned(tenantId, r) {
      const res = await sql<{ n: number }>`select count(*)::int as n from rm_site_visit
        where tenant_id = ${tenantId} and completed_at is null and ${range('scheduled_for', r.from, r.to)}`.execute(db);
      return num(res.rows[0]?.n);
    },
    async dealsInProcess(tenantId) {
      const res = await sql<{ open: number; overdue: number }>`
        select count(*)::int as open, (count(*) filter (where overdue))::int as overdue
          from rm_deal where tenant_id = ${tenantId} and status = 'open'`.execute(db);
      return { open: num(res.rows[0]?.open), overdue: num(res.rows[0]?.overdue) };
    },
    async dealsClosed(tenantId, r) {
      const res = await sql<{ n: number; value: string | null }>`
        select count(*)::int as n, coalesce(sum(closing_price_inr), 0)::bigint as value
          from rm_deal where tenant_id = ${tenantId} and status = 'closed' and closed_at is not null and ${range('closed_at', r.from, r.to)}`.execute(db);
      return { n: num(res.rows[0]?.n), valueInr: num(res.rows[0]?.value) };
    },
    async enquiriesReceived(tenantId, r) {
      const res = await sql<{ n: number }>`select count(*)::int as n from rm_enquiry
        where tenant_id = ${tenantId} and ${range('received_at', r.from, r.to)}`.execute(db);
      return num(res.rows[0]?.n);
    },
    async enquiriesWaiting(tenantId) {
      const res = await sql<{ offers: number; oldest: Date | null }>`
        select count(distinct e.offer_id)::int as offers, min(e.received_at) as oldest
          from rm_enquiry e join rm_offer o on o.tenant_id = e.tenant_id and o.id = e.offer_id and o.publication_level = any(${['Anonymous', 'Public']})
         where e.tenant_id = ${tenantId}
           and not exists (select 1 from rm_call c where c.tenant_id = e.tenant_id and c.subject_id = e.offer_id and c.occurred_at > e.received_at)`.execute(db);
      return { offers: num(res.rows[0]?.offers), oldest: res.rows[0]?.oldest ?? null };
    },
    async funnel(tenantId) {
      const res = await sql<Record<string, number>>`
        select
          (select count(*)::int from rm_demand where tenant_id = ${tenantId} and merged_into_id is null and void_reason is null) as records,
          (select count(distinct d.id)::int from rm_demand d where d.tenant_id = ${tenantId} and d.merged_into_id is null and d.void_reason is null
             and exists (select 1 from rm_call c where c.tenant_id = d.tenant_id and c.subject_id = d.id)) as called,
          (select count(*)::int from rm_demand where tenant_id = ${tenantId} and merged_into_id is null and void_reason is null and match_confirmed_count > 0) as matched,
          (select count(distinct demand_id)::int from rm_proposal where tenant_id = ${tenantId} and sent_at is not null) as proposal,
          (select count(distinct demand_id)::int from rm_site_visit where tenant_id = ${tenantId} and completed_at is not null) as site_visit,
          (select count(distinct demand_id)::int from rm_deal where tenant_id = ${tenantId} and status = 'open') as in_process,
          (select count(distinct demand_id)::int from rm_deal where tenant_id = ${tenantId} and status = 'closed') as closed`.execute(db);
      const x = res.rows[0] ?? {};
      return { records: num(x['records']), called: num(x['called']), matched: num(x['matched']), proposal: num(x['proposal']), siteVisit: num(x['site_visit']), inProcess: num(x['in_process']), closed: num(x['closed']) };
    },
    async completeness(tenantId, r) {
      const res = await sql<{ supply_pct: string | null; demand_pct: string | null; avg_called: string | null }>`
        select
          (select round(100.0 * count(*) filter (where completeness >= 8) / nullif(count(*), 0), 1) from rm_offer
            where tenant_id = ${tenantId} and completeness is not null and merged_into_id is null and void_reason is null and commercial_status = any(${['Available', 'Upcoming', 'Matched']})) as supply_pct,
          (select round(100.0 * count(*) filter (where completeness >= 8) / nullif(count(*), 0), 1) from rm_demand
            where tenant_id = ${tenantId} and completeness is not null and merged_into_id is null and void_reason is null and exit_type is null) as demand_pct,
          (select round(avg(x.completeness), 1) from (
              select o.completeness from rm_offer o where o.tenant_id = ${tenantId} and o.completeness is not null
                and exists (select 1 from rm_call c where c.tenant_id = o.tenant_id and c.subject_id = o.id and ${range('c.occurred_at', r.from, r.to)})
              union all
              select d.completeness from rm_demand d where d.tenant_id = ${tenantId} and d.completeness is not null
                and exists (select 1 from rm_call c where c.tenant_id = d.tenant_id and c.subject_id = d.id and ${range('c.occurred_at', r.from, r.to)})) x) as avg_called`.execute(db);
      const x = res.rows[0];
      const f = (v: string | null | undefined) => (v === null || v === undefined ? null : Number(v));
      return { supplyPct: f(x?.supply_pct), demandPct: f(x?.demand_pct), avgCalled: f(x?.avg_called) };
    },
    async sourceQuality(tenantId) {
      const res = await sql<{ source: string; rows_uploaded: string | null; ready: string | null; with_enquiry: string | null; reached: string | null }>`
        select coalesce(s.source, o.source) as source, s.rows_uploaded, o.ready, o.with_enquiry, o.reached
          from (select source_name as source, sum(count)::bigint as rows_uploaded from rm_row_stat
                 where tenant_id = ${tenantId} and source_name is not null group by 1) s
          full join (select source_name as source,
                       (count(*) filter (where listable and publication_level = 'Private'))::bigint as ready,
                       (count(*) filter (where enquiry_count > 0))::bigint as with_enquiry,
                       (count(*) filter (where exists (select 1 from rm_call c where c.tenant_id = x.tenant_id and c.subject_id = x.id)))::bigint as reached
                       from rm_offer x where tenant_id = ${tenantId} and source_name is not null and merged_into_id is null group by 1) o
            on o.source = s.source
         order by coalesce(s.rows_uploaded, 0) desc, 1 limit 50`.execute(db);
      return res.rows.map((x) => ({ source: x.source, rowsUploaded: num(x.rows_uploaded), readyToList: num(x.ready), withEnquiry: num(x.with_enquiry), reachedCall: num(x.reached) }));
    },
    async sideDefaulted(tenantId, r) {
      const res = await sql<{ key: string | null; n: string }>`
        select coalesce(u.code, s.upload_id::text) as key, sum(s.count)::bigint as n
          from rm_upload u join rm_row_stat s on s.tenant_id = u.tenant_id and s.upload_id = u.id
         where u.tenant_id = ${tenantId} and ${range('u.started_at', r.from, r.to)} and s.review_reason_code = 'side_defaulted'
         group by 1 order by 2 desc limit 20`.execute(db);
      return res.rows.map((x) => ({ key: x.key, n: num(x.n) }));
    },
  };
}
