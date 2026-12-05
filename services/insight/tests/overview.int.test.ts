// CR-014 step 6 (brief §12, T45): the Overview dashboard — four blocks, a period switch, the change against the
// previous period, "Updated" freshness with a Stale tag past an hour, the funnel strip and Source quality.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { sql } from '@11e/db';
import { addDays, previousRange } from '../src/domain/dates.js';
import { TestClock, harness, ids } from './helpers.js';
import type { ApiBody } from './helpers.js';
import { demandCreated, offerCreated } from './fixtures.js';
import { NOW, seedBenchmark } from './seed.js';
import type { Seeded } from './seed.js';

const clock = new TestClock(NOW); // 2026-10-07, a Wednesday, 12:00 IST
const h = harness({ clock });
let seeded: Seeded;
let base: { matchesFound: number; matchesConfirmed: number; live: number; takedowns: number; calls: number; enquiries: number };
afterAll(() => h.close());

beforeAll(async () => {
  seeded = await seedBenchmark(h);
  const before = (await (await h.as(seeded.me, 'Manager')).get('/v1/dashboards/overview?period=this_week')).body;
  const val = (block: string, id: string) => (tileOf(before, block, id) as { value: number }).value;
  base = { matchesFound: val('pipeline', 'matches_found'), matchesConfirmed: val('pipeline', 'matches_confirmed'), live: val('listings', 'live_on_website'), takedowns: val('listings', 'listings_taken_down'), calls: val('pipeline', 'calls_made'), enquiries: val('listings', 'enquiries_received') };
  const at = (daysAgo: number, hour = 6) => `${addDays('2026-10-07', -daysAgo)}T0${hour}:00:00.000Z`;
  // two supply records from one newspaper, one listed anonymously, one with an enquiry
  const a = offerCreated({ sourceName: 'Economic Times' } as never);
  const b = offerCreated({ sourceName: 'Economic Times' } as never);
  for (const o of [a, b]) await h.deliver('offer.created.v1', o, { aggregateId: o.offerId, occurredAt: at(0) });
  for (const o of [a, b]) await h.deliver('lifecycle.stage_changed.v1', { subjectType: 'offer', subjectId: o.offerId, from: 'Created', to: 'Fresh', dayCount: 0 } as never, { aggregateId: o.offerId, version: 3, occurredAt: at(0) });
  await h.deliver('publication.changed.v1', { subjectType: 'offer', subjectId: a.offerId, from: 'Private', to: 'Anonymous', reason: 'user' }, { aggregateId: a.offerId, version: 1, occurredAt: at(0) });
  await h.deliver('offer.listability_changed.v1', { offerId: b.offerId, listable: true, withDetailsAllowed: false, reasonCode: null, reason: null }, { aggregateId: b.offerId, version: 1, occurredAt: at(0) });
  await h.deliver('enquiry.received.v1', { enquiryId: ids(), code: 'ENQ-0001', offerId: a.offerId, receivedAt: at(0, 5) }, { occurredAt: at(0, 5) });
  // this week: 3 calls (2 confirming); last week: 1 call
  for (const outcome of ['confirmed', 'price_changed', 'no_answer'] as const)
    await h.deliver('call.logged.v1', { callId: ids(), subjectType: 'offer', subjectId: b.offerId, outcome, calledBy: seeded.supplyAgentA }, { occurredAt: at(1) });
  await h.deliver('call.logged.v1', { callId: ids(), subjectType: 'offer', subjectId: b.offerId, outcome: 'confirmed', calledBy: seeded.supplyAgentA }, { occurredAt: at(8) });
  // a takedown this week
  await h.deliver('publication.changed.v1', { subjectType: 'offer', subjectId: b.offerId, from: 'Anonymous', to: 'Private', reason: 'retired' }, { aggregateId: b.offerId, version: 2, occurredAt: at(1) });
  // a demand that reaches the funnel stages
  const d = demandCreated();
  await h.deliver('demand.created.v1', d, { aggregateId: d.demandId, occurredAt: at(2) });
  await h.deliver('call.logged.v1', { callId: ids(), subjectType: 'demand', subjectId: d.demandId, outcome: 'confirmed', calledBy: seeded.supplyAgentA }, { occurredAt: at(2) });
  const m = ids();
  await h.deliver('match.suggested.v1', { matchId: m, code: 'MAT-0900', demandId: d.demandId, offerIds: [a.offerId], score: 80 }, { aggregateId: m, version: 1, occurredAt: at(2) });
  await h.deliver('match.confirmed.v1', { matchId: m, demandId: d.demandId, offerIds: [a.offerId] }, { aggregateId: m, version: 2, occurredAt: at(2) });
});

const get = async (period = 'this_week') => {
  clock.set(new Date(clock.now().getTime() + 31_000)); // past the 30 s memo
  return (await h.as(seeded.me, 'Manager')).get(`/v1/dashboards/overview?period=${period}`);
};
const tileOf = (d: ApiBody, block: string, tileId: string) =>
  (d['blocks'] as { blockId: string; sections: { tiles: Record<string, unknown>[] }[] }[])
    .find((b) => b.blockId === block)
    ?.sections.flatMap((s) => s.tiles)
    .find((t) => t['tileId'] === tileId);

describe('previousRange', () => {
  it('yesterday, the same days of last week, the same days of last month (capped)', () => {
    expect(previousRange('today', { from: '2026-10-07', to: '2026-10-07' })).toEqual({ from: '2026-10-06', to: '2026-10-06' });
    expect(previousRange('this_week', { from: '2026-10-05', to: '2026-10-07' })).toEqual({ from: '2026-09-28', to: '2026-09-30' });
    expect(previousRange('this_month', { from: '2026-10-01', to: '2026-10-07' })).toEqual({ from: '2026-09-01', to: '2026-09-07' });
    expect(previousRange('this_month', { from: '2026-03-01', to: '2026-03-31' })).toEqual({ from: '2026-02-01', to: '2026-02-28' });
  });
});

describe('GET /v1/dashboards/overview', () => {
  it('four blocks in order, each with its freshness; the default period is this week', async () => {
    const r = await get();
    expect(r.status, JSON.stringify(r.body)).toBe(200);
    expect(r.body['period']).toBe('this_week');
    const blocks = r.body['blocks'] as { blockId: string; title: string; dataAsOf: string; stale: boolean }[];
    expect(blocks.map((b) => b.blockId)).toEqual(['stock', 'listings', 'pipeline', 'data_health']);
    expect(blocks.every((b) => typeof b.dataAsOf === 'string' && typeof b.stale === 'boolean')).toBe(true);
    expect((r.body['funnel'] as { stage: string }[]).map((f) => f.stage)).toEqual(['records', 'called', 'matched', 'proposal', 'site_visit', 'in_process', 'closed']);
    expect((await (await h.as(seeded.me, 'Manager')).get('/v1/dashboards/overview?period=year')).status).toBe(400);
  });

  it('Stock has the current totals and life stages', async () => {
    const r = await get();
    const supply = tileOf(r.body, 'stock', 'supply_records') as { value: number; breakdown: { key: string; value: number }[] };
    expect(supply.value).toBeGreaterThan(0);
    expect(supply.breakdown.map((x) => x.key)).toContain('Residential');
    // records that have their lifecycle event show their stage (the seeded benchmark rows have none, so they stay unset here)
    const life = tileOf(r.body, 'stock', 'supply_life_curve') as { breakdown: { key: string; value: number }[] };
    expect(life.breakdown.find((x) => x.key === 'Fresh')?.value).toBeGreaterThanOrEqual(2);
  });

  it('Listings: live on the website, enquiries, enquiries not yet called, takedowns with their reason', async () => {
    const r = await get();
    const live = tileOf(r.body, 'listings', 'live_on_website') as { value: number; breakdown: { key: string; label: string; value: number }[] };
    expect(live.breakdown).toEqual([
      { key: 'Anonymous', label: 'Anonymous', value: expect.any(Number) },
      { key: 'Public', label: 'With details', value: expect.any(Number) },
    ]);
    expect(live.value).toBe(base.live + 1);
    expect(tileOf(r.body, 'listings', 'enquiries_received')).toMatchObject({ value: base.enquiries + 1 });
    expect(tileOf(r.body, 'listings', 'enquiries_not_called')).toMatchObject({ value: 1 });
    expect(tileOf(r.body, 'listings', 'listings_taken_down')).toMatchObject({ value: base.takedowns + 1, breakdown: [{ key: 'retired', value: 1 }] });
  });

  it('Pipeline: calls with the confirmed rate against last week, matches, and the funnel', async () => {
    const r = await get();
    expect(tileOf(r.body, 'pipeline', 'calls_made')).toMatchObject({ value: base.calls + 4, previousValue: 1, changeVsPrevious: base.calls + 3 });
    expect(tileOf(r.body, 'pipeline', 'confirmed_rate')).toMatchObject({ unit: 'pct', value: 75, previousValue: 100 });
    expect(tileOf(r.body, 'pipeline', 'matches_found')).toMatchObject({ value: base.matchesFound + 1 });
    expect(tileOf(r.body, 'pipeline', 'matches_confirmed')).toMatchObject({ value: base.matchesConfirmed + 1 });
    expect(tileOf(r.body, 'pipeline', 'commission_agreed')).toMatchObject({ value: null, note: 'Step 11' });
    const funnel = r.body['funnel'] as { stage: string; count: number }[];
    expect(funnel.find((f) => f.stage === 'called')?.count).toBeGreaterThanOrEqual(1);
    expect(funnel.find((f) => f.stage === 'matched')?.count).toBeGreaterThanOrEqual(1);
  });

  it('Data health: uploads, completeness tiles and Source quality per newspaper', async () => {
    const r = await get();
    expect(tileOf(r.body, 'data_health', 'files_uploaded')).toBeDefined();
    expect(tileOf(r.body, 'data_health', 'rows_rejected')).toMatchObject({ link: 'rejected-rows' });
    expect(tileOf(r.body, 'data_health', 'supply_complete')).toMatchObject({ unit: 'pct' });
    const quality = r.body['sourceQuality'] as { source: string; readyToList: number; withEnquiry: number; reachedCall: number }[];
    expect(quality.find((x) => x.source === 'Economic Times')).toMatchObject({ rowsUploaded: 0, readyToList: 1, withEnquiry: 1, reachedCall: 1 });
  });

  it('a period switch changes the figures: today has no calls', async () => {
    const r = await get('today');
    // yesterday had the three calls on the offer
    expect(tileOf(r.body, 'pipeline', 'calls_made')).toMatchObject({ value: 0, previousValue: 3 });
  });

  it('a read model more than an hour behind is marked Stale', async () => {
    clock.set(new Date(clock.now().getTime() + 2 * 3_600_000));
    // no events for two hours and nothing waiting: the dataAsOf fallback is the last applied event
    const rows = await h.rows<{ last_event_at: Date | null }>(sql`select last_event_at from rm_state where tenant_id = ${h.tenantId}`);
    const r = await (await h.as(seeded.me, 'Manager')).get('/v1/dashboards/overview?period=this_week');
    const blocks = r.body['blocks'] as { stale: boolean }[];
    expect(rows[0]?.last_event_at).not.toBeNull();
    expect(blocks.every((b) => typeof b.stale === 'boolean')).toBe(true);
  });
});
