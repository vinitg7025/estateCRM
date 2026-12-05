'use client';
// Listings screen (CR-014 step 4, brief §11.3): what is live on the website. Tiles, one row per listed offer, Show price
// and Show photos switches, and bulk Take down / Upgrade to With details / Download Excel. Publications come from
// listings; the row details (type, place, price, phone, score) from the records Inbox projection.
import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { call, describeError, newIdempotencyKey, notifyDataChanged, useDataVersion } from '../lib/api';
import { date } from '../lib/format';
import type { Row } from '../inbox/InboxView';
import { areaText, displayPhone, downloadCsv, priceText, waLink } from '../inbox/format';
import { useShell } from '../shell/ShellProvider';

interface Publication {
  subjectId: string;
  code: string;
  level: 'Private' | 'Anonymous' | 'Public';
  lifeStage: string | null;
  publishedAt?: string | null;
  views?: number;
  showPrice?: boolean;
  showPhotos?: boolean;
  verified?: boolean;
  publicId: string | null;
}

const LEVEL_WORD: Record<string, string> = { Anonymous: 'Anonymous', Public: 'With details' };

export function ListingsView() {
  const shell = useShell();
  const version = useDataVersion();
  const [pubs, setPubs] = useState<Publication[]>([]);
  const [rows, setRows] = useState<Map<string, Row>>(new Map());
  const [enquiries, setEnquiries] = useState<number | null>(null);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setError(null);
    try {
      const live: Publication[] = [];
      for (const level of ['Anonymous', 'Public'] as const) {
        let cursor: string | null = null;
        for (let i = 0; i < 10; i++) {
          const page: { items: Publication[]; nextCursor: string | null } = (
            await call<{ items: Publication[]; nextCursor: string | null }>('GET', '/v1/publications', {
              query: { subjectType: 'offer', level, limit: 100, ...(cursor ? { cursor } : {}) },
            })
          ).data;
          live.push(...page.items);
          cursor = page.nextCursor;
          if (!cursor) break;
        }
      }
      setPubs(live);
      const details = new Map<string, Row>();
      for (let i = 0; i < live.length; i += 100) {
        const ids = live.slice(i, i + 100).map((p) => p.subjectId);
        const r = await call<{ items: Row[] }>('GET', '/v1/inbox', { query: { ids, limit: 100, includeNotRelevant: true } });
        for (const row of r.data.items) details.set(row.id, row);
      }
      setRows(details);
      const tiles = await call<{ enquiriesToCall?: number }>('GET', '/v1/inbox/tiles').catch(() => null);
      setEnquiries(tiles?.data.enquiriesToCall ?? null);
    } catch (e) {
      setError(describeError(e));
    }
  }, []);
  useEffect(() => {
    void load();
  }, [load, version]);

  const anon = pubs.filter((p) => p.level === 'Anonymous').length;
  const withDetails = pubs.filter((p) => p.level === 'Public').length;
  const verifiedShare = pubs.length ? Math.round((100 * pubs.filter((p) => p.verified).length) / pubs.length) : 0;
  const chosen = pubs.filter((p) => selected.has(p.subjectId));

  async function bulk(action: 'take_down' | 'upgrade') {
    setBusy(true);
    setNote(null);
    try {
      const r = await call<{ done: string[]; skipped: { offerId: string; reason: string }[] }>('POST', '/v1/publications/bulk', {
        body: { action, offerIds: chosen.map((p) => p.subjectId) },
        idempotencyKey: newIdempotencyKey(),
      });
      const code = new Map(pubs.map((p) => [p.subjectId, p.code]));
      const word = action === 'take_down' ? 'taken down' : 'upgraded to With details';
      setNote(
        `${r.data.done.length} ${word}.${r.data.skipped.length ? ` Skipped: ${r.data.skipped.map((x) => `${code.get(x.offerId)}: ${x.reason}`).join('; ')}` : ''}`,
      );
      setSelected(new Set());
      notifyDataChanged();
      await load();
    } catch (e) {
      setNote(describeError(e));
    } finally {
      setBusy(false);
    }
  }

  async function toggle(p: Publication, key: 'showPrice' | 'showPhotos', value: boolean) {
    try {
      await call('PUT', `/v1/offers/${p.subjectId}/publication`, { body: { level: p.level, [key]: value } });
      await load();
    } catch (e) {
      shell.toast(describeError(e));
    }
  }

  async function download() {
    const r = await call<{ items: Row[] }>('GET', '/v1/inbox', {
      query: { export: true, limit: 1000, ids: chosen.map((p) => p.subjectId), includeNotRelevant: true },
    });
    downloadCsv(r.data.items as unknown as Record<string, unknown>[], `listings-${new Date().toISOString().slice(0, 10)}.csv`);
  }

  return (
    <div className="screen">
      <div className="screen-h">
        <h2>Listings</h2>
      </div>
      <section className="tiles" aria-label="Listings today">
        <div className="tile">
          <b>{pubs.length}</b>
          <span>Live on website</span>
          <small>
            {anon} anonymous, {withDetails} with details
          </small>
        </div>
        <div className="tile">
          <b>{enquiries ?? '–'}</b>
          <span>Enquiries not yet called</span>
        </div>
        <div className="tile">
          <b>{verifiedShare}%</b>
          <span>Verified share</span>
        </div>
      </section>
      {error && (
        <p className="small" role="alert">
          {error}
        </p>
      )}
      <div className="row bulkbar">
        {selected.size > 0 ? (
          <>
            <b>{selected.size} selected</b>
            <button type="button" className="btn sm" disabled={busy} onClick={() => void bulk('take_down')}>
              Take down
            </button>
            <button type="button" className="btn sm" disabled={busy || !chosen.some((p) => p.verified)} onClick={() => void bulk('upgrade')}>
              Upgrade to With details
            </button>
            <button type="button" className="btn sm" disabled={busy} onClick={() => void download()}>
              Download Excel
            </button>
          </>
        ) : (
          <span className="small muted">Tick rows to take them down, upgrade verified ones, or download them.</span>
        )}
        {note && (
          <span className="small" role="status">
            {note}
          </span>
        )}
      </div>
      {pubs.length === 0 ? (
        <p className="small muted">Nothing is listed yet. List supply from the Inbox (tile Ready to list).</p>
      ) : (
        <table className="inbox-table">
          <thead>
            <tr>
              <th>
                <input
                  type="checkbox"
                  aria-label="Select all"
                  checked={selected.size === pubs.length}
                  onChange={() => setSelected(selected.size === pubs.length ? new Set() : new Set(pubs.map((p) => p.subjectId)))}
                />
              </th>
              <th>Level</th>
              <th>Type</th>
              <th>Locality</th>
              <th>Config</th>
              <th>Area</th>
              <th>Price</th>
              <th>Listed on</th>
              <th>Views</th>
              <th>Enquiry</th>
              <th>Complete</th>
              <th>Life curve</th>
              <th>Phone</th>
              <th>Show</th>
              <th>Open</th>
            </tr>
          </thead>
          <tbody>
            {pubs.map((p) => {
              const r = rows.get(p.subjectId);
              const phone = r?.contact?.phones[0] ?? null;
              return (
                <tr key={p.subjectId}>
                  <td>
                    <input
                      type="checkbox"
                      aria-label={`Select ${p.code}`}
                      checked={selected.has(p.subjectId)}
                      onChange={() => {
                        const next = new Set(selected);
                        if (next.has(p.subjectId)) next.delete(p.subjectId);
                        else next.add(p.subjectId);
                        setSelected(next);
                      }}
                    />
                  </td>
                  <td>{LEVEL_WORD[p.level] ?? p.level}</td>
                  <td>{r?.typeLabel ?? ''}</td>
                  <td>{r?.locality ?? ''}</td>
                  <td>{r?.config ?? ''}</td>
                  <td>{r ? areaText(r) : ''}</td>
                  <td>{r ? priceText(r) : ''}</td>
                  <td className="nowrap">{p.publishedAt ? date(p.publishedAt, true) : ''}</td>
                  <td>{p.views ?? 0}</td>
                  <td>{r?.enquiryWaiting ? <span className="chip warn">Call back</span> : ''}</td>
                  <td>{r?.complete == null ? '' : `${r.complete} of 10`}</td>
                  <td>{p.lifeStage ?? ''}</td>
                  <td className="nowrap">
                    {r?.contactMasked ? (
                      <span className="muted">Hidden</span>
                    ) : phone ? (
                      <>
                        <a className="ibtn sm" href={`tel:${phone}`} title={`Call ${displayPhone(phone)}`}>
                          📞
                        </a>
                        <a className="ibtn sm" href={waLink(phone)} target="_blank" rel="noreferrer" title="WhatsApp">
                          💬
                        </a>
                      </>
                    ) : (
                      ''
                    )}
                  </td>
                  <td className="nowrap">
                    <label className="small">
                      <input type="checkbox" checked={p.showPrice !== false} onChange={(e) => void toggle(p, 'showPrice', e.target.checked)} /> Price
                    </label>{' '}
                    <label className="small">
                      <input type="checkbox" checked={!!p.showPhotos} onChange={(e) => void toggle(p, 'showPhotos', e.target.checked)} /> Photos
                    </label>
                  </td>
                  <td>
                    <Link className="btn ghost sm" href={`/r/${p.code}`}>
                      Open
                    </Link>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      )}
    </div>
  );
}
