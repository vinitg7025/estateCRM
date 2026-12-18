# Deal Desk preview (CR-021, local only)

A standalone page that reads the CRM's masked feed (`GET /v1/mandates`) so you can judge the Deal Desk before touching the website.

1. Dev stack running (`pnpm exec turbo run dev`), listings on 3005.
2. Seed demo data and a website API key (local DB only; writes `.env.local` here):
   `cd services/listings && pnpm exec tsx ../../tools/deal-desk-preview/seed.ts`
3. `node tools/deal-desk-preview/server.mjs`, open http://127.0.0.1:3010/deal-desk

The server holds the API key and proxies the feed. Express Interest saves to `interest.local.jsonl` (ignored by git); nothing is sent anywhere.
When you are happy, `index.html` and the proxy in `server.mjs` map directly onto the website's `DealDesk.tsx` and `api/deal-desk.ts`.
