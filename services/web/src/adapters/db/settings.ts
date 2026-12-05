// Tenant settings and Export log repositories (CR-014 step 1). Saving writes tenant.settings_changed.v1 to the outbox
// and an audit entry in the same transaction (CLAUDE.md §3.4).
import { tenantScope, withTransaction } from '@11e/db';
import type { Kysely } from '@11e/db';
import { writeEvent } from '@11e/outbox';
import { eventTrace } from '@11e/observability';
import type { ExportLogEntry, SettingsStore, TenantSettings } from '../../application/settings';
import { appendAudit } from './audit';
import type { WebDb } from './schema';

const toSettings = (r: { pilot_mode: boolean; keep_crm_notes: boolean; version: number; updated_at: Date; updated_by: string | null }): TenantSettings => ({
  pilotMode: r.pilot_mode,
  keepCrmNotes: r.keep_crm_notes,
  version: r.version,
  updatedAt: r.updated_at,
  updatedBy: r.updated_by,
});

export class DbSettingsStore implements SettingsStore {
  constructor(private readonly db: Kysely<WebDb>) {}

  async get(tenantId: string) {
    const r = await this.db.selectFrom('tenant_settings').selectAll().where('tenant_id', '=', tenantId).executeTakeFirst();
    return r ? toSettings(r) : undefined;
  }

  save(
    tenantId: string,
    next: { pilotMode: boolean; keepCrmNotes: boolean },
    expectedVersion: number | null,
    by: { userId: string; correlationId: string },
  ): Promise<TenantSettings | 'version-mismatch'> {
    return withTransaction(this.db, async (trx) => {
      let row;
      if (expectedVersion === null) {
        row = await trx
          .insertInto('tenant_settings')
          .values({ tenant_id: tenantId, pilot_mode: next.pilotMode, keep_crm_notes: next.keepCrmNotes, version: 1, updated_by: by.userId })
          .onConflict((oc) => oc.column('tenant_id').doNothing())
          .returningAll()
          .executeTakeFirst();
      } else {
        row = await trx
          .updateTable('tenant_settings')
          .set({ pilot_mode: next.pilotMode, keep_crm_notes: next.keepCrmNotes, version: expectedVersion + 1, updated_by: by.userId, updated_at: new Date() })
          .where('tenant_id', '=', tenantId)
          .where('version', '=', expectedVersion)
          .returningAll()
          .executeTakeFirst();
      }
      if (!row) return 'version-mismatch' as const;
      await writeEvent(trx, {
        eventType: 'tenant.settings_changed.v1',
        tenantId,
        aggregateType: 'tenant_settings',
        aggregateId: tenantId,
        aggregateVersion: row.version,
        data: { pilotMode: row.pilot_mode, keepCrmNotes: row.keep_crm_notes, changedBy: by.userId },
        correlationId: by.correlationId,
        producer: 'web',
        ...eventTrace(),
      });
      await appendAudit(trx, {
        tenantId,
        occurredAt: new Date(),
        producer: 'web',
        action: 'settings_changed',
        actorUserId: by.userId,
        subjectType: 'tenant_settings',
        subjectId: tenantId,
        via: 'ui',
        details: { pilotMode: String(row.pilot_mode), keepCrmNotes: String(row.keep_crm_notes), version: String(row.version) },
        correlationId: by.correlationId,
      });
      return toSettings(row);
    });
  }

  async addExport(tenantId: string, e: ExportLogEntry) {
    await tenantScope(this.db, tenantId)
      .insertInto('export_log', { id: e.id, user_id: e.userId, at: e.at, row_count: e.rowCount, screen: e.screen, filters: JSON.stringify(e.filters) })
      .execute();
  }

  async listExports(tenantId: string, limit: number, after?: { at: Date; id: string }) {
    let q = this.db
      .selectFrom('export_log as e')
      .leftJoin('users as u', (j) => j.onRef('u.id', '=', 'e.user_id').onRef('u.tenant_id', '=', 'e.tenant_id'))
      .select(['e.id', 'e.user_id', 'e.at', 'e.row_count', 'e.screen', 'e.filters', 'u.display_name'])
      .where('e.tenant_id', '=', tenantId);
    if (after) q = q.where((eb) => eb.or([eb('e.at', '<', after.at), eb.and([eb('e.at', '=', after.at), eb('e.id', '<', after.id)])]));
    const rows = await q.orderBy('e.at', 'desc').orderBy('e.id', 'desc').limit(limit).execute();
    return rows.map((r) => ({
      id: r.id,
      userId: r.user_id,
      at: r.at,
      rowCount: r.row_count,
      screen: r.screen as ExportLogEntry['screen'],
      filters: r.filters ?? {},
      userName: r.display_name,
    }));
  }

  recordView(tenantId: string, v: { userId: string; subjectType: string; subjectId: string; correlationId: string }) {
    return withTransaction(this.db, async (trx) => {
      await appendAudit(trx, {
        tenantId,
        occurredAt: new Date(),
        producer: 'web',
        action: 'record_viewed',
        actorUserId: v.userId,
        subjectType: v.subjectType,
        subjectId: v.subjectId,
        via: 'ui',
        correlationId: v.correlationId,
      });
    });
  }
}
