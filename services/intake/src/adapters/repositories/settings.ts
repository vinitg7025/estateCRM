// Tenant settings copy and the Inbox review-item closing (CR-014 step 1).
import { sql } from '@11e/db';
import type { Kysely, Transaction } from '@11e/db';
import type { SettingsRepository } from '../../application/ports.js';
import type { IntakeDb } from '../db.js';

type Db = Kysely<IntakeDb> | Transaction<IntakeDb>;

export function settingsRepository(db: Db): SettingsRepository {
  return {
    async get(tenantId) {
      const r = await db.selectFrom('tenant_settings').selectAll().where('tenant_id', '=', tenantId).executeTakeFirst();
      return r ? { pilotMode: r.pilot_mode, keepCrmNotes: r.keep_crm_notes, sourceVersion: r.source_version } : undefined;
    },
    async put(tenantId, s) {
      await db
        .insertInto('tenant_settings')
        .values({ tenant_id: tenantId, pilot_mode: s.pilotMode, keep_crm_notes: s.keepCrmNotes, source_version: s.sourceVersion })
        .onConflict((oc) =>
          oc
            .column('tenant_id')
            .doUpdateSet({ pilot_mode: s.pilotMode, keep_crm_notes: s.keepCrmNotes, source_version: s.sourceVersion, updated_at: sql`now()` })
            .where('tenant_settings.source_version', '<', s.sourceVersion),
        )
        .execute();
    },
    async closeReviewByRef(tenantId, externalRef, by, at) {
      const r = await db
        .updateTable('review_items')
        .set({
          status: 'resolved',
          resolution: JSON.stringify({ action: 'inbox' }) as never,
          note: 'Set from the Inbox',
          resolved_by: by,
          resolved_at: at,
          version: sql`version + 1`,
          updated_at: at,
        })
        .where('tenant_id', '=', tenantId)
        .where('external_ref', '=', externalRef)
        .where('status', '=', 'open')
        .executeTakeFirst();
      return Number(r.numUpdatedRows ?? 0);
    },
  };
}
