'use client';
// Rejected rows (developer brief B11, rule 12.4; CR-014 step 1): every upload with rejected rows, so the owner can
// decide on them, with a download of the original cells and the reason per row (intake getRejectedRowsLink).
import { useState } from 'react';
import { call, describeError, useResource } from '../lib/api';
import { date } from '../lib/format';

interface Upload {
  id: string;
  code: string;
  fileName: string;
  status: string;
  counts: { read: number; rejected: number };
  completedAt: string | null;
}

export function RejectedRows() {
  const uploads = useResource<{ items: Upload[] }>('/v1/uploads', { limit: 50, status: 'completed' });
  const [msg, setMsg] = useState<string | null>(null);
  const withRejects = (uploads.data?.items ?? []).filter((u) => u.counts.rejected > 0);
  const download = async (u: Upload) => {
    setMsg(null);
    try {
      const link = (await call<{ url: string; rowCount: number }>('GET', `/v1/uploads/${u.id}/rejected-rows`)).data;
      window.open(link.url, '_blank', 'noopener');
      setMsg(`Downloading ${link.rowCount.toLocaleString('en-IN')} rejected rows of ${u.code}.`);
    } catch (e) {
      setMsg(describeError(e));
    }
  };
  return (
    <section aria-label="Rejected rows" style={{ marginTop: 16 }}>
      <h3 className="slabel">Rejected rows</h3>
      {withRejects.length === 0 ? (
        <p className="small muted">{uploads.loading ? 'Loading…' : 'No upload has rejected rows.'}</p>
      ) : (
        <table className="inbox-table">
          <thead>
            <tr>
              <th scope="col">Upload</th>
              <th scope="col">File</th>
              <th scope="col">Finished</th>
              <th scope="col">Rows read</th>
              <th scope="col">Rejected</th>
              <th scope="col" />
            </tr>
          </thead>
          <tbody>
            {withRejects.map((u) => (
              <tr key={u.id}>
                <td className="mono">{u.code}</td>
                <td>{u.fileName}</td>
                <td className="nowrap">{u.completedAt ? date(u.completedAt, true) : ''}</td>
                <td>{u.counts.read.toLocaleString('en-IN')}</td>
                <td>{u.counts.rejected.toLocaleString('en-IN')}</td>
                <td>
                  <button type="button" className="btn sm" onClick={() => void download(u)}>
                    Download with reasons
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {msg && (
        <p className="small" role="status">
          {msg}
        </p>
      )}
    </section>
  );
}
