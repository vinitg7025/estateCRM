'use client';
// Settings → General (CR-014 step 1, brief rule 6.8 and §17.1): Pilot mode (Admin only) and Keep crm_notes as notes on
// import. Settings → Export log: every Download Excel with user, time, rows and filters (Admin).
import { useState } from 'react';
import { call, describeError, useResource } from '../lib/api';
import { date } from '../lib/format';
import { Checkbox, usePaged } from '../cards/common';
import { ErrorNote, Loading } from '../cards/Card';
import { Section } from './shared';
import type { TabProps } from './types';

interface TenantSettings {
  pilotMode: boolean;
  keepCrmNotes: boolean;
  version: number;
  updatedAt: string;
}

export function GeneralTab({ shell, editable }: TabProps) {
  const s = useResource<TenantSettings>('/v1/settings/tenant');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  if (s.loading && !s.data) return <Loading />;
  if (!s.data) return <ErrorNote error={s.error} onRetry={s.reload} />;
  const current = s.data;

  const save = async (patch: Partial<Pick<TenantSettings, 'pilotMode' | 'keepCrmNotes'>>) => {
    setBusy(true);
    setError(null);
    try {
      await call('PUT', '/v1/settings/tenant', {
        body: { pilotMode: current.pilotMode, keepCrmNotes: current.keepCrmNotes, ...patch },
        ...(current.version > 0 ? { ifMatch: current.version } : {}),
      });
      shell.toast('Saved. Every screen follows the new setting within a minute.');
      s.reload();
    } catch (e) {
      setError(describeError(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Section
      title="General"
      note="Pilot mode hides phone numbers, emails and names on every screen, turns off the dial and WhatsApp buttons, shows the pilot notice and anonymises new uploads. Turn it off to work with real contacts."
    >
      <fieldset disabled={!editable || busy} style={{ border: 0, padding: 0, margin: 0, display: 'flex', flexDirection: 'column', gap: 8 }}>
        <Checkbox label="Pilot mode (hide contacts)" checked={current.pilotMode} onChange={(v) => void save({ pilotMode: v })} />
        <Checkbox label="Keep crm_notes as notes on import" checked={current.keepCrmNotes} onChange={(v) => void save({ keepCrmNotes: v })} />
      </fieldset>
      {!editable && <p className="small muted">Only an Admin can change these.</p>}
      {current.version > 0 && <p className="small faint">Last changed {date(current.updatedAt, true)}.</p>}
      {error && (
        <p className="small" role="alert">
          {error}
        </p>
      )}
    </Section>
  );
}

interface ExportEntry {
  id: string;
  userName: string;
  at: string;
  rowCount: number;
  screen: string;
  filters: Record<string, string>;
}

export function ExportLogTab() {
  const log = usePaged<ExportEntry>('/v1/export-log', { limit: 50 });
  return (
    <Section title="Export log" note="Every Download Excel: who, when, how many rows and the filters used.">
      {log.error !== undefined && <ErrorNote error={log.error} onRetry={() => void log.reload()} />}
      <table className="inbox-table">
        <thead>
          <tr>
            <th scope="col">When</th>
            <th scope="col">User</th>
            <th scope="col">Rows</th>
            <th scope="col">Screen</th>
            <th scope="col">Filters</th>
          </tr>
        </thead>
        <tbody>
          {log.items.map((e) => (
            <tr key={e.id}>
              <td className="nowrap">{date(e.at, true)}</td>
              <td>{e.userName}</td>
              <td>{e.rowCount.toLocaleString('en-IN')}</td>
              <td>{e.screen}</td>
              <td className="small">
                {Object.entries(e.filters)
                  .map(([k, v]) => `${k}=${v}`)
                  .join(', ') || 'none'}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      {!log.loading && log.items.length === 0 && <p className="small muted">No downloads yet.</p>}
      {log.hasMore && (
        <button type="button" className="btn sm" onClick={() => void log.more()}>
          Load more
        </button>
      )}
    </Section>
  );
}
