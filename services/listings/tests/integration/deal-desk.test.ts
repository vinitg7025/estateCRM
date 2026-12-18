// Share on Deal Desk (CR-021) end to end on the local DB: share one and many, the masked feed, roles, auto-unshare.
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { call, harness, offerData } from '../helpers.js';
import type { Harness } from '../helpers.js';

let h: Harness;
let key: string;
const get = (path: string, k = key) => h.app.request(path, { headers: { 'x-api-key': k } });

beforeAll(async () => {
  h = await harness();
  const r = await call(h, 'POST', '/v1/api-keys', await h.staff(), { name: 'website deal desk' });
  key = ((await r.json()) as { secret: string }).secret;
});
afterAll(() => h.close());

const saleOffer = (over: Record<string, unknown> = {}) =>
  offerData({
    dealType: 'Sale',
    market: 'Secondary',
    salePriceInrMin: 12_00_00_000,
    salePriceInrMax: 12_00_00_000,
    rentMonthlyInrMin: undefined,
    rentMonthlyInrMax: undefined,
    yieldPct: 6.8,
    tenancyStatus: 'Tenanted',
    ...over,
  } as never);

const share = async (ids: string[], role = 'Manager', user?: string) =>
  call(h, 'POST', '/v1/deal-desk/share', await h.staff(role, user ? { user } : {}), { offerIds: ids });

const outboxTypes = (offerId: string) =>
  h.deps.db
    .selectFrom('outbox')
    .select('event_type')
    .where('tenant_id', '=', h.tenant)
    .where('event_type', 'in', ['deal_desk.shared.v1', 'deal_desk.unshared.v1'])
    .where(({ eb, ref }) => eb(ref('payload'), '@>', JSON.stringify({ data: { offerId } }) as never))
    .orderBy('occurred_at')
    .execute()
    .then((rows) => rows.map((r) => r.event_type));

describe('share', () => {
  it('shares one offer and serves it masked on the website feed', async () => {
    const data = saleOffer();
    await h.event('offer.created.v1', data);
    const r = await share([data.offerId]);
    expect(r.status).toBe(200);
    const body = (await r.json()) as { done: { offerId: string; publicId: string }[]; skipped: unknown[] };
    expect(body.skipped).toEqual([]);
    expect(body.done).toHaveLength(1);
    const ref = body.done[0]?.publicId as string;
    expect(ref).toMatch(/^L-[0-9A-HJKMNP-TV-Z]{10}$/);

    const feed = await get('/v1/mandates');
    expect(feed.status).toBe(200);
    expect(feed.headers.get('x-robots-tag')).toBe('noindex, follow');
    const page = (await feed.json()) as { items: Record<string, unknown>[] };
    const card = page.items.find((i) => i['ref'] === ref);
    expect(card).toMatchObject({
      segment: 'Residential',
      dealType: 'Sale',
      title: '2 BHK Semi Furnished Apartment',
      price: { label: 'INDICATIVE TICKET', display: '₹12 Cr' },
      yieldPct: 6.8,
      preLeased: true,
      institutional: true,
    });
    // nothing private: no internal code, no property id, no contact fields
    const text = JSON.stringify(card);
    expect(text).not.toContain(data.code);
    expect(text).not.toContain(data.propertyId);
    expect(text).not.toContain(data.offerId);
    expect(await outboxTypes(data.offerId)).toEqual(['deal_desk.shared.v1']);
  });

  it('sharing twice changes nothing and emits nothing more', async () => {
    const data = saleOffer();
    await h.event('offer.created.v1', data);
    await share([data.offerId]);
    const again = (await (await share([data.offerId])).json()) as { done: unknown[] };
    expect(again.done).toHaveLength(1);
    expect(await outboxTypes(data.offerId)).toEqual(['deal_desk.shared.v1']);
  });

  it('shares many at once and names each skipped row with its reason', async () => {
    const good = saleOffer();
    const unwilling = saleOffer({ sourceUnwilling: true });
    for (const o of [good, unwilling]) await h.event('offer.created.v1', o);
    const r = await share([good.offerId, unwilling.offerId, randomUUID()]);
    const body = (await r.json()) as { done: { offerId: string }[]; skipped: { offerId: string; reason: string }[] };
    expect(body.done.map((d) => d.offerId)).toEqual([good.offerId]);
    expect(body.skipped).toEqual(
      expect.arrayContaining([
        { offerId: unwilling.offerId, reason: 'Owner not willing to work with us' },
        { offerId: expect.any(String), reason: 'Offer not found' },
      ]),
    );
  });

  it('lets a Supply agent share only their own offers (D3)', async () => {
    const mine = randomUUID();
    const theirs = randomUUID();
    const a = saleOffer({ ownerUserId: mine });
    const b = saleOffer({ ownerUserId: theirs });
    await h.event('offer.created.v1', a);
    await h.event('offer.created.v1', b);
    const r = await share([a.offerId, b.offerId], 'Supply agent', mine);
    const body = (await r.json()) as { done: { offerId: string }[]; skipped: { offerId: string; reason: string }[] };
    expect(body.done.map((d) => d.offerId)).toEqual([a.offerId]);
    expect(body.skipped[0]).toMatchObject({ offerId: b.offerId, reason: expect.stringContaining('owner') });
  });

  it('refuses roles that may not share', async () => {
    const r = await share([randomUUID()], 'Demand agent');
    expect(r.status).toBe(403);
  });
});

describe('unshare and the staff list', () => {
  it('unshare removes it from the feed and the staff list, and emits once', async () => {
    const data = saleOffer();
    await h.event('offer.created.v1', data);
    const done = ((await (await share([data.offerId])).json()) as { done: { publicId: string }[] }).done[0] as { publicId: string };
    const list = (await (await call(h, 'GET', `/v1/deal-desk?offerIds=${data.code}`, await h.staff('Demand agent'))).json()) as {
      items: { offerId: string; code: string }[];
    };
    expect(list.items).toEqual([expect.objectContaining({ offerId: data.offerId, code: data.code })]);

    const r = await call(h, 'POST', '/v1/deal-desk/unshare', await h.staff('Manager'), { offerIds: [data.offerId, data.offerId] });
    expect(((await r.json()) as { done: unknown[] }).done).toHaveLength(1);
    const feed = (await (await get('/v1/mandates')).json()) as { items: { ref: string }[] };
    expect(feed.items.some((i) => i.ref === done.publicId)).toBe(false);
    expect(await outboxTypes(data.offerId)).toEqual(['deal_desk.shared.v1', 'deal_desk.unshared.v1']);
    const again = (await (await call(h, 'POST', '/v1/deal-desk/unshare', await h.staff('Manager'), { offerIds: [data.offerId] })).json()) as {
      skipped: { reason: string }[];
    };
    expect(again.skipped[0]?.reason).toBe('Not shared on the Deal Desk');
  });

  it('takes an offer off automatically when it stops being eligible', async () => {
    const data = saleOffer();
    await h.event('offer.created.v1', data);
    await share([data.offerId]);
    await h.event('offer.updated.v1', { ...data, sourceUnwilling: true } as never);
    const list = (await (await call(h, 'GET', `/v1/deal-desk?offerIds=${data.offerId}`, await h.staff())).json()) as { items: unknown[] };
    expect(list.items).toEqual([]);
    expect(await outboxTypes(data.offerId)).toEqual(['deal_desk.shared.v1', 'deal_desk.unshared.v1']);
  });

  it('shares an expired offer and keeps it shared when it expires (CR-022)', async () => {
    const stage = (id: string, from: string, to: string) =>
      h.event('lifecycle.stage_changed.v1', { subjectType: 'offer', subjectId: id, from, to, day: 60 } as never, { producer: 'journeys' });
    const live = saleOffer();
    await h.event('offer.created.v1', live);
    await share([live.offerId]);
    await stage(live.offerId, 'Stale', 'Expired');
    const list = (await (await call(h, 'GET', `/v1/deal-desk?offerIds=${live.offerId}`, await h.staff())).json()) as { items: unknown[] };
    expect(list.items).toHaveLength(1);
    expect(await outboxTypes(live.offerId)).toEqual(['deal_desk.shared.v1']);

    const old = saleOffer();
    await h.event('offer.created.v1', old);
    await stage(old.offerId, 'Stale', 'Expired');
    const r = (await (await share([old.offerId])).json()) as { done: unknown[]; skipped: unknown[] };
    expect(r.skipped).toEqual([]);
    expect(r.done).toHaveLength(1);
  });

  it('shares an offer with almost nothing known, then fills the card in as details arrive (CR-024)', async () => {
    const bare = saleOffer({ salePriceInrMin: undefined, salePriceInrMax: undefined, yieldPct: undefined, tenancyStatus: undefined, areaSqftMin: undefined, areaSqftMax: undefined, locality: undefined, micromarket: undefined, propertyTypes: [], bhkMin: undefined, bhkMax: undefined, furnishing: undefined });
    await h.event('offer.created.v1', bare);
    const r = (await (await share([bare.offerId])).json()) as { done: { publicId: string }[]; skipped: unknown[] };
    expect(r.skipped).toEqual([]);
    const ref = r.done[0]?.publicId as string;
    const card = async () => ((await (await get('/v1/mandates')).json()) as { items: Record<string, unknown>[] }).items.find((i) => i['ref'] === ref);
    expect(await card()).toMatchObject({ title: 'Off-Market Mandate', price: null, area: null, location: { line: 'Mumbai' } });

    await h.event('offer.updated.v1', { ...bare, salePriceInrMin: 7_40_00_000, salePriceInrMax: 7_40_00_000, locality: 'Powai', micromarket: 'Powai', areaSqftMin: 1450, areaSqftMax: 1450, bhkMin: 3, bhkMax: 3, propertyTypes: ['Apartment'] } as never);
    expect(await card()).toMatchObject({ title: '3 BHK Apartment', price: { display: '₹7.4 Cr' }, area: { display: '1,450 sq.ft' }, location: { locality: 'Powai' } });
    expect(await outboxTypes(bare.offerId)).toEqual(['deal_desk.shared.v1']);
  });

  it('refreshes the card when the offer changes', async () => {
    const data = saleOffer();
    await h.event('offer.created.v1', data);
    const ref = ((await (await share([data.offerId])).json()) as { done: { publicId: string }[] }).done[0]?.publicId;
    await h.event('offer.updated.v1', { ...data, salePriceInrMin: 15_00_00_000, salePriceInrMax: 15_00_00_000 });
    const feed = (await (await get('/v1/mandates')).json()) as { items: { ref: string; price: { display: string } }[] };
    expect(feed.items.find((i) => i.ref === ref)?.price.display).toBe('₹15 Cr');
  });
});

describe('preview and feed rules', () => {
  it('previews exactly the card, writes nothing, and says why an offer cannot be shared', async () => {
    const ok = saleOffer();
    const bad = saleOffer({ sourceUnwilling: true });
    await h.event('offer.created.v1', ok);
    await h.event('offer.created.v1', bad);
    const r = await call(h, 'POST', '/v1/deal-desk/preview', await h.staff('Supply agent'), { offerIds: [ok.offerId, bad.offerId] });
    const body = (await r.json()) as { items: { eligible: boolean; shared: boolean; reason: string | null; mandate: { ref: string } | null }[] };
    expect(body.items[0]).toMatchObject({ eligible: true, shared: false, reason: null, mandate: { ref: 'Assigned on share' } });
    expect(body.items[1]).toMatchObject({ eligible: false, reason: 'Owner not willing to work with us', mandate: null });
    const list = (await (await call(h, 'GET', `/v1/deal-desk?offerIds=${ok.offerId}`, await h.staff())).json()) as { items: unknown[] };
    expect(list.items).toEqual([]);
  });

  it('filters the feed by segment and deal type, pages by cursor, and needs a key', async () => {
    const land = saleOffer({ segment: 'Land', propertyTypes: [], landAreaSqft: 108_900, salePriceInrMin: undefined, salePriceInrMax: undefined, yieldPct: undefined } as never);
    await h.event('offer.created.v1', land);
    await share([land.offerId]);
    const lands = (await (await get('/v1/mandates?segment=Land%20%26%20Plots')).json()) as { items: { segment: string; area: { display: string } }[] };
    expect(lands.items.length).toBeGreaterThan(0);
    expect(lands.items.every((i) => i.segment === 'Land & Plots')).toBe(true);
    expect(lands.items[0]?.area.display).toBe('2.5 Acres');

    const p1 = (await (await get('/v1/mandates?limit=1')).json()) as { items: { ref: string }[]; nextCursor: string | null };
    expect(p1.items).toHaveLength(1);
    expect(p1.nextCursor).not.toBeNull();
    const p2 = (await (await get(`/v1/mandates?limit=1&cursor=${p1.nextCursor}`)).json()) as { items: { ref: string }[] };
    expect(p2.items[0]?.ref).not.toBe(p1.items[0]?.ref);
    expect((await get('/v1/mandates?limit=1&segment=Residential&cursor=' + p1.nextCursor)).status).toBe(400);
    expect((await h.app.request('/v1/mandates')).status).toBe(401);
  });
});
