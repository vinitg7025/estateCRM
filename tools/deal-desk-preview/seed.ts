// Local demo data for the Deal Desk preview (CR-021). Writes to the LOCAL dev database only:
// a new demo tenant, a website API key and a handful of shared offers. Run from services/listings:
//   pnpm exec tsx ../../tools/deal-desk-preview/seed.ts
import { randomUUID } from 'node:crypto';
import { writeFileSync } from 'node:fs';
import { call, harness, offerData } from '../../services/listings/tests/helpers.js';

const CR = 1_00_00_000;
async function main() {
const h = await harness();
const key = (await (await call(h, 'POST', '/v1/api-keys', await h.staff(), { name: 'deal desk preview' })).json()) as { secret: string };

const base = { propertyTypes: ['Apartment'], market: 'Secondary' as const };
const sale = (price: number, over: object = {}) => ({
  dealType: 'Sale' as const,
  salePriceInrMin: price,
  salePriceInrMax: price,
  rentMonthlyInrMin: undefined,
  rentMonthlyInrMax: undefined,
  ...base,
  ...over,
});
const lease = (rent: number, over: object = {}) => ({ dealType: 'Lease' as const, rentMonthlyInrMin: rent, rentMonthlyInrMax: rent, ...base, ...over });

const offers = [
  sale(34.5 * CR, { bhkMin: 4, bhkMax: 4, areaSqftMin: 3150, areaSqftMax: 3150, locality: 'Pali Hill', micromarket: 'Bandra', furnishing: 'Fully Furnished', floorBand: 'High', parking: 3 }),
  lease(475_000, { bhkMin: 3, bhkMax: 3, areaSqftMin: 1820, areaSqftMax: 1820, locality: 'Worli', micromarket: 'Worli', furnishing: 'Fully Furnished', floorBand: 'High', parking: 2 }),
  sale(42 * CR, { segment: 'Commercial', propertyTypes: ['Shop'], bhkMin: undefined, bhkMax: undefined, areaSqftMin: 3600, areaSqftMax: 3600, locality: 'Linking Road, Bandra West', micromarket: 'Bandra', yieldPct: 6.8, tenancyStatus: 'Tenanted', furnishing: undefined, floorBand: 'Low', parking: 4 }),
  lease(14_800 * 345, { segment: 'Commercial', propertyTypes: ['Office'], bhkMin: undefined, bhkMax: undefined, areaSqftMin: 14800, areaSqftMax: 14800, locality: 'BKC', micromarket: 'BKC', furnishing: 'Warm Shell', floorBand: 'Mid', parking: 15 }),
  sale(14.8 * CR, { segment: 'Land', propertyTypes: ['Plot'], bhkMin: undefined, bhkMax: undefined, areaSqftMin: 18500, areaSqftMax: 18500, locality: 'Mandwa', micromarket: 'Alibaug', city: 'Raigad', furnishing: undefined, floorBand: undefined, parking: undefined }),
  sale(26 * CR, { segment: 'Industrial', propertyTypes: ['Warehouse'], bhkMin: undefined, bhkMax: undefined, areaSqftMin: 60000, areaSqftMax: 60000, locality: 'Bhiwandi', micromarket: 'Bhiwandi', city: 'Thane', yieldPct: 8.2, furnishing: undefined, floorBand: undefined, parking: undefined }),
  sale(7.4 * CR, { bhkMin: 3, bhkMax: 3, areaSqftMin: 1450, areaSqftMax: 1450, locality: 'Powai', micromarket: 'Powai', furnishing: 'Semi Furnished', floorBand: 'Mid', parking: 2 }),
  lease(185_000, { bhkMin: 2, bhkMax: 2, areaSqftMin: 980, areaSqftMax: 980, locality: 'Lower Parel', micromarket: 'Lower Parel', furnishing: 'Fully Furnished', floorBand: 'High', parking: 1 }),
];

const ids: string[] = [];
for (const o of offers) {
  const d = offerData({ offerId: randomUUID(), ...o } as never);
  await h.event('offer.created.v1', d);
  ids.push(d.offerId);
}
const r = await call(h, 'POST', '/v1/deal-desk/share', await h.staff('Manager'), { offerIds: ids });
const out = (await r.json()) as { done: unknown[]; skipped: { offerId: string; reason: string }[] };
console.log(`shared ${out.done.length} of ${ids.length}`, out.skipped);
writeFileSync(`${process.cwd()}/../../tools/deal-desk-preview/.env.local`, `DEAL_DESK_API_KEY=${key.secret}\nLISTINGS_URL=http://127.0.0.1:3005\n`);
await h.close();
}
main().catch((e) => {
  console.error(e);
  process.exit(1);
});
