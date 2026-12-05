// Tenant settings, Export log and record access log (CR-014 step 1, PRD §5.6.5). Pilot mode masks contacts on every
// screen; the owning services learn it from tenant.settings_changed.v1. No domain rules beyond defaults and versions.
import { WebError } from '../domain/errors';
import type { StaffContext } from './sessions';

export interface TenantSettings {
  pilotMode: boolean;
  keepCrmNotes: boolean;
  version: number;
  updatedAt: Date;
  updatedBy: string | null;
}

export interface ExportLogEntry {
  id: string;
  userId: string;
  at: Date;
  rowCount: number;
  screen: 'inbox' | 'chat' | 'other';
  filters: Record<string, string>;
  /** Filled on reads. */
  userName?: string | null;
}

export interface SettingsStore {
  get(tenantId: string): Promise<TenantSettings | undefined>;
  /** Saves (insert or version-checked update), writes tenant.settings_changed.v1 and the audit entry in one transaction. */
  save(
    tenantId: string,
    next: { pilotMode: boolean; keepCrmNotes: boolean },
    expectedVersion: number | null,
    by: { userId: string; correlationId: string },
  ): Promise<TenantSettings | 'version-mismatch'>;
  addExport(tenantId: string, e: ExportLogEntry): Promise<void>;
  listExports(tenantId: string, limit: number, after?: { at: Date; id: string }): Promise<ExportLogEntry[]>;
  recordView(tenantId: string, v: { userId: string; subjectType: string; subjectId: string; correlationId: string }): Promise<void>;
}

/** Filters worth keeping in the Export log: everything but free text, which becomes its length (may hold PII). */
export function exportFilters(search: URLSearchParams): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [k, v] of search) {
    if (k === 'cursor' || k === 'export' || k === 'limit') continue;
    if (k === 'q') out['qLength'] = String(v.length);
    else if (k === 'ids') out['ids'] = String(search.getAll('ids').length);
    else out[k] = (k in out ? `${out[k]},` : '') + v.slice(0, 200);
  }
  return out;
}

export class Settings {
  constructor(
    private readonly store: SettingsStore,
    private readonly pilotDefault: boolean,
    private readonly ids: () => string,
    private readonly now: () => Date,
  ) {}

  async get(tenantId: string): Promise<TenantSettings> {
    return (
      (await this.store.get(tenantId)) ?? {
        pilotMode: this.pilotDefault,
        keepCrmNotes: false,
        version: 0,
        updatedAt: new Date(0),
        updatedBy: null,
      }
    );
  }

  async put(staff: StaffContext, body: { pilotMode: boolean; keepCrmNotes: boolean }, ifMatch: number | null, correlationId: string) {
    const current = await this.get(staff.tenantId);
    if (ifMatch === null && current.version > 0) throw new WebError('version-mismatch', 'If-Match (the settings version) is required');
    if (ifMatch !== null && ifMatch !== current.version) throw new WebError('version-mismatch');
    if (current.version > 0 && current.pilotMode === body.pilotMode && current.keepCrmNotes === body.keepCrmNotes) return current;
    const r = await this.store.save(staff.tenantId, body, current.version > 0 ? current.version : null, { userId: staff.userId, correlationId });
    if (r === 'version-mismatch') throw new WebError('version-mismatch');
    return r;
  }

  logExport(staff: StaffContext, rowCount: number, screen: ExportLogEntry['screen'], filters: Record<string, string>) {
    return this.store.addExport(staff.tenantId, { id: this.ids(), userId: staff.userId, at: this.now(), rowCount, screen, filters });
  }

  listExports(staff: StaffContext, limit: number, after?: { at: Date; id: string }) {
    return this.store.listExports(staff.tenantId, limit, after);
  }

  recordView(staff: StaffContext, subjectType: string, subjectId: string, correlationId: string) {
    return this.store.recordView(staff.tenantId, { userId: staff.userId, subjectType, subjectId, correlationId });
  }
}
