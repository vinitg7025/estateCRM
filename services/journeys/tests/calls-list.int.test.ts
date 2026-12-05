// CR-014 step 1: the Calls list — one ranked list for both teams, no capacity, a reason per row, records without a
// contact left out, calls done today and left, Queue of, and Add to calls (rank 8).
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { EventDataMap } from '@11e/contracts/events';
import { sql } from '@11e/db';
import { ensureMigrated, harness, ids } from './helpers.js';

const h = harness();
const agent = ids();
const other = ids();
beforeAll(async () => {
  await ensureMigrated();
  h.clock.day('2026-12-03');
  for (const userId of [agent, other])
    await h.deliver('user.changed.v1', { userId, role: 'Supply agent', active: true, displayName: 'Test user' }, { aggregateId: userId });
});
afterAll(() => h.close());

let n = 0;
function offer(o: Partial<EventDataMap['offer.created.v1']> = {}): EventDataMap['offer.created.v1'] {
  n++;
  return {
    offerId: ids(),
    code: `INV-9${String(n).padStart(4, '0')}`,
    propertyId: ids(),
    dealType: 'Sale',
    segment: 'Residential',
    market: 'Secondary',
    propertyTypes: ['Apartment'],
    micromarket: 'Khar',
    salePriceInrMin: 70_000_000,
    ownerUserId: agent,
    hasContact: true,
    ...o,
  };
}

describe('GET /v1/calls-list', () => {
  const listed = offer({ publicationLevel: undefined } as never);
  const plain = offer();
  const noContact = offer({ hasContact: false });
  const othersOffer = offer({ ownerUserId: other });

  it('ranks an enquiry first with its reason, leaves out records without a contact, and counts what is left', async () => {
    for (const o of [listed, plain, noContact, othersOffer]) await h.deliver('offer.created.v1', o, { aggregateId: o.offerId });
    await h.deliver('enquiry.received.v1', { enquiryId: ids(), code: 'ENQ-0901', offerId: listed.offerId, receivedAt: h.clock.now().toISOString() }, { aggregateId: ids() });
    const me = await h.as(agent, 'Supply agent');
    const r = await me.get('/v1/calls-list');
    expect(r.status).toBe(200);
    const items = r.body.items as { subjectId: string; callRank: number; queue: string; reasonText: string }[];
    expect(items[0]).toMatchObject({ subjectId: listed.offerId, callRank: 1, queue: 'must_call', reasonText: 'Enquiry from website, 0 min ago.' });
    expect(items.map((i) => i.subjectId)).not.toContain(noContact.offerId);
    expect(items.map((i) => i.subjectId)).toEqual(expect.arrayContaining([plain.offerId, othersOffer.offerId]));
    expect(items.every((i) => i.reasonText.length > 0)).toBe(true);
    expect(r.body).toMatchObject({ callsDoneToday: 0, callsLeft: items.length });
    // one row per record, even with several open queue items
    expect(new Set(items.map((i) => i.subjectId)).size).toBe(items.length);
  });

  it('T35: the enquiry sentence counts from its arrival, not from the answer deadline', async () => {
    h.clock.set(new Date()); // queue items are stamped by the database clock, so run on the real one
    const o = offer();
    await h.deliver('offer.created.v1', o, { aggregateId: o.offerId });
    await h.deliver('enquiry.received.v1', { enquiryId: ids(), code: 'ENQ-0902', offerId: o.offerId, receivedAt: h.clock.now().toISOString() }, { aggregateId: ids() });
    h.clock.set(new Date(h.clock.now().getTime() + 3 * 3_600_000));
    const me = await h.as(agent, 'Supply agent');
    const row = ((await me.get('/v1/calls-list')).body.items as { subjectId: string; reasonText: string }[]).find((i) => i.subjectId === o.offerId);
    expect(row?.reasonText).toBe('Enquiry from website, 3 hours ago.');
    h.clock.day('2026-12-03');
  });

  it('Queue of a user narrows to that user', async () => {
    const me = await h.as(agent, 'Supply agent');
    const mine = await me.get(`/v1/calls-list?queueOf=${other}`);
    expect((mine.body.items as { subjectId: string }[]).map((i) => i.subjectId)).toEqual([othersOffer.offerId]);
    expect((await me.get('/v1/calls-list?queueOf=nobody')).status).toBe(400);
  });

  it('Add to calls puts a record on the list once (rank 8) and skips unknown or contactless ones', async () => {
    const me = await h.as(agent, 'Supply agent');
    const r = await me.post('/v1/calls-list/additions', {
      items: [
        { subjectType: 'offer', subjectId: plain.offerId },
        { subjectType: 'offer', subjectId: noContact.offerId },
        { subjectType: 'offer', subjectId: ids() },
      ],
    });
    expect(r.status).toBe(200);
    expect(r.body).toMatchObject({ added: 1, alreadyListed: 0 });
    expect((r.body['skipped'] as { reason: string }[]).map((s) => s.reason).sort()).toEqual(['no-contact', 'unknown-record']);
    const again = await me.post('/v1/calls-list/additions', { items: [{ subjectType: 'offer', subjectId: plain.offerId }] });
    expect(again.body).toMatchObject({ added: 0, alreadyListed: 1 });
  });
});

// CR-014 step 5 (brief §8.5, S5-3 to S5-7): outcomes and what they do to the Calls list.
describe('outcomes and the Calls list (step 5)', () => {
  const listRows = async () => {
    const me = await h.as(agent, 'Admin');
    return ((await me.get('/v1/calls-list')).body.items as { subjectId: string; reasonText: string }[]);
  };
  const create = async (o: Partial<EventDataMap['offer.created.v1']> = {}) => {
    const x = offer(o);
    await h.deliver('offer.created.v1', x, { aggregateId: x.offerId });
    return x;
  };

  it('names the real cause: price missing, owner not yet called', async () => {
    h.clock.day('2026-12-03');
    const noPrice = await create({ salePriceInrMin: undefined, completeness: 4 } as never);
    const owner = await create({ advertiserType: 'Owner', completeness: 3 } as never);
    const rows = await listRows();
    expect(rows.find((r) => r.subjectId === noPrice.offerId)?.reasonText).toBe('Price missing.');
    expect(rows.find((r) => r.subjectId === owner.offerId)?.reasonText).toBe('Owner, not yet called.');
  });

  it('Confirmed with a Next call date hides the record until that day, then "Call back as agreed"', async () => {
    h.clock.day('2026-12-03');
    const o = await create();
    const me = await h.as(agent, 'Supply agent');
    const r = await me.post('/v1/calls', { subjectType: 'offer', subjectId: o.offerId, outcome: 'confirmed', nextCallDate: '2026-12-10' });
    expect(r.status).toBe(201);
    expect((await listRows()).map((x) => x.subjectId)).not.toContain(o.offerId);
    h.clock.day('2026-12-10');
    expect((await listRows()).find((x) => x.subjectId === o.offerId)?.reasonText).toBe('Call back as agreed.');
  });

  it('Confirmed without a date comes back in 14 days; Price changed acts as Confirmed', async () => {
    h.clock.day('2026-12-03');
    const o = await create();
    const me = await h.as(agent, 'Supply agent');
    const r = await me.post('/v1/calls', { subjectType: 'offer', subjectId: o.offerId, outcome: 'price_changed', knownPriceInr: 65_000_000 });
    expect(r.body['call']).toMatchObject({ outcome: 'price_changed', nextCallDate: '2026-12-17' });
    expect((await h.outbox('call.logged.v1')).at(-1)?.payload['data']).toMatchObject({ outcome: 'price_changed' });
  });

  it('Wrong number is not an attempt: counts stay, the record returns on the next working day', async () => {
    h.clock.day('2026-12-03');
    const o = await create();
    const me = await h.as(agent, 'Supply agent');
    const personId = ids();
    for (let i = 0; i < 4; i++) {
      const r = await me.post('/v1/calls', { subjectType: 'offer', subjectId: o.offerId, personId, outcome: 'wrong_number' });
      expect(r.status).toBe(201);
      expect(r.body).toMatchObject({ personUnreachable: false });
    }
    const r = await me.post('/v1/calls', { subjectType: 'offer', subjectId: o.offerId, personId, outcome: 'wrong_number' });
    expect(r.body['call']).toMatchObject({ nextCallDate: '2026-12-04' });
    expect((await listRows()).map((x) => x.subjectId)).not.toContain(o.offerId);
  });

  it('Not interested keeps the status, leaves Calls for good and never reappears with a new item', async () => {
    h.clock.day('2026-12-03');
    const o = await create();
    const me = await h.as(agent, 'Supply agent');
    const r = await me.post('/v1/calls', { subjectType: 'offer', subjectId: o.offerId, outcome: 'unwilling' });
    expect(r.status).toBe(201);
    expect(r.body['commercialStatus']).not.toBe('Inactive');
    expect((await h.outbox('offer.retired.v1')).filter((e) => e.aggregate_id === o.offerId)).toEqual([]);
    expect((await listRows()).map((x) => x.subjectId)).not.toContain(o.offerId);
    await h.deliver('enquiry.received.v1', { enquiryId: ids(), code: 'ENQ-0950', offerId: o.offerId, receivedAt: h.clock.now().toISOString() }, { aggregateId: ids() });
    expect((await listRows()).map((x) => x.subjectId)).not.toContain(o.offerId);
  });

  it('a demand accepts Wrong number but not Price changed or Not interested', async () => {
    const me = await h.as(agent, 'Admin');
    const d = ids();
    await h.deliver('demand.created.v1', { demandId: d, code: 'DEM-009999', dealTypes: ['Sale'], segment: 'Residential', micromarkets: ['Khar'], hasContact: true, ownerUserId: agent }, { aggregateId: d });
    expect((await me.post('/v1/calls', { subjectType: 'demand', subjectId: d, outcome: 'wrong_number' })).status).toBe(201);
    expect((await me.post('/v1/calls', { subjectType: 'demand', subjectId: d, outcome: 'price_changed' })).body['code']).toBe('outcome-not-allowed');
    expect((await me.post('/v1/calls', { subjectType: 'demand', subjectId: d, outcome: 'unwilling' })).body['code']).toBe('outcome-not-allowed');
  });

  it('an unreachable demand leaves Calls', async () => {
    h.clock.day('2026-12-03');
    const me = await h.as(agent, 'Admin');
    const d = ids();
    const personId = ids();
    await h.deliver('demand.created.v1', { demandId: d, code: 'DEM-009998', dealTypes: ['Sale'], segment: 'Residential', micromarkets: ['Khar'], hasContact: true, ownerUserId: agent }, { aggregateId: d });
    h.clock.day('2026-12-04'); // a new demand is due the next day
    expect((await listRows()).map((x) => x.subjectId)).toContain(d);
    for (let i = 0; i < 3; i++) await me.post('/v1/calls', { subjectType: 'demand', subjectId: d, personId, outcome: 'no_answer' });
    h.clock.day('2026-12-10');
    expect((await listRows()).map((x) => x.subjectId)).not.toContain(d);
  });

  it('Already sold or rented: the owner of every matched demand gets a notice with the offer code (S5-8)', async () => {
    h.clock.day('2026-12-03');
    const o = await create();
    const d = ids();
    await h.deliver('demand.created.v1', { demandId: d, code: 'DEM-009997', dealTypes: ['Sale'], segment: 'Residential', micromarkets: ['Khar'], hasContact: true, ownerUserId: other }, { aggregateId: d });
    const matchId = ids();
    await h.deliver('match.suggested.v1', { matchId, code: 'MAT-009997', demandId: d, offerIds: [o.offerId], score: 80 }, { aggregateId: matchId });
    await h.deliver('match.closed.v1', { matchId, demandId: d, reason: 'offer_retired' }, { aggregateId: matchId, version: 2 });
    const rows = await h.rows<{ title: string }>(sql`select title from notifications where tenant_id = ${h.tenantId} and kind = 'match_closed' and user_id = ${other} and subject_code = 'DEM-009997'`);
    expect(rows).toEqual([{ title: `${o.code} you matched for DEM-009997 is sold or rented` }]);
  });
});
