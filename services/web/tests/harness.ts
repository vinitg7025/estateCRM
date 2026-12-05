// Builds web's HTTP app on the in-memory adapters (contract tests with response validation on, NODE_ENV=test).
import { Settings } from '../src/application/settings';
import type { ExportLogEntry, SettingsStore, TenantSettings } from '../src/application/settings';
import { randomBytes, randomUUID } from 'node:crypto';
import { observe } from '@11e/observability';
import { containsContact } from '@11e/redaction';
import { Sessions } from '../src/application/sessions';
import type { StaffContext } from '../src/application/sessions';
import { Tokens } from '../src/application/tokens';
import { Keyring } from '../src/adapters/crypto';
import { buildApi } from '../src/adapters/http/api';
import type { ApiDeps } from '../src/adapters/http/api';
import type { SupabaseSettings } from '../src/adapters/supabase';
import { JoseSigner } from '../src/adapters/signer';
import { AuditAndNotifications } from '../src/application/audit';
import { Users } from '../src/application/users';
import {
  FakeAuth,
  FakeClock,
  Memory,
  MemoryAudit,
  MemoryClients,
  MemoryKeyStore,
  MemoryNotifications,
  MemoryUow,
  MemoryUsers,
} from './fakes';

export const APP_ORIGIN = 'http://127.0.0.1:3000';
export const CRON_SECRET = randomUUID();
export const SUPABASE: SupabaseSettings = {
  url: 'http://127.0.0.1:1',
  anonKey: 'test-anon',
  serviceRoleKey: undefined,
  secureCookies: false,
};

export interface Parts {
  memory: Memory;
  auth: FakeAuth;
  clock: FakeClock;
  sessions: Sessions;
  tokens: Tokens;
  keyring: Keyring;
  users: Users;
  audit: AuditAndNotifications;
}

export async function harness(extra: Partial<ApiDeps> | ((p: Parts) => Partial<ApiDeps>) = {}) {
  const memory = new Memory();
  const auth = new FakeAuth();
  const clock = new FakeClock(new Date());
  const users = new MemoryUsers(memory);
  const uow = new MemoryUow(memory);
  const sessions = new Sessions({ auth, users, uow, clock });
  const keys = new MemoryKeyStore();
  const signer = new JoseSigner(keys, clock);
  const clients = new MemoryClients();
  const tokens = new Tokens({ signer, keys, clients, clock });
  const keyring = new Keyring(randomBytes(32));
  const onUserChanged = (id: string) => {
    sessions.evict(id);
    tokens.evictUser(id);
  };
  const userAdmin = new Users({
    users,
    uow,
    auth,
    clock,
    hasher: { hash: (email) => keyring.hmac('email-hash', email).toString('hex') },
    onUserChanged,
  });
  const audit = new AuditAndNotifications({
    audit: new MemoryAudit(memory),
    notifications: new MemoryNotifications(memory),
    users,
    clock,
    looksLikePii: containsContact,
  });
  const settingsStore = new MemorySettingsStore();
  const settings = new Settings(settingsStore, true, () => crypto.randomUUID(), () => clock.now());
  const parts: Parts = { memory, auth, clock, sessions, tokens, keyring, users: userAdmin, audit };
  const svc = buildApi({
    db: null,
    obs: observe('web', { level: 'fatal' }),
    sessions,
    tokens,
    signer,
    supabase: SUPABASE,
    appOrigin: APP_ORIGIN,
    cronSecret: CRON_SECRET,
    environment: { name: 'local', pilot: true, vocabularyVersion: null },
    users: userAdmin,
    audit,
    settings,
    ...(typeof extra === 'function' ? extra(parts) : extra),
  });
  const as = (userId: string, init: RequestInit = {}): RequestInit => ({
    ...init,
    headers: {
      authorization: `Bearer token.${userId}`,
      ...(init.headers as Record<string, string> | undefined),
    },
  });
  const staff = (u: { id: string; tenantId: string; role: StaffContext['role']; isDataOperator: boolean }) =>
    ({ tenantId: u.tenantId, userId: u.id, role: u.role, isDataOperator: u.isDataOperator, user: u }) as StaffContext;
  return { ...parts, userRepo: users, uow, keys, signer, clients, svc, app: svc.app, as, staff, settingsStore };
}

/** In-memory tenant settings, Export log and access log (CR-014 step 1). */
export class MemorySettingsStore implements SettingsStore {
  readonly settings = new Map<string, TenantSettings>();
  readonly exports: (ExportLogEntry & { tenantId: string })[] = [];
  readonly views: { tenantId: string; userId: string; subjectType: string; subjectId: string }[] = [];
  readonly events: { tenantId: string; pilotMode: boolean; keepCrmNotes: boolean; version: number }[] = [];
  async get(tenantId: string) {
    return this.settings.get(tenantId);
  }
  async save(tenantId: string, next: { pilotMode: boolean; keepCrmNotes: boolean }, expected: number | null, by: { userId: string }) {
    const cur = this.settings.get(tenantId);
    if ((cur?.version ?? null) !== expected) return 'version-mismatch' as const;
    const row = { ...next, version: (cur?.version ?? 0) + 1, updatedAt: new Date(), updatedBy: by.userId };
    this.settings.set(tenantId, row);
    this.events.push({ tenantId, ...next, version: row.version });
    return row;
  }
  async addExport(tenantId: string, e: ExportLogEntry) {
    this.exports.push({ ...e, tenantId });
  }
  async listExports(tenantId: string, limit: number) {
    return this.exports.filter((e) => e.tenantId === tenantId).reverse().slice(0, limit);
  }
  async recordView(tenantId: string, v: { userId: string; subjectType: string; subjectId: string }) {
    this.views.push({ tenantId, ...v });
  }
}
