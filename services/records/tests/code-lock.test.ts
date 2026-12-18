// CR-024: an issued code (INV-03081, DEM-000127, ...) belongs to its record for good, even if the row is deleted by hand
// or the counter is rewound.
import { sql } from 'kysely';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createHarness, readyTenant } from './support/harness.js';
import type { Harness } from './support/harness.js';

let h: Harness;
beforeAll(async () => {
  h = await createHarness();
});
afterAll(() => h.close());

const fails = async (run: () => Promise<unknown>, text: RegExp) => {
  await expect(run()).rejects.toThrow(text);
};

describe('issued codes are locked (CR-024)', () => {
  it('registers every issued code', async () => {
    const t = await readyTenant(h);
    const A = await h.staff(t, 'Admin');
    const created = await h.call('POST', '/v1/properties', A, {
      property: { segment: 'Residential', propertyTypes: ['Apartment'], locality: 'Powai', city: 'Mumbai' },
      offers: [{ dealType: 'Sale', salePriceInrMin: 10_000_000 }],
    });
    const offer = (created.body['offers'] as { id: string; code: string }[])[0] as { id: string; code: string };
    const r = await sql<{ entity: string; entity_id: string }>`select entity, entity_id from issued_codes where tenant_id = ${t} and code = ${offer.code}`.execute(h.db);
    expect(r.rows).toEqual([{ entity: 'offers', entity_id: offer.id }]);
  });

  it('refuses to reuse a code after the record is deleted by hand', async () => {
    const t = await readyTenant(h);
    const A = await h.staff(t, 'Admin');
    const created = await h.call('POST', '/v1/properties', A, {
      property: { segment: 'Residential', propertyTypes: ['Apartment'], locality: 'Powai', city: 'Mumbai' },
      offers: [{ dealType: 'Sale', salePriceInrMin: 10_000_000 }],
    });
    const property = created.body['property'] as { id: string };
    const offer = (created.body['offers'] as { id: string; code: string }[])[0] as { id: string; code: string };
    await sql`delete from offers where id = ${offer.id}`.execute(h.db);
    // the code is still registered to the deleted offer; a new row with it is refused
    await fails(
      () => sql`insert into offers (id, tenant_id, code, property_id, deal_type) values (gen_random_uuid(), ${t}, ${offer.code}, ${property.id}, 'Sale')`.execute(h.db),
      /already issued to another record/,
    );
  });

  it('never releases a registered code and never changes a record code', async () => {
    const t = await readyTenant(h);
    const A = await h.staff(t, 'Admin');
    const created = await h.call('POST', '/v1/properties', A, {
      property: { segment: 'Residential', propertyTypes: ['Apartment'], locality: 'Powai', city: 'Mumbai' },
      offers: [{ dealType: 'Sale', salePriceInrMin: 10_000_000 }],
    });
    const offer = (created.body['offers'] as { id: string; code: string }[])[0] as { id: string; code: string };
    await fails(() => sql`delete from issued_codes where tenant_id = ${t} and code = ${offer.code}`.execute(h.db), /append only/);
    await fails(() => sql`update issued_codes set code = 'INV-99999' where tenant_id = ${t} and code = ${offer.code}`.execute(h.db), /append only/);
    await fails(() => sql`update offers set code = 'INV-99999' where id = ${offer.id}`.execute(h.db), /never changes/);
  });

  it('never lets a counter go back or disappear', async () => {
    const t = await readyTenant(h);
    const A = await h.staff(t, 'Admin');
    await h.call('POST', '/v1/properties', A, {
      property: { segment: 'Residential', propertyTypes: ['Apartment'], locality: 'Powai', city: 'Mumbai' },
      offers: [{ dealType: 'Sale', salePriceInrMin: 10_000_000 }],
    });
    await fails(() => sql`update code_sequences set next_value = 1 where tenant_id = ${t} and prefix = 'INV'`.execute(h.db), /cannot go back/);
    await fails(() => sql`delete from code_sequences where tenant_id = ${t} and prefix = 'INV'`.execute(h.db), /never deleted/);
  });
});
