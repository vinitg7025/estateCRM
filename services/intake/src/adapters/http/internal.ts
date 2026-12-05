// Internal routes (service tokens; x-callers enforced by libs/auth): batch rows and the migration map for records,
// the crm_notes text of one row for journeys (CR-012). PII, never cached. The response is never logged (the logger has no body fields).
import { toPage } from '@11e/http';
import type { Service } from '@11e/http';
import type { components, operations } from '@11e/contracts/intake';
import type { App } from '../../application/context.js';
import { getBatchRows, getInternalMigrationMap, getRowNote } from '../../application/internal.js';
import type { RawRowRecord } from '../../application/ports.js';
import type { Upload } from '../../domain/upload.js';
import { cursorOf, guard, serviceActor } from './support.js';
import type { SplitUnit } from '../../domain/split-units.js';

type IntakeRow = components['schemas']['IntakeRow'];

/** raw_rows → IntakeRow (Appendix C fields in camelCase + identity and review metadata). */
export function presentIntakeRow(r: RawRowRecord, upload: Upload): IntakeRow {
  const f = { ...r.normalised };
  delete f['reviewReasonCode'];
  delete f['splits'];
  return {
    ...(f as Partial<IntakeRow>),
    rowId: r.id,
    rowNo: r.rowNo,
    sheetName: r.sheetName,
    externalSource: r.externalSource,
    externalRef: r.externalRef,
    parentExternalRef: r.parentExternalRef,
    contentHash: r.contentHash,
    needsReview: r.needsReview,
    reviewReasonCode: r.needsReview
      ? ((r.primaryReasonCode ?? 'other') as IntakeRow['reviewReasonCode'])
      : null,
    sourceType: upload.sourceType,
    captureMode: 'uploaded',
    anonymised: r.anonymised,
  } as IntakeRow;
}

/**
 * CR-014 step 3 (brief §15.2): an ad the CRM split into units reaches records as one row per unit — a child ref
 * "<ref>~u<k>", the ad's ref as parent and "k of n" — each with its own config, locality, area and price and the
 * full ad text. Rows the file split itself are never split again.
 */
export function expandUnits(row: IntakeRow, r: RawRowRecord): IntakeRow[] {
  const units = (r.normalised as { splits?: SplitUnit[] }).splits;
  if (!Array.isArray(units) || units.length < 2) return [row];
  const rent = (row.dealTypes ?? []).includes('Lease') && !(row.dealTypes ?? []).includes('Sale');
  return units.map((u, i) => ({
    ...row,
    externalRef: `${row.externalRef}~u${i + 1}`,
    parentExternalRef: row.externalRef,
    splitIndex: `${i + 1} of ${units.length}`,
    contentHash: `${row.contentHash}:u${i + 1}`,
    ...(u.bhk !== null ? { bhkMin: u.bhk, bhkMax: u.bhk } : {}),
    ...(u.locality ? { locality: u.locality } : {}),
    ...(u.areaSqft !== null ? { areaSqftMin: u.areaSqft, areaSqftMax: null } : {}),
    ...(rent
      ? { rentMonthlyInrMin: u.priceMin, rentMonthlyInrMax: u.priceMax }
      : { salePriceInrMin: u.priceMin, salePriceInrMax: u.priceMax }),
  }));
}

export function registerInternalRoutes(svc: Service<operations>, app: App): void {
  svc.op('internalGetUploadRows', (c, { params, query }) =>
    guard(async () => {
      const actor = serviceActor(c);
      const v = await getBatchRows(app, actor.tenantId, params.uploadId, query.batch);
      c.header('cache-control', 'no-store');
      return c.json({
        uploadId: v.upload.id,
        batchNo: v.batchNo,
        anonymised: v.upload.anonymise,
        vocabularyVersion: v.upload.vocabularyVersion ?? '',
        rows: v.rows.flatMap((r) => expandUnits(presentIntakeRow(r, v.upload), r)),
      });
    }),
  );

  svc.op('internalGetRowNote', (c, { params }) =>
    guard(async () => {
      const actor = serviceActor(c);
      const v = await getRowNote(app, actor.tenantId, params.uploadId, params.rowNo);
      c.header('cache-control', 'no-store');
      return c.json({ uploadId: v.upload.id, uploadCode: v.upload.code, rowNo: v.rowNo, note: v.note });
    }),
  );

  svc.op('internalGetMigrationMap', (c, { params, query }) =>
    guard(async () => {
      const actor = serviceActor(c);
      const limit = Math.min(1000, Math.max(1, query.limit ?? 1000));
      const after = cursorOf(query.cursor, { e: 'number' });
      const rows = await getInternalMigrationMap(app, actor.tenantId, params.uploadId, after?.e, limit);
      const page = toPage(rows, limit, (e) => ({ e: e.entryNo }));
      return c.json({ uploadId: params.uploadId, items: page.items, nextCursor: page.nextCursor });
    }),
  );
}
