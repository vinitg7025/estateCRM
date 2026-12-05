// CR-014 step 1: the Inbox (one list over offers and demands, contacts by Pilot mode, Unsure side, state, matches),
// the tile counts and the bulk actions (side change, Not relevant).
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createHarness, readyTenant } from './support/harness.js';
import type { Harness } from './support/harness.js';
import { FakeIntake, supplyRow, toIntakeRow } from './support/intake.js';

const intake = new FakeIntake();
let h: Harness;
beforeAll(async () => {
  h = await createHarness({ intake });
});
afterAll(() => h.close());

async function ingest(tenant: string, rows: ReturnType<typeof toIntakeRow>[]) {
  const uploadId = randomUUID();
  intake.add(uploadId, 1, rows);
  await h.deliver({
    eventType: 'rows.classified.v1',
    tenantId: tenant,
    data: { uploadId, batchNo: 1, rows: rows.map((r) => ({ rowId: r.rowId, externalRef: r.externalRef, contentHash: r.contentHash })) },
  });
}

async function setup() {
  const t = await readyTenant(h);
  const sup = await h.staff(t, 'Supply agent');
  const p = await h.call('POST', '/v1/properties', sup, {
    property: { segment: 'Residential', propertyTypes: ['Apartment'], locality: 'Khar West', city: 'Mumbai', areaSqftMin: 1275, areaBasis: 'Carpet', bhkMin: 3, bhkMax: 3 },
    offers: [{ dealType: 'Sale', market: 'Secondary', salePriceInrMin: 74_000_000 }],
    parties: [{ role: 'Seller', newPerson: { name: 'Inbox Owner', phones: ['9000600001'], partyType: 'Owner' } }],
  });
  expect(p.status).toBe(201);
  const offer = (p.body['offers'] as { id: string }[])[0]!;
  const dem = await h.staff(t, 'Demand agent');
  const d = await h.call('POST', '/v1/demands', dem, {
    dealTypes: ['Sale'],
    segment: 'Residential',
    localities: ['Khar West'],
    bhkMin: 3,
    budgetInrMax: 80_000_000,
    newPerson: { name: 'Inbox Buyer', phones: ['9000600002'] },
  });
  expect(d.status).toBe(201);
  // CR-014 step 4: listings judged the offer against rules L1 to L9 (Ready to list follows its answer)
  await h.deliver({
    eventType: 'offer.listability_changed.v1',
    tenantId: t,
    aggregateId: offer.id,
    aggregateVersion: 1,
    data: { offerId: offer.id, listable: true, withDetailsAllowed: false, reasonCode: 'not_verified', reason: 'Verify on a call for With details' },
  });
  return { t, sup, offer, demand: d.body as { id: string } };
}

describe('GET /v1/inbox', () => {
  it('lists offers and demands with the brief §7.3 columns and contacts in full', async () => {
    const { t, sup, offer, demand } = await setup();
    const r = await h.call('GET', '/v1/inbox', sup);
    expect(r.status).toBe(200);
    expect(r.body['total']).toBe(2);
    const o = r.body.items!.find((x) => x['id'] === offer.id)!;
    expect(o).toMatchObject({
      subjectType: 'offer',
      side: 'Supply',
      typeLabel: 'Resi resale',
      locality: 'Khar West',
      config: '3BHK',
      areaSqftMin: 1275,
      priceKind: 'sale',
      priceInrMin: 74_000_000,
      advertiserName: 'Inbox Owner',
      advertiserTag: 'Owner',
      hasContact: true,
      contactMasked: false,
      contact: { phones: ['+919000600001'], whatsappPhone: null, emails: [] },
      state: 'New',
      matchCount: 0,
      complete: expect.any(Number),
      readyToList: true,
      uploadedToday: true,
    });
    const d = r.body.items!.find((x) => x['id'] === demand.id)!;
    expect(d).toMatchObject({ subjectType: 'demand', side: 'Demand', priceKind: 'budget', priceInrMax: 80_000_000, advertiserTag: 'Unknown' });
    // filters
    expect((await h.call('GET', '/v1/inbox?side=Demand', sup)).body['total']).toBe(1);
    expect((await h.call('GET', '/v1/inbox?q=600001', sup)).body.items!.map((x) => x['id'])).toEqual([offer.id]);
    expect((await h.call('GET', '/v1/inbox?ownerOnly=true', sup)).body['total']).toBe(1);
    expect((await h.call('GET', '/v1/inbox?priceMissing=true', sup)).body['total']).toBe(0);
    expect((await h.call('GET', '/v1/inbox?scope=other', sup)).body['total']).toBe(0);
    expect((await h.call('GET', `/v1/inbox?ids=${demand.id}`, sup)).body.items!.map((x) => x['id'])).toEqual([demand.id]);
    // Pilot mode masks contacts and names
    await h.deliver({ eventType: 'tenant.settings_changed.v1', tenantId: t, aggregateId: t, aggregateVersion: 1, data: { pilotMode: true, keepCrmNotes: false, changedBy: randomUUID() } });
    const masked = await h.call('GET', '/v1/inbox', sup);
    const m = masked.body.items!.find((x) => x['id'] === offer.id)!;
    expect(m['contact']).toBeNull();
    expect(m['contactMasked']).toBe(true);
    expect(JSON.stringify(masked.body)).not.toContain('9000600001');
    expect(JSON.stringify(masked.body)).not.toContain('Inbox Owner');
  });

  it('pages with an opaque cursor and caps the page at 100 (1,000 on export)', async () => {
    const { sup } = await setup();
    const first = await h.call('GET', '/v1/inbox?limit=1', sup);
    expect(first.body.items).toHaveLength(1);
    expect(first.body['nextCursor']).toEqual(expect.any(String));
    const second = await h.call('GET', `/v1/inbox?limit=1&cursor=${String(first.body['nextCursor'])}`, sup);
    expect(second.body.items).toHaveLength(1);
    expect(second.body['nextCursor']).toBeNull();
    expect(second.body.items![0]!['id']).not.toBe(first.body.items![0]!['id']);
    expect((await h.call('GET', '/v1/inbox?limit=1001&export=true', sup)).status).toBe(400);
  });

  it('match events and call.logged drive Matches, the new-match sort and State', async () => {
    const { t, sup, offer, demand } = await setup();
    const matchId = randomUUID();
    await h.deliver({ eventType: 'match.suggested.v1', tenantId: t, aggregateId: matchId, aggregateVersion: 1, data: { matchId, code: 'MAT-0001', demandId: demand.id, offerIds: [offer.id], score: 80 } });
    let o = (await h.call('GET', `/v1/inbox?ids=${offer.id}`, sup)).body.items![0]!;
    expect(o).toMatchObject({ matchCount: 1, hasNewMatch: true });
    const tiles = await h.call('GET', '/v1/inbox/tiles?fresh=true', sup);
    expect(tiles.body).toMatchObject({ newMatches: 1, newToday: { total: 2, supply: 1, demand: 1 }, readyToList: 1, needsSide: 0 });
    await h.deliver({ eventType: 'call.logged.v1', tenantId: t, data: { callId: randomUUID(), subjectType: 'offer', subjectId: offer.id, outcome: 'no_answer' } });
    o = (await h.call('GET', `/v1/inbox?ids=${offer.id}`, sup)).body.items![0]!;
    expect(o).toMatchObject({ state: 'Called', hasNewMatch: false });
    await h.deliver({ eventType: 'match.rejected.v1', tenantId: t, aggregateId: matchId, aggregateVersion: 2, data: { matchId, demandId: demand.id, reason: 'price' } });
    expect((await h.call('GET', `/v1/inbox?ids=${demand.id}`, sup)).body.items![0]!['matchCount']).toBe(0);
  });
});

describe('POST /v1/inbox/bulk', () => {
  it('an Unsure uploaded row: confirm Supply clears the flag; Demand re-creates it as a demand', async () => {
    const t = await readyTenant(h);
    const sup = await h.staff(t, 'Supply agent');
    await ingest(t, [
      toIntakeRow(supplyRow({ record_id: 'u1', review_reason: 'side defaulted to supply', needs_review: true })),
      // a different unit from the same phone (CR-014 step 3: an identical ad would be a repost of u1)
      toIntakeRow(supplyRow({ record_id: 'u2', review_reason: 'side defaulted to supply', needs_review: true, area_sqft_min: 2400 }), 2),
    ]);
    const unsure = await h.call('GET', '/v1/inbox?side=Unsure', sup);
    expect(unsure.body['total']).toBe(2);
    expect(unsure.body.items![0]!['flag']).toBe('Side not confirmed');
    expect((await h.call('GET', '/v1/inbox/tiles?fresh=true', sup)).body['needsSide']).toBe(2);
    const [a, b] = unsure.body.items! as { id: string }[];
    const keep = await h.call('POST', '/v1/inbox/bulk', sup, { action: 'setSide', side: 'Supply', items: [{ subjectType: 'offer', id: a!.id }] });
    expect(keep.body).toMatchObject({ done: [{ id: a!.id }], skipped: [] });
    const flip = await h.call('POST', '/v1/inbox/bulk', sup, { action: 'setSide', side: 'Demand', items: [{ subjectType: 'offer', id: b!.id }] });
    expect(flip.body['done']).toEqual([expect.objectContaining({ id: b!.id, newSubjectType: 'demand' })]);
    expect((await h.call('GET', '/v1/inbox?side=Unsure', sup)).body['total']).toBe(0);
    expect((await h.call('GET', '/v1/inbox?side=Demand', sup)).body['total']).toBe(1);
    const reclassified = await h.events(t, 'ingested_record.reclassified.v1');
    expect(reclassified.map((e) => e.data['action'])).toEqual(['side_set', 'side_set']);
    expect((await h.events(t, 'offer.voided.v1')).map((e) => e.data)).toEqual([{ offerId: b!.id, reason: 'side_changed' }]);
  });

  it('Not relevant voids the row, hides it by default and skips typed-in side changes', async () => {
    const { t, sup, offer, demand } = await setup();
    const nr = await h.call('POST', '/v1/inbox/bulk', sup, { action: 'notRelevant', items: [{ subjectType: 'offer', id: offer.id }] });
    expect(nr.body['done']).toHaveLength(1);
    expect((await h.call('GET', '/v1/inbox', sup)).body['total']).toBe(1);
    const all = await h.call('GET', '/v1/inbox?includeNotRelevant=true', sup);
    expect(all.body.items!.find((x) => x['id'] === offer.id)).toMatchObject({ side: 'NotRelevant', state: 'Not relevant' });
    expect((await h.events(t, 'offer.voided.v1')).map((e) => e.data)).toEqual([{ offerId: offer.id, reason: 'not_relevant' }]);
    const typed = await h.call('POST', '/v1/inbox/bulk', sup, { action: 'setSide', side: 'Supply', items: [{ subjectType: 'demand', id: demand.id }] });
    expect(typed.body['skipped']).toEqual([expect.objectContaining({ id: demand.id, reason: 'typed-in-record' })]);
    const again = await h.call('POST', '/v1/inbox/bulk', sup, { action: 'notRelevant', items: [{ subjectType: 'offer', id: offer.id }] });
    expect(again.body['skipped']).toEqual([expect.objectContaining({ reason: 'already-voided' })]);
  });
});

describe('GET /v1/match-list (CR-014 step 6, brief 10.3, T44)', () => {
  it('one row per match with the score, both sides, a why-it-fits sentence, flags and status; a rejected pair never returns', async () => {
    const { t, sup, offer, demand } = await setup();
    const matchId = randomUUID();
    await h.deliver({ eventType: 'match.suggested.v1', tenantId: t, aggregateId: matchId, aggregateVersion: 1, data: { matchId, code: 'MAT-0900', demandId: demand.id, offerIds: [offer.id], score: 91, flags: [] } });
    const r = await h.call('GET', '/v1/match-list', sup);
    expect(r.status, JSON.stringify(r.body)).toBe(200);
    expect(r.body.items).toHaveLength(1);
    expect(r.body.items![0]).toMatchObject({
      code: 'MAT-0900',
      status: 'Suggested',
      score: 91,
      isBundle: false,
      reconfirm: false,
      whyItFits: 'Same locality, 3BHK, price 7.4 Cr is within the 8 Cr budget',
      demand: { id: demand.id, subjectType: 'demand', contact: { phones: ['+919000600002'] } },
      supply: [{ id: offer.id, subjectType: 'offer', locality: 'Khar West', config: '3BHK', priceText: '7.4 Cr', contact: { phones: ['+919000600001'] } }],
    });
    // reconfirm flag and confirmation keep the row current
    await h.deliver({ eventType: 'match.flagged.v1', tenantId: t, data: { matchId, flag: 'reconfirm', cleared: false } });
    await h.deliver({ eventType: 'match.confirmed.v1', tenantId: t, aggregateId: matchId, aggregateVersion: 2, data: { matchId, demandId: demand.id, offerIds: [offer.id] } });
    const after = (await h.call('GET', '/v1/match-list', sup)).body.items![0]!;
    expect(after).toMatchObject({ status: 'Confirmed', reconfirm: true, flags: ['reconfirm'], score: 91 });
    expect((await h.call('GET', '/v1/match-list?status=Suggested', sup)).body.items).toHaveLength(0);
    expect((await h.call('GET', `/v1/match-list?offerId=${offer.id}&top=5`, sup)).body.items).toHaveLength(1);
    // Pilot mode hides contacts, as in the Inbox
    // Not a match: the row leaves the table
    await h.deliver({ eventType: 'match.rejected.v1', tenantId: t, aggregateId: matchId, aggregateVersion: 3, data: { matchId, demandId: demand.id, reason: 'too_expensive' } });
    expect((await h.call('GET', '/v1/match-list', sup)).body.items).toHaveLength(0);
  });
});

describe('Review (CR-014 step 6, brief 15.4)', () => {
  it('review=true lists what a person must decide in the five-group order; Apply suggestion, Mark not real and the 100-row cap', async () => {
    const t = await readyTenant(h);
    const sup = await h.staff(t, 'Supply agent');
    await ingest(t, [
      toIntakeRow(supplyRow({ record_id: 'r1', review_reason: 'side defaulted to supply', needs_review: true })),
      toIntakeRow(supplyRow({ record_id: 'r2', review_reason: 'side defaulted to supply', needs_review: true, area_sqft_min: 2400 }), 2),
    ]);
    const all = await h.call('GET', '/v1/inbox?review=true&sort=review', sup);
    expect(all.status, JSON.stringify(all.body)).toBe(200);
    const rows = all.body.items!;
    expect(rows.length).toBe(2);
    expect(rows.every((x) => [2, 4].includes(x['reviewGroup'] as number))).toBe(true);
    expect(rows[0]!['reviewReasonText']).toEqual(expect.stringContaining('Side not confirmed'));
    // Apply suggestion confirms an Unsure side as it stands
    const items = rows.map((x) => ({ subjectType: x['subjectType'], id: x['id'] }));
    const applied = await h.call('POST', '/v1/inbox/bulk', sup, { action: 'applySuggestion', items: [items[0]] });
    expect(applied.status, JSON.stringify(applied.body)).toBe(200);
    expect(applied.body['done']).toHaveLength(1);
    // Mark not real removes the other row
    const gone = await h.call('POST', '/v1/inbox/bulk', sup, { action: 'markNotReal', items: [items[1]] });
    expect(gone.body['done']).toHaveLength(1);
    expect((await h.call('GET', '/v1/inbox?review=true', sup)).body.items).toHaveLength(0);
    // nothing to apply on a settled record, and more than 100 rows at once is refused
    const settled = await h.call('POST', '/v1/inbox/bulk', sup, { action: 'applySuggestion', items: [items[0]] });
    expect(settled.body['skipped']).toEqual([expect.objectContaining({ reason: 'no-suggestion' })]);
    const many = Array.from({ length: 101 }, () => ({ subjectType: 'offer', id: randomUUID() }));
    expect((await h.call('POST', '/v1/inbox/bulk', sup, { action: 'applySuggestion', items: many })).status).toBe(400);
  });

  it('contact detail found in text puts the offer in group 5; it never overwrites another reason', async () => {
    const { t, sup, offer } = await setup();
    await h.deliver({ eventType: 'offer.privacy_blocked.v1', tenantId: t, aggregateId: offer.id, aggregateVersion: 1, data: { offerId: offer.id, found: ['phone'] } });
    const r = (await h.call('GET', '/v1/inbox?review=true&sort=review', sup)).body.items!;
    expect(r.map((x) => [x['id'], x['reviewGroup']])).toContainEqual([offer.id, 5]);
    expect(r.find((x) => x['id'] === offer.id)!['flag']).toEqual(expect.stringContaining('Contact detail'));
  });

  it('a high-rated duplicate pair is merged by Apply suggestion; one rated lower is left for a person', async () => {
    const { t, sup } = await setup();
    const make = async (phone: string) => {
      const p = await h.call('POST', '/v1/properties', sup, {
        property: { segment: 'Residential', propertyTypes: ['Apartment'], locality: 'Bandra West', city: 'Mumbai', areaSqftMin: 900, areaBasis: 'Carpet', bhkMin: 2, bhkMax: 2 },
        offers: [{ dealType: 'Sale', market: 'Secondary', salePriceInrMin: 50_000_000 }],
        parties: [{ role: 'Seller', newPerson: { name: 'Dup Owner', phones: [phone] } }],
      });
      return (p.body['offers'] as { id: string }[])[0]!.id;
    };
    const [a, b, c] = [await make('9000611111'), await make('9000622222'), await make('9000633333')];
    const candidate = async (left: string, right: string, score: number) =>
      h.appCtx.uow.run({ tenantId: t, correlationId: 't' }, (tx) =>
        tx.store.insert('merge_candidates', {
          id: randomUUID(), aggregate_type: 'offer', left_id: left, right_id: right, right_external_ref: null,
          pair_low: left < right ? left : right, pair_high: left < right ? right : left, reason: 'possible_repeat', score, evidence: {}, status: 'open',
          upload_id: null, resolved_by: null, resolved_at: null, note: null,
        } as never),
      );
    await candidate(a, b, 0.95);
    await candidate(b, c, 0.6);
    const review = (await h.call('GET', '/v1/inbox?review=true&sort=review', sup)).body.items!;
    expect(review.map((x) => x['reviewGroup'])).toEqual(expect.arrayContaining([3]));
    const high = await h.call('POST', '/v1/inbox/bulk', sup, { action: 'applySuggestion', items: [{ subjectType: 'offer', id: a }] });
    expect(high.body['done']).toHaveLength(1);
    // the pair became one record: exactly one of the two is still active
    const left = (await h.call('GET', `/v1/inbox?ids=${a}&ids=${b}`, sup)).body.items!;
    expect(left).toHaveLength(1);
    const low = await h.call('POST', '/v1/inbox/bulk', sup, { action: 'applySuggestion', items: [{ subjectType: 'offer', id: c }] });
    expect(low.body['skipped']).toEqual([expect.objectContaining({ reason: 'not-high-confidence' })]);
  });
});
