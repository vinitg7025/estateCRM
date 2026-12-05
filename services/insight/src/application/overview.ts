// The Overview dashboard (CR-014 step 6, brief §12): four blocks on one page (Stock, Listings, Pipeline, Data health)
// with a period switch, the change against the previous period on every period tile, a funnel strip and Source
// quality. Every number is one aggregate over a read model table (never a base-table scan); results are memoised
// for 30 s per (tenant, period). Freshness is how far the read model is behind (brief 12.3, B9).
import { istDay, previousRange, resolvePeriod } from '../domain/dates.js';
import type { DayRange } from '../domain/dates.js';
import {
  LIFE_ORDER,
  breakdownTile,
  classificationGrid,
  drill,
  valueTile,
} from '../domain/dashboards/definitions.js';
import type { GridTile, Tile } from '../domain/dashboards/definitions.js';
import { ACTIVE_OFFER_STATUSES } from '../domain/plans/catalogue.js';
import type { PlanFilter } from '../domain/plans/types.js';
import type { DashboardDeps } from './dashboards.js';

export type OverviewPeriod = 'today' | 'this_week' | 'this_month';

type AnyTile = Tile | GridTile;
export interface OverviewBlock {
  blockId: 'stock' | 'listings' | 'pipeline' | 'data_health';
  title: string;
  dataAsOf: string;
  stale: boolean;
  sections: { sectionId: string; title: string; tiles: AnyTile[] }[];
}
export interface Overview {
  period: OverviewPeriod;
  generatedAt: string;
  blocks: OverviewBlock[];
  funnel: { stage: 'records' | 'called' | 'matched' | 'proposal' | 'site_visit' | 'in_process' | 'closed'; label: string; count: number }[];
  sourceQuality: { source: string; rowsUploaded: number; readyToList: number; withEnquiry: number; reachedCall: number }[];
}

export const STALE_AFTER_MS = 3_600_000;
const MEMO_MS = 30_000;
const memo = new Map<string, { at: number; value: Overview }>();

/** A tile of a period figure with its previous value and the change (brief 12.2). */
export function periodTile(
  tileId: string,
  title: string,
  value: number | null,
  previous: number | null,
  extra: Partial<Tile> = {},
): Tile {
  const change = value !== null && previous !== null ? Math.round((value - previous) * 10) / 10 : null;
  return { tileId, title, value, unit: 'count', previousValue: previous, changeVsPrevious: change, ...extra };
}

const pct = (part: number, whole: number): number | null => (whole > 0 ? Math.round((part / whole) * 1000) / 10 : null);
const sum = (rows: { n: number }[]) => rows.reduce((s, r) => s + r.n, 0);
const SEGMENTS = ['Residential', 'Commercial', 'Industrial', 'Land'];
const eq = (field: string, value: unknown): PlanFilter => ({ field, op: 'eq', value });

export async function getOverview(deps: DashboardDeps, tenantId: string, period: OverviewPeriod): Promise<Overview> {
  const now = deps.clock.now();
  const nowMs = now.getTime();
  const key = `${tenantId}|${period}`;
  const hit = memo.get(key);
  if (hit && nowMs - hit.at < MEMO_MS && hit.at <= nowMs) return hit.value;

  const r = deps.reader;
  const t = tenantId;
  const range = resolvePeriod(period, now) as DayRange;
  const prev = previousRange(period, range);
  const today = istDay(now);
  const week = resolvePeriod('this_week', now) as DayRange;
  const everSince: DayRange = { from: '2000-01-01', to: today };
  const active = [...ACTIVE_OFFER_STATUSES];
  const activeFilter: PlanFilter = { field: 'commercial_status', op: 'in', value: active };

  const [
    supplySeg, demandSeg, supplyGrid, demandGrid, supplyLife, demandLife, desk,
    publication, stages, enqNow, enqPrev, waiting, takedownNow, takedownPrev,
    callsNow, callsPrev, matchNow, matchPrev, proposalsNow, proposalsPrev, doneNow, donePrev, planned, process, closedNow, closedPrev, funnel,
    upNow, upPrev, upEver, mergedNow, mergedPrev, completeness, quality, asOf,
  ] = await Promise.all([
    r.offerRollup(t, {}, ['segment'], active),
    r.demandRollup(t, {}, ['segment']),
    r.offerRollup(t, {}, ['segment', 'deal_type', 'market'], active),
    r.demandRollup(t, {}, ['segment', 'deal_type_primary', 'market']),
    r.offerRollup(t, {}, ['life_stage'], active),
    r.demandRollup(t, {}, ['life_stage']),
    r.deskItems(t),
    r.offerRollup(t, {}, ['publication_level'], active),
    r.offerRollup(t, {}, ['publication_level', 'record_stage'], active),
    r.enquiriesReceived(t, range),
    r.enquiriesReceived(t, prev),
    r.enquiriesWaiting(t),
    r.facts(t, ['offer_taken_down'], range, {}, 'reason'),
    r.facts(t, ['offer_taken_down'], prev, {}, 'reason'),
    r.calls(t, range),
    r.calls(t, prev),
    r.matchesIn(t, range),
    r.matchesIn(t, prev),
    r.proposalsSent(t, range),
    r.proposalsSent(t, prev),
    r.visitsDone(t, range),
    r.visitsDone(t, prev),
    r.visitsPlanned(t, week),
    r.dealsInProcess(t),
    r.dealsClosed(t, range),
    r.dealsClosed(t, prev),
    r.funnel(t),
    r.uploads(t, range),
    r.uploads(t, prev),
    r.uploads(t, everSince),
    r.facts(t, ['records_merged'], range, {}, 'reason'),
    r.facts(t, ['records_merged'], prev, {}, 'reason'),
    r.completeness(t, week),
    r.sourceQuality(t),
    deps.info.dataAsOf(t),
  ]);

  const asOfDate = asOf ?? now;
  const stale = nowMs - asOfDate.getTime() > STALE_AFTER_MS;
  const block = (blockId: OverviewBlock['blockId'], title: string, sections: OverviewBlock['sections']): OverviewBlock => ({
    blockId,
    title,
    dataAsOf: asOfDate.toISOString(),
    stale,
    sections,
  });
  const bySegment = (rows: ({ segment?: string | null } & { n: number })[]) =>
    rows.map((x) => ({ key: x.segment ?? null, n: x.n }));
  const upSum = (u: typeof upNow, k: 'uploads' | 'accepted' | 'rejected' | 'needsReview') => u.bySource.reduce((s, x) => s + x[k], 0);

  // ---------------------------------------------------------------- Block 1: Stock (always the current total)
  const stock = block('stock', 'Stock', [
    {
      sectionId: 'stock_records',
      title: 'Records in the Mumbai scope',
      tiles: [
        breakdownTile('supply_records', 'Supply records', bySegment(supplySeg as never), {
          order: SEGMENTS,
          drillAll: drill('list_offers', [activeFilter]),
          drill: (s) => drill('list_offers', [activeFilter, eq('segment', s)]),
        }),
        breakdownTile('demand_records', 'Demand records', bySegment(demandSeg as never), {
          order: SEGMENTS,
          drillAll: drill('list_demands', []),
          drill: (s) => drill('list_demands', [eq('segment', s)]),
        }),
        valueTile('other_opportunities', 'Other opportunities', sum(desk), 'count'),
      ].map((x) => (x.tileId === 'other_opportunities' ? { ...x, link: 'other-opportunities' as const } : x)),
    },
    {
      sectionId: 'stock_by_deal_type',
      title: 'Records by deal type',
      tiles: [
        classificationGrid(
          'supply_deal_grid',
          'Supply by segment and deal type',
          'Supply',
          supplyGrid.map((x) => ({ segment: x['segment'] ?? null, deal_type: x['deal_type'] ?? null, market: x['market'] ?? null, n: x.n })),
          (segment, dealType) => drill('list_offers', [activeFilter, eq('segment', segment), eq('deal_type', dealType)]),
        ),
        classificationGrid(
          'demand_deal_grid',
          'Demand by segment and deal type',
          'Demand',
          demandGrid.map((x) => ({ segment: x['segment'] ?? null, deal_type: x['deal_type_primary'] ?? null, market: x['market'] ?? null, n: x.n })),
          (segment, dealType) => drill('list_demands', [eq('segment', segment), eq('deal_type', dealType)]),
        ),
      ],
    },
    {
      sectionId: 'stock_life_curve',
      title: 'Life curve',
      tiles: [
        breakdownTile('supply_life_curve', 'Supply by life stage', supplyLife.map((x) => ({ key: x['life_stage'] ?? null, n: x.n })), {
          order: LIFE_ORDER,
          drill: (s) => drill('list_offers', [activeFilter, eq('life_stage', s)]),
        }),
        breakdownTile('demand_life_curve', 'Demand by life stage', demandLife.map((x) => ({ key: x['life_stage'] ?? null, n: x.n })), {
          order: LIFE_ORDER,
          drill: (s) => drill('list_demands', [eq('life_stage', s)]),
        }),
      ],
    },
  ]);

  // ---------------------------------------------------------------- Block 2: Listings
  const level = (l: string) => publication.find((p) => p['publication_level'] === l)?.n ?? 0;
  const live = level('Anonymous') + level('Public');
  const isLive = (x: Record<string, string | null>) => x['publication_level'] === 'Anonymous' || x['publication_level'] === 'Public';
  const verified = stages.filter((x) => isLive(x) && (x['record_stage'] === 'Verified' || x['record_stage'] === 'Qualified')).reduce((s, x) => s + x.n, 0);
  const oldestH = waiting.oldest ? Math.max(0, Math.round((nowMs - waiting.oldest.getTime()) / 3_600_000)) : null;
  const listings = block('listings', 'Listings', [
    {
      sectionId: 'listings_live',
      title: 'On the website',
      tiles: [
        {
          ...valueTile('live_on_website', 'Live on website', live, 'count'),
          breakdown: [
            { key: 'Anonymous', label: 'Anonymous', value: level('Anonymous') },
            { key: 'Public', label: 'With details', value: level('Public') },
          ],
          link: 'listings',
        },
        { ...valueTile('verified_share', 'Verified share of live listings', pct(verified, live), 'pct'), link: 'listings' },
      ],
    },
    {
      sectionId: 'listings_enquiries',
      title: 'Enquiries',
      tiles: [
        periodTile('enquiries_received', 'Enquiries received', enqNow, enqPrev, { link: 'listings' }),
        {
          ...valueTile('enquiries_not_called', 'Enquiries not yet called', waiting.offers, 'count'),
          ...(oldestH !== null ? { note: `Oldest waiting ${oldestH} h` } : {}),
          link: 'inbox',
        },
      ],
    },
    {
      sectionId: 'listings_takedowns',
      title: 'Taken down',
      tiles: [
        {
          ...periodTile('listings_taken_down', 'Listings taken down', sum(takedownNow), sum(takedownPrev)),
          breakdown: takedownNow.map((x) => ({ key: x.key ?? 'unknown', label: (x.key ?? 'Not stated').replace(/_/g, ' '), value: x.n })),
          link: 'listings',
        },
      ],
    },
  ]);

  // ---------------------------------------------------------------- Block 3: Pipeline
  const rate = (c: { total: number; confirming: number }) => pct(c.confirming, c.total);
  const funnelRows: Overview['funnel'] = [
    { stage: 'records', label: 'Records', count: funnel.records },
    { stage: 'called', label: 'Called', count: funnel.called },
    { stage: 'matched', label: 'Matched', count: funnel.matched },
    { stage: 'proposal', label: 'Proposal', count: funnel.proposal },
    { stage: 'site_visit', label: 'Site visit', count: funnel.siteVisit },
    { stage: 'in_process', label: 'In process', count: funnel.inProcess },
    { stage: 'closed', label: 'Closed', count: funnel.closed },
  ];
  const pipeline = block('pipeline', 'Pipeline', [
    {
      sectionId: 'pipeline_calls',
      title: 'Calls and matches',
      tiles: [
        periodTile('calls_made', 'Calls made', callsNow.total, callsPrev.total, { link: 'calls' }),
        { ...periodTile('confirmed_rate', 'Confirmed rate', rate(callsNow), rate(callsPrev)), unit: 'pct', note: 'Confirmed or Price changed, of calls made' },
        periodTile('matches_found', 'Matches found', matchNow.suggested, matchPrev.suggested, { link: 'matches' }),
        periodTile('matches_confirmed', 'Matches confirmed', matchNow.confirmed, matchPrev.confirmed, { link: 'matches' }),
      ],
    },
    {
      sectionId: 'pipeline_deals',
      title: 'Proposals, visits and deals',
      tiles: [
        periodTile('proposals_shared', 'Proposals shared', proposalsNow, proposalsPrev),
        periodTile('site_visits_done', 'Site visits done', doneNow, donePrev),
        valueTile('site_visits_planned', 'Site visits planned this week', planned, 'count'),
        { ...valueTile('in_process', 'In process', process.open, 'count'), note: `${process.overdue} with a follow-up overdue` },
        periodTile('deals_closed', 'Deals closed', closedNow.n, closedPrev.n),
        { ...periodTile('deals_closed_value', 'Deal value', closedNow.valueInr, closedPrev.valueInr), unit: 'inr' },
        { ...valueTile('commission_agreed', 'Commission agreed', null, 'inr'), note: 'Step 11' },
        { ...valueTile('commission_received', 'Commission received', null, 'inr'), note: 'Step 11' },
      ],
    },
  ]);

  // ---------------------------------------------------------------- Block 4: Data health
  const daysSince = (d: Date | null) => (d ? Math.max(0, Math.floor((nowMs - d.getTime()) / 86_400_000)) : null);
  const health = block('data_health', 'Data health', [
    {
      sectionId: 'health_uploads',
      title: 'Uploads',
      tiles: [
        periodTile('files_uploaded', 'Files uploaded', upSum(upNow, 'uploads'), upSum(upPrev, 'uploads')),
        {
          ...valueTile('days_since_upload', 'Days since the last upload', null, 'days'),
          breakdown: upEver.bySource.map((x) => ({ key: x.source ?? 'unknown', label: x.source ?? 'Not stated', value: daysSince(x.lastStartedAt) ?? 0 })),
        },
        periodTile('rows_accepted', 'Rows accepted', upSum(upNow, 'accepted'), upSum(upPrev, 'accepted')),
        {
          ...periodTile('rows_rejected', 'Rows rejected', upSum(upNow, 'rejected'), upSum(upPrev, 'rejected')),
          breakdown: upNow.rejectionReasons.map((x) => ({ key: x.key ?? 'unknown', label: (x.key ?? 'Not stated').replace(/_/g, ' '), value: x.n })),
          link: 'rejected-rows',
        },
        { ...periodTile('rows_needing_review', 'Rows needing review', upSum(upNow, 'needsReview'), upSum(upPrev, 'needsReview')), link: 'inbox' },
        periodTile('duplicates_linked', 'Duplicates linked', sum(mergedNow), sum(mergedPrev)),
      ],
    },
    {
      sectionId: 'health_completeness',
      title: 'Completeness',
      tiles: [
        { ...valueTile('supply_complete', 'Supply with 8 or more fields filled', completeness.supplyPct, 'pct') },
        { ...valueTile('demand_complete', 'Demand with 8 or more fields filled', completeness.demandPct, 'pct') },
        { ...valueTile('avg_called_score', 'Average score of records called this week', completeness.avgCalled, 'count') },
      ],
    },
  ]);

  const out: Overview = {
    period,
    generatedAt: now.toISOString(),
    blocks: [stock, listings, pipeline, health],
    funnel: funnelRows,
    sourceQuality: quality,
  };
  memo.set(key, { at: nowMs, value: out });
  if (memo.size > 200) memo.delete(memo.keys().next().value as string);
  return out;
}
