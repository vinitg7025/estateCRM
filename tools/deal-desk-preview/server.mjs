// Local Deal Desk preview (CR-021). Serves the page and proxies the CRM feed so the API key stays server side.
//   node server.mjs        then open http://127.0.0.1:3010/deal-desk
// Env (from .env.local written by seed.ts): DEAL_DESK_API_KEY, LISTINGS_URL. PORT defaults to 3010.
import { createServer } from 'node:http';
import { appendFileSync, readFileSync, existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const envFile = join(here, '.env.local');
if (existsSync(envFile)) {
  for (const line of readFileSync(envFile, 'utf8').split('\n')) {
    const m = /^([A-Z_]+)=(.*)$/.exec(line.trim());
    if (m && !(m[1] in process.env)) process.env[m[1]] = m[2];
  }
}
const KEY = process.env.DEAL_DESK_API_KEY ?? '';
const UPSTREAM = (process.env.LISTINGS_URL ?? 'http://127.0.0.1:3005').replace(/\/$/, '');
const PORT = Number(process.env.PORT ?? 3010);
const page = () => readFileSync(join(here, 'index.html'), 'utf8');
const send = (res, status, body, type = 'application/json') => {
  res.writeHead(status, { 'content-type': type, 'x-robots-tag': 'noindex, nofollow', 'cache-control': 'no-store' });
  res.end(typeof body === 'string' ? body : JSON.stringify(body));
};

createServer(async (req, res) => {
  const url = new URL(req.url ?? '/', 'http://local');
  try {
    if (req.method === 'GET' && (url.pathname === '/' || url.pathname === '/deal-desk')) return send(res, 200, page(), 'text/html; charset=utf-8');
    if (req.method === 'GET' && url.pathname === '/api/deal-desk') {
      if (!KEY) return send(res, 503, { error: 'DEAL_DESK_API_KEY is not set; run seed.ts' });
      const q = new URLSearchParams();
      for (const k of ['segment', 'dealType', 'cursor', 'limit']) if (url.searchParams.get(k)) q.set(k, url.searchParams.get(k));
      const up = await fetch(`${UPSTREAM}/v1/mandates?${q}`, { headers: { 'x-api-key': KEY }, signal: AbortSignal.timeout(4000) });
      return send(res, up.status, await up.text());
    }
    if (req.method === 'GET' && url.pathname === '/api/config') return send(res, 200, { whatsapp: (process.env.DESK_WHATSAPP ?? '').replace(/\D/g, '') });
    if (req.method === 'POST' && url.pathname === '/api/express-interest') {
      let raw = '';
      for await (const c of req) raw += c;
      const b = JSON.parse(raw || '{}');
      const clean = (v, n) => String(v ?? '').trim().slice(0, n);
      const ROLES = ['Channel Partner / Broker', 'Direct Buyer / Tenant', 'Family Office / Investor'];
      const lead = { ref: clean(b.ref, 20), name: clean(b.name, 120), whatsapp: clean(b.whatsapp, 30), role: clean(b.role, 40), note: clean(b.note, 1000) };
      if (!lead.ref || !lead.name || !/^[+\d][\d\s-]{7,}$/.test(lead.whatsapp) || !ROLES.includes(lead.role)) return send(res, 400, { error: 'Name, a valid WhatsApp number and a role are needed.' });
      appendFileSync(join(here, 'interest.local.jsonl'), JSON.stringify({ ...lead, at: new Date().toISOString() }) + '\n');
      return send(res, 200, { ok: true });
    }
    send(res, 404, { error: 'not found' });
  } catch (e) {
    send(res, 502, { error: 'The Deal Desk could not be reached.', detail: String(e?.message ?? e) });
  }
}).listen(PORT, '127.0.0.1', () => console.log(`Deal Desk preview: http://127.0.0.1:${PORT}/deal-desk  (feed ${UPSTREAM})`));
