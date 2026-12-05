// CR-014 step 1: tenant settings (Pilot mode, Keep crm_notes; Admin only, If-Match), /v1/me follows Pilot mode, the
// record access log and the Export log list.
import { describe, expect, it } from 'vitest';
import { makeUser } from './fakes';
import { harness } from './harness';

const put = (body: unknown, ifMatch?: string) => ({
  method: 'PUT',
  headers: { 'content-type': 'application/json', origin: 'http://localhost:3000', ...(ifMatch ? { 'if-match': ifMatch } : {}) },
  body: JSON.stringify(body),
});

describe('tenant settings', () => {
  it('defaults, Admin-only change with If-Match, event per change, and /v1/me pilot follows it', async () => {
    const h = await harness();
    const admin = h.memory.add(makeUser({ role: 'Admin' }));
    const agent = h.memory.add(makeUser({ role: 'Supply agent' }));
    const first = await h.app.request('/v1/settings/tenant', h.as(agent.id));
    expect(first.status).toBe(200);
    expect(await first.json()).toMatchObject({ pilotMode: true, keepCrmNotes: false, version: 0 });
    expect((await h.app.request('/v1/settings/tenant', h.as(agent.id, put({ pilotMode: false, keepCrmNotes: true })))).status).toBe(403);
    const saved = await h.app.request('/v1/settings/tenant', h.as(admin.id, put({ pilotMode: false, keepCrmNotes: true })));
    expect(saved.status).toBe(200);
    expect(await saved.json()).toMatchObject({ pilotMode: false, keepCrmNotes: true, version: 1 });
    expect(h.settingsStore.events).toEqual([expect.objectContaining({ pilotMode: false, keepCrmNotes: true, version: 1 })]);
    const me = await (await h.app.request('/v1/me', h.as(agent.id))).json();
    expect(me.environment.pilot).toBe(false);
    // a second change needs the current version
    expect((await h.app.request('/v1/settings/tenant', h.as(admin.id, put({ pilotMode: true, keepCrmNotes: true })))).status).toBe(412);
    expect((await h.app.request('/v1/settings/tenant', h.as(admin.id, put({ pilotMode: true, keepCrmNotes: true }, '"0"')))).status).toBe(412);
    const again = await h.app.request('/v1/settings/tenant', h.as(admin.id, put({ pilotMode: true, keepCrmNotes: true }, '"1"')));
    expect(await again.json()).toMatchObject({ pilotMode: true, version: 2 });
  });

  it('record views go to the access log; the Export log is Admin only', async () => {
    const h = await harness();
    const admin = h.memory.add(makeUser({ role: 'Admin' }));
    const agent = h.memory.add(makeUser({ role: 'Demand agent' }));
    const subjectId = crypto.randomUUID();
    const r = await h.app.request(
      '/v1/me/record-views',
      h.as(agent.id, { method: 'POST', headers: { 'content-type': 'application/json', origin: 'http://localhost:3000' }, body: JSON.stringify({ subjectType: 'offer', subjectId }) }),
    );
    expect(r.status).toBe(204);
    expect(h.settingsStore.views).toEqual([expect.objectContaining({ userId: agent.id, subjectType: 'offer', subjectId })]);
    expect((await h.app.request('/v1/export-log', h.as(agent.id))).status).toBe(403);
    const log = await h.app.request('/v1/export-log', h.as(admin.id));
    expect(log.status).toBe(200);
    expect(await log.json()).toEqual({ items: [], nextCursor: null });
  });
});
