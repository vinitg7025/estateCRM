// Point the Deal Desk preview at a real tenant: creates a website API key for TENANT_ID (default: the local dev tenant)
// and writes it to .env.local. Local DB only. Run from services/listings:
//   pnpm exec tsx ../../tools/deal-desk-preview/key.ts
import { writeFileSync } from 'node:fs';
import { call, harness } from '../../services/listings/tests/helpers.js';

async function main() {
  const tenant = process.env['TENANT_ID'] ?? '11e00000-0000-4000-8000-000000000001';
  const h = await harness();
  const r = await call(h, 'POST', '/v1/api-keys', await h.staff('Admin', { tenant }), { name: 'deal desk preview' });
  if (r.status >= 300) throw new Error(`key creation failed: ${r.status} ${await r.text()}`);
  const { secret } = (await r.json()) as { secret: string };
  writeFileSync(`${process.cwd()}/../../tools/deal-desk-preview/.env.local`, `DEAL_DESK_API_KEY=${secret}\nLISTINGS_URL=http://127.0.0.1:3005\n`);
  console.log(`key for tenant ${tenant} written`);
  await h.close();
}
main().catch((e) => {
  console.error(e);
  process.exit(1);
});
