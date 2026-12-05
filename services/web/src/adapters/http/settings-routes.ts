// Tenant settings, Export log and record access log endpoints (CR-014 step 1, web.yaml).
import { decodeCursor, encodeCursor, ifMatchVersion, pageLimit } from '@11e/http';
import type { operations } from '@11e/contracts/web';
import type { Service } from '@11e/http';
import type { Settings, TenantSettings } from '../../application/settings';
import { mapped, staffOf } from './security';

const settingsDto = (s: TenantSettings) => ({
  pilotMode: s.pilotMode,
  keepCrmNotes: s.keepCrmNotes,
  version: s.version,
  updatedAt: s.updatedAt.toISOString(),
  updatedBy: s.updatedBy,
});

export function registerSettingsRoutes(svc: Service<operations>, d: { settings: Settings }): void {
  svc.op(
    'getTenantSettings',
    mapped(async (c) => {
      const s = await d.settings.get(staffOf(c).tenantId);
      c.header('etag', String(s.version));
      return c.json(settingsDto(s));
    }),
  );

  svc.op(
    'putTenantSettings',
    mapped(async (c, { body }) => {
      const staff = staffOf(c);
      const s = await d.settings.put(staff, body, ifMatchVersion(c) ?? null, c.get('correlationId'));
      c.header('etag', String(s.version));
      return c.json(settingsDto(s));
    }),
  );

  svc.op(
    'listExportLog',
    mapped(async (c, { query }) => {
      const staff = staffOf(c);
      const size = pageLimit(query.limit);
      const after = decodeCursor<{ a: string; id: string }>(query.cursor);
      const rows = await d.settings.listExports(staff, size + 1, after ? { at: new Date(after.a), id: after.id } : undefined);
      const page = rows.slice(0, size);
      const last = page.at(-1);
      return c.json({
        items: page.map((r) => ({
          id: r.id,
          userId: r.userId,
          userName: r.userName ?? 'Unknown user',
          at: r.at.toISOString(),
          rowCount: r.rowCount,
          screen: r.screen,
          filters: r.filters,
        })),
        nextCursor: rows.length > size && last ? encodeCursor({ a: last.at.toISOString(), id: last.id }) : null,
      });
    }),
  );

  svc.op(
    'recordView',
    mapped(async (c, { body }) => {
      await d.settings.recordView(staffOf(c), body.subjectType, body.subjectId, c.get('correlationId'));
      return c.body(null, 204);
    }),
  );
}
