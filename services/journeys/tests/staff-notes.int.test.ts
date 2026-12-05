// CR-015 C15-4: notes on a record — added and listed newest first, signed, editable by the author for 24 hours,
// never by someone else; note.added.v1 carries no text.
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { EventDataMap } from '@11e/contracts/events';
import { ensureMigrated, harness, ids } from './helpers.js';

const h = harness();
const agent = ids();
const other = ids();
beforeAll(async () => {
  await ensureMigrated();
  h.clock.day('2026-10-01');
  await h.deliver('user.changed.v1', { userId: agent, role: 'Supply agent', active: true, displayName: 'Asha' }, { aggregateId: agent });
  await h.deliver('user.changed.v1', { userId: other, role: 'Demand agent', active: true }, { aggregateId: other });
});
afterAll(() => h.close());

async function offer() {
  const data: EventDataMap['offer.created.v1'] = { offerId: ids(), code: `INV-8${String(Math.floor(Math.random() * 9000) + 1000)}`, propertyId: ids(), dealType: 'Sale', segment: 'Residential', micromarket: 'Worli', ownerUserId: agent };
  await h.deliver('offer.created.v1', data, { aggregateId: data.offerId });
  return data;
}

describe('notes (CR-015)', () => {
  it('adds, lists newest first, edits within 24 hours and refuses another person or a late change', async () => {
    const o = await offer();
    const me = await h.as(agent, 'Supply agent');
    const first = await me.post('/v1/notes', { subjectType: 'offer', subjectId: o.offerId, text: 'Owner prefers calls after 6 pm' }, { 'idempotency-key': randomUUID() });
    expect(first.status).toBe(201);
    expect(first.body).toMatchObject({ source: 'staff', text: 'Owner prefers calls after 6 pm', authorUserId: agent, editable: true });
    h.clock.set('2026-10-01T06:00:00.000Z');
    await me.post('/v1/notes', { subjectType: 'offer', subjectId: o.offerId, text: 'Sent photos on WhatsApp' }, { 'idempotency-key': randomUUID() });
    const list = await me.get(`/v1/notes?subjectType=offer&subjectId=${o.offerId}`);
    expect((list.body.items as { text: string }[]).map((n) => n.text)).toEqual(['Sent photos on WhatsApp', 'Owner prefers calls after 6 pm']);

    const id = String(first.body['id']);
    const them = await h.as(other, 'Demand agent');
    expect((await them.patch(`/v1/notes/${id}`, { text: 'changed' })).status).toBe(403);
    const edited = await me.patch(`/v1/notes/${id}`, { text: 'Owner prefers calls after 7 pm' });
    expect(edited.status).toBe(200);
    expect(edited.body['editedAt']).not.toBeNull();

    h.clock.set('2026-10-02T06:00:00.000Z');
    expect((await me.del(`/v1/notes/${id}`)).status).toBe(409);
    const events = await h.outbox('note.added.v1');
    expect(events.length).toBeGreaterThanOrEqual(2);
    expect(JSON.stringify(events)).not.toContain('Owner prefers');
  });

  it('the author deletes a note within 24 hours; it leaves the list', async () => {
    h.clock.set('2026-10-01T06:00:00.000Z');
    const o = await offer();
    const me = await h.as(agent, 'Supply agent');
    const made = await me.post('/v1/notes', { subjectType: 'offer', subjectId: o.offerId, text: 'typed by mistake' }, { 'idempotency-key': randomUUID() });
    expect(made.status).toBe(201);
    const gone = await me.del(`/v1/notes/${String(made.body['id'])}`);
    expect(gone.status).toBeGreaterThanOrEqual(200);
    expect(gone.status).toBeLessThan(300);
    const list = await me.get(`/v1/notes?subjectType=offer&subjectId=${o.offerId}`);
    expect((list.body.items as { text: string }[]).map((n) => n.text)).not.toContain('typed by mistake');
  });

  it('rejects an empty note and an unknown record', async () => {
    const me = await h.as(agent, 'Supply agent');
    expect((await me.post('/v1/notes', { subjectType: 'offer', subjectId: ids(), text: 'x' }, { 'idempotency-key': randomUUID() })).status).toBe(404);
    const o = await offer();
    expect((await me.post('/v1/notes', { subjectType: 'offer', subjectId: o.offerId, text: '   ' }, { 'idempotency-key': randomUUID() })).status).toBe(400);
  });
});
