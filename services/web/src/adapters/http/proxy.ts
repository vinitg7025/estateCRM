// Gateway routes on web's Hono app (web LLD §4.3): every /v1 path that is not one of web's own operations, and the
// public proposal page /p/{token}. Registered after the own operations, so those always win.
import type { Hono } from 'hono';
import { HttpError } from '@11e/http';
import type { ServiceContext, ServiceEnv } from '@11e/http';
import { MAX_BODY_BYTES } from '../../application/gateway';
import type { Gateway } from '../../application/gateway';
import { exportFilters } from '../../application/settings';
import type { Settings } from '../../application/settings';
import type { StaffContext } from '../../application/sessions';
import type { Keyring } from '../crypto';
import { authenticateStaff, toHttpError } from './security';
import type { StaffAuthDeps } from './security';

export interface GatewayRouteDeps {
  gateway: Gateway;
  staffAuth: StaffAuthDeps;
  keyring: Keyring;
  /** Export log (CR-014 step 1): set by buildApi. */
  settings?: Settings | undefined;
}

function clientIp(c: ServiceContext): string {
  const fwd = c.req.header('x-forwarded-for')?.split(',')[0]?.trim();
  return fwd || c.req.header('x-real-ip') || 'unknown';
}

async function readBody(c: ServiceContext): Promise<Uint8Array<ArrayBuffer> | null> {
  if (c.req.method === 'GET' || c.req.method === 'HEAD') return null;
  const declared = Number(c.req.header('content-length') ?? 0);
  if (declared > MAX_BODY_BYTES) throw new HttpError(413, 'payload-too-large');
  const buf = new Uint8Array(await c.req.arrayBuffer());
  if (buf.byteLength > MAX_BODY_BYTES) throw new HttpError(413, 'payload-too-large');
  return buf.byteLength ? buf : null;
}

const isInboxExport = (method: string, url: URL) =>
  method === 'GET' && url.pathname === '/v1/inbox' && url.searchParams.get('export') === 'true';

/** Download Excel from the Inbox: one Export log entry with the real row count (the page is ≤ 1,000 rows). */
async function logExport(res: Response, staff: StaffContext, url: URL, settings: Settings): Promise<Response> {
  const text = await res.text();
  let rows = 0;
  try {
    rows = ((JSON.parse(text) as { items?: unknown[] }).items ?? []).length;
  } catch {
    /* not JSON: logged with 0 rows */
  }
  await settings.logExport(staff, rows, 'inbox', exportFilters(url.searchParams));
  const headers = new Headers(res.headers);
  headers.delete('content-length');
  return new Response(text, { status: res.status, headers });
}

export function registerGateway(app: Hono<ServiceEnv>, deps: GatewayRouteDeps): void {
  const handler = async (c: ServiceContext) => {
    const url = new URL(c.req.url);
    const route = deps.gateway.target(url.pathname);
    // web's own paths reach here only for methods the contract doesn't define.
    if (route?.service === 'web') throw new HttpError(404, 'not-found');
    if (!route) throw new HttpError(404, 'route-not-found');
    const cookies: string[] = [];
    let staff: StaffContext | undefined;
    try {
      const res = await deps.gateway.handle(
        {
          method: c.req.method,
          path: url.pathname,
          search: url.search,
          headers: c.req.raw.headers,
          body: await readBody(c),
          correlationId: c.get('correlationId'),
          clientKey: deps.keyring.hmac('ip-hash', clientIp(c)).toString('hex'),
        },
        async () => (staff = await authenticateStaff(c, deps.staffAuth, cookies)),
      );
      for (const sc of cookies) res.headers.append('set-cookie', sc);
      if (staff && deps.settings && isInboxExport(c.req.method, url) && res.status === 200) return await logExport(res, staff, url, deps.settings);
      return res;
    } catch (err) {
      throw toHttpError(err);
    }
  };
  app.all('/v1/*', handler);
  app.get('/p/*', handler);
}
