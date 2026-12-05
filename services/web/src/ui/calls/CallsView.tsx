'use client';
// Calls (CR-014 step 1, brief §8.1): today's ranked calls for both teams, no capacity. Calls done today and Calls left,
// a "Queue of" selector, Must call (ranks 1-3) and Should call (4-8). Each row: side, type, locality, config, area,
// price, advertiser with tag, phone with dial and WhatsApp, the reason, complete, and Call (opens the record screen).
import { useEffect, useState } from 'react';
import Link from 'next/link';
import { call, describeError, useResource } from '../lib/api';
import { areaText, displayPhone, priceText, waLink } from '../inbox/format';
import type { Row } from '../inbox/InboxView';
import { useShell } from '../shell/ShellProvider';

interface CallsItem {
  id: string;
  subjectType: 'offer' | 'demand';
  subjectId: string;
  subjectCode: string;
  callRank: number;
  queue: 'must_call' | 'should_call';
  reasonText: string;
}
interface CallsPage {
  items: CallsItem[];
  nextCursor: string | null;
  callsDoneToday: number;
  callsLeft: number;
}
interface UserLite {
  userId: string;
  displayName: string;
}

/** The Queue of the user last chose, kept so Save and next on the record screen reads the same list. */
export const CALLS_QUEUE_KEY = '11e.calls.queueOf.v1';

export function CallsView() {
  const { me } = useShell();
  const manager = me.role === 'Admin' || me.role === 'Manager';
  const [queueOf, setQueueOf] = useState('everyone');
  const [items, setItems] = useState<CallsItem[]>([]);
  const [rows, setRows] = useState<Map<string, Row>>(new Map());
  const [counts, setCounts] = useState({ done: 0, left: 0 });
  const [cursor, setCursor] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const users = useResource<{ items: UserLite[] }>(manager ? '/v1/users' : null, { limit: 100, status: 'active' });

  async function load(after: string | null) {
    setLoading(true);
    setError(null);
    try {
      const page = (await call<CallsPage>('GET', '/v1/calls-list', { query: { limit: 50, queueOf, ...(after ? { cursor: after } : {}) } })).data;
      const ids = page.items.map((i) => i.subjectId);
      const details = ids.length
        ? (await call<{ items: Row[] }>('GET', '/v1/inbox', { query: { ids, limit: 100, includeNotRelevant: true } })).data.items
        : [];
      setRows((prev) => new Map([...(after ? prev : new Map<string, Row>()), ...details.map((d) => [d.id, d] as const)]));
      const next = after ? [...items, ...page.items] : page.items;
      setItems(next);
      setCounts({ done: page.callsDoneToday, left: page.callsLeft });
      setCursor(page.nextCursor);
      try {
        sessionStorage.setItem(CALLS_QUEUE_KEY, queueOf);
      } catch {
        /* storage unavailable: Save and next uses Everyone */
      }
    } catch (e) {
      setError(describeError(e));
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void load(null);
  }, [queueOf]);

  // Unsure records wait for a side before anyone calls them (CR-014 step 2); older rows are hidden here too.
  const callable = items.filter((i) => rows.get(i.subjectId)?.side !== 'Unsure');
  const must = callable.filter((i) => i.queue === 'must_call');
  const should = callable.filter((i) => i.queue === 'should_call');

  return (
    <div className="screen calls">
      <div className="screen-h">
        <h2>Calls</h2>
        <span className="small">
          <b>{counts.done}</b> {counts.done === 1 ? 'call' : 'calls'} done today · <b>{counts.left}</b> {counts.left === 1 ? 'call' : 'calls'} left
        </span>
        <label className="small" style={{ marginLeft: 'auto' }}>
          Queue of{' '}
          <select value={queueOf} onChange={(e) => setQueueOf(e.target.value)} aria-label="Queue of">
            <option value="everyone">Everyone</option>
            {manager
              ? (users.data?.items ?? []).map((u) => (
                  <option key={u.userId} value={u.userId}>
                    {u.displayName}
                  </option>
                ))
              : <option value={me.userId}>{me.displayName}</option>}
          </select>
        </label>
      </div>
      {error && (
        <p className="small" role="alert">
          {error}
        </p>
      )}
      <CallsGroup title="Must call" items={must} rows={rows} />
      <CallsGroup title="Should call" items={should} rows={rows} />
      {!loading && items.length === 0 && !error && <p className="muted">No calls left for today.</p>}
      {loading && <p className="small muted">Loading…</p>}
      {cursor && !loading && (
        <button type="button" className="btn sm" onClick={() => void load(cursor)}>
          Load more
        </button>
      )}
    </div>
  );
}

function CallsGroup({ title, items, rows }: { title: string; items: CallsItem[]; rows: Map<string, Row> }) {
  if (!items.length)
    return (
      <section aria-label={title} style={{ marginBottom: 14 }}>
        <h3 className="slabel" style={{ padding: '4px 0' }}>
          {title} (0)
        </h3>
        <p className="small muted">{title === 'Must call' ? 'Nothing urgent: no waiting enquiry, new match or follow-up due.' : 'No other calls.'}</p>
      </section>
    );
  return (
    <section aria-label={title} style={{ marginBottom: 14 }}>
      <h3 className="slabel" style={{ padding: '4px 0' }}>
        {title} ({items.length})
      </h3>
      <div className="tablewrap" style={{ maxHeight: 'none' }}>
        <table className="inbox-table">
          <thead>
            <tr>
              {['Side', 'Type', 'Locality', 'Config', 'Area', 'Price', 'Advertiser', 'Phone', 'Reason', 'Complete', ''].map((h) => (
                <th key={h || 'call'} scope="col">
                  {h}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {items.map((i) => (
              <CallRow key={i.subjectId} item={i} r={rows.get(i.subjectId)} />
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}

function CallRow({ item, r }: { item: CallsItem; r: Row | undefined }) {
  const phone = r?.contact?.phones[0] ?? null;
  const wa = r?.contact?.whatsappPhone ?? phone;
  return (
    <tr>
      <td>{r && <span className={`sbadge ${r.side.toLowerCase()}`}>{r.side === 'NotRelevant' ? 'Not relevant' : r.side}</span>}</td>
      <td>{r?.typeLabel ?? item.subjectCode}</td>
      <td>{r?.locality ?? ''}</td>
      <td>{r?.config ?? ''}</td>
      <td className="nowrap">{r ? areaText(r) : ''}</td>
      <td className="nowrap">{r ? (priceText(r) ?? <span className="chip warn">Add price</span>) : ''}</td>
      <td>
        {r?.advertiserName ?? r?.companyName ?? ''} {r && <span className={`tag ${r.advertiserTag === 'Unknown' ? 'grey' : ''}`}>{r.advertiserTag}</span>}
      </td>
      <td className="nowrap">
        {r?.contactMasked ? (
          <span className="small muted">Hidden (Pilot mode)</span>
        ) : phone ? (
          <>
            <span className="mono">{displayPhone(phone)}</span>{' '}
            <a className="ibtn sm" href={`tel:${phone}`} aria-label={`Call ${displayPhone(phone)}`} title="Call">
              📞
            </a>
            {wa && (
              <a className="ibtn sm" href={waLink(wa)} target="_blank" rel="noreferrer" aria-label={`WhatsApp ${displayPhone(wa)}`} title="WhatsApp">
                💬
              </a>
            )}
          </>
        ) : (
          r?.contact?.emails[0] ?? ''
        )}
      </td>
      <td>{item.reasonText}</td>
      <td>{r?.complete == null ? '' : `${r.complete} of 10`}</td>
      <td>
        <Link className="btn primary sm" href={`/r/${item.subjectCode}?mode=call`}>
          Call
        </Link>
      </td>
    </tr>
  );
}
