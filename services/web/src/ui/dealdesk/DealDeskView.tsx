'use client';
// Deal Desk screen (CR-021): every offer shared on the Deal Desk, with the masked card as the website shows it,
// and Remove for one or many. Reads listings GET /v1/deal-desk; removing is POST /v1/deal-desk/unshare.
import { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import type { operations as Listings } from '@11e/contracts/listings';
import { call, describeError, newIdempotencyKey, notifyDataChanged, useDataVersion } from '../lib/api';
import type { Ok } from '../lib/contract';
import { date } from '../lib/format';
import { useShell } from '../shell/ShellProvider';
import { DEAL_DESK_ROLES, kpiText } from './DealDeskShare';

type Item = Ok<Listings['listDealDesk']>['items'][number];

export function DealDeskView() {
  const shell = useShell();
  const version = useDataVersion();
  const [items, setItems] = useState<Item[] | null>(null);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [confirm, setConfirm] = useState<string[] | null>(null);
  const [q, setQ] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const canRemove = DEAL_DESK_ROLES.includes(shell.me.role);

  const load = useCallback(async () => {
    setError(null);
    try {
      const all: Item[] = [];
      let cursor: string | null = null;
      for (let i = 0; i < 50; i++) {
        const page: { items: Item[]; nextCursor: string | null } = (
          await call<{ items: Item[]; nextCursor: string | null }>('GET', '/v1/deal-desk', { query: { limit: 100, ...(cursor ? { cursor } : {}) } })
        ).data;
        all.push(...page.items);
        cursor = page.nextCursor;
        if (!cursor) break;
      }
      setItems(all);
      setSelected((s) => new Set([...s].filter((id) => all.some((x) => x.offerId === id))));
    } catch (e) {
      setError(describeError(e));
    }
  }, []);
  useEffect(() => {
    void load();
  }, [load, version]);

  const shown = useMemo(() => {
    const t = q.trim().toLowerCase();
    return (items ?? []).filter((i) => !t || `${i.code} ${i.publicId} ${i.mandate.title} ${i.mandate.location.line} ${i.mandate.segment}`.toLowerCase().includes(t));
  }, [items, q]);
  const allSelected = shown.length > 0 && shown.every((i) => selected.has(i.offerId));

  async function remove(ids: string[]) {
    setBusy(true);
    setNote(null);
    try {
      const code = new Map((items ?? []).map((i) => [i.offerId, i.code]));
      const skipped: string[] = [];
      let done = 0;
      for (let i = 0; i < ids.length; i += 200) {
        const r = await call<{ done: unknown[]; skipped: { offerId: string; reason: string }[] }>('POST', '/v1/deal-desk/unshare', {
          body: { offerIds: ids.slice(i, i + 200) },
          idempotencyKey: newIdempotencyKey(),
        });
        done += r.data.done.length;
        skipped.push(...r.data.skipped.map((s) => `${code.get(s.offerId) ?? s.offerId}: ${s.reason}`));
      }
      setNote(`${done} removed from the Deal Desk${skipped.length ? `. Skipped ${skipped.length}: ${skipped.slice(0, 3).join('; ')}` : ''}`);
      setConfirm(null);
      setSelected(new Set());
      notifyDataChanged();
      await load();
    } catch (e) {
      shell.toast(describeError(e));
    } finally {
      setBusy(false);
    }
  }

  const toggle = (id: string) => {
    const next = new Set(selected);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    setSelected(next);
  };

  return (
    <div className="screen">
      <div className="screen-h">
        <h2>Deal Desk</h2>
      </div>
      <p className="small muted">
        Offers shared on the Deal Desk page. Brokers see only the masked card. Removing an offer takes it off the page at once; the record is not changed.
      </p>
      <section className="tiles" aria-label="Deal Desk today">
        <div className="tile">
          <b>{items?.length ?? '–'}</b>
          <span>Shared now</span>
        </div>
        <div className="tile">
          <b>{items ? items.filter((i) => i.mandate.institutional).length : '–'}</b>
          <span>Institutional grade</span>
        </div>
      </section>
      {error && (
        <p className="small" role="alert">
          {error}{' '}
          <button type="button" className="linkbtn" onClick={() => void load()}>
            Try again
          </button>
        </p>
      )}
      <div className="row bulkbar">
        <input type="search" aria-label="Search the Deal Desk" placeholder="Search ref, code, place or type" value={q} onChange={(e) => setQ(e.target.value)} />
        {canRemove && selected.size > 0 && (
          <>
            <b>{selected.size} selected</b>
            {confirm ? (
              <button type="button" className="btn sm primary" disabled={busy} onClick={() => void remove(confirm)}>
                Confirm: remove {confirm.length}
              </button>
            ) : (
              <button type="button" className="btn sm" disabled={busy} onClick={() => setConfirm([...selected])}>
                Remove from Deal Desk
              </button>
            )}
            {confirm && (
              <button type="button" className="btn sm" onClick={() => setConfirm(null)}>
                Cancel
              </button>
            )}
          </>
        )}
        {note && (
          <span className="small" role="status">
            {note}
          </span>
        )}
      </div>
      {items === null && !error ? (
        <p className="small muted">Loading…</p>
      ) : shown.length === 0 ? (
        <p className="small muted">
          {items?.length ? 'Nothing matches the search.' : 'Nothing is on the Deal Desk yet. Select supply in the Inbox or open a record and choose Share on Deal Desk.'}
        </p>
      ) : (
        <div className="tablewrap">
          <table className="inbox-table">
            <thead>
              <tr>
                <th>
                  {canRemove && (
                    <input
                      type="checkbox"
                      aria-label="Select all"
                      checked={allSelected}
                      onChange={() => setSelected(allSelected ? new Set() : new Set(shown.map((i) => i.offerId)))}
                    />
                  )}
                </th>
                <th>Ref</th>
                <th>Record</th>
                <th>Segment</th>
                <th>Deal</th>
                <th>Title</th>
                <th>Place</th>
                <th>Headline</th>
                <th>Tier</th>
                <th>Shared on</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {shown.map((i) => (
                <tr key={i.offerId}>
                  <td>
                    {canRemove && <input type="checkbox" aria-label={`Select ${i.code}`} checked={selected.has(i.offerId)} onChange={() => toggle(i.offerId)} />}
                  </td>
                  <td className="mono nowrap">#{i.publicId}</td>
                  <td>
                    <Link href={`/r/${encodeURIComponent(i.code)}`}>{i.code}</Link>
                  </td>
                  <td>{i.mandate.segment}</td>
                  <td className="nowrap">{i.mandate.dealType.replace('|', ' | ')}</td>
                  <td>{i.mandate.title}</td>
                  <td>{i.mandate.location.line}</td>
                  <td className="nowrap">{kpiText(i.mandate)}</td>
                  <td>{i.mandate.institutional ? <span className="chip warn">Institutional</span> : ''}</td>
                  <td className="nowrap">{date(i.sharedAt, true)}</td>
                  <td>
                    {canRemove && (
                      <button type="button" className="btn sm" disabled={busy} onClick={() => void remove([i.offerId])}>
                        Remove
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
