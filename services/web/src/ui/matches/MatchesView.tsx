'use client';
// Matches (CR-014 step 6, brief §10.3 and §10.4): one row per match with the score, the demand, the supply, why it fits,
// a Reconfirm tag when a supply is Stale, and Confirm match, Not a match, Call demand and Call supply. The rows come from
// records GET /v1/match-list; Confirm and Not a match go to crm-engine. Matching never contacts anyone by itself.
import { useCallback, useEffect, useState } from 'react';
import type { operations as Records } from '@11e/contracts/records';
import Link from 'next/link';
import { call, describeError, newIdempotencyKey, notifyDataChanged } from '../lib/api';
import type { Ok } from '../lib/contract';
import { displayPhone, waLink } from '../inbox/format';
import { useShell } from '../shell/ShellProvider';

type Page = Ok<Records['listMatchRows']>;
export type MatchRow = Page['items'][number];
type Side = MatchRow['demand'];

/** Brief 10.4: the short list of reasons; Area asks one more click (Too small or Too large). */
const REASONS = [
  ['too_expensive', 'Price'],
  ['area', 'Area'],
  ['wrong_location', 'Locality'],
  ['timing', 'Timing'],
  ['other', 'Other'],
] as const;

const FILTERS = [
  ['all', 'All'],
  ['Suggested', 'Suggested'],
  ['Confirmed', 'Confirmed'],
  ['bundle', 'Bundles'],
] as const;
type Filter = (typeof FILTERS)[number][0];

export function MatchesView({ demandId, offerId, top }: { demandId?: string; offerId?: string; top?: number } = {}) {
  const shell = useShell();
  const canAct = ['Admin', 'Manager', 'Demand agent'].includes(shell.me.role);
  const [filter, setFilter] = useState<Filter>('all');
  const [rows, setRows] = useState<MatchRow[]>([]);
  const [cursor, setCursor] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [rejecting, setRejecting] = useState<{ id: string; area: boolean } | null>(null);
  const [busy, setBusy] = useState<string | null>(null);

  const load = useCallback(
    async (after: string | null) => {
      setLoading(true);
      setError(null);
      try {
        const query: Record<string, string | number | boolean> = { limit: 50 };
        if (filter === 'Suggested' || filter === 'Confirmed') query['status'] = filter;
        if (filter === 'bundle') query['bundle'] = true;
        if (demandId) query['demandId'] = demandId;
        if (offerId) query['offerId'] = offerId;
        if (top) query['top'] = top;
        if (after) query['cursor'] = after;
        const r = (await call<Page>('GET', '/v1/match-list', { query })).data;
        setRows((prev) => (after ? [...prev, ...r.items] : r.items));
        setCursor(r.nextCursor);
      } catch (e) {
        setError(describeError(e));
      } finally {
        setLoading(false);
      }
    },
    [filter, demandId, offerId, top],
  );
  useEffect(() => {
    void load(null);
  }, [load]);

  async function confirm(m: MatchRow) {
    setBusy(m.id);
    try {
      await call('POST', `/v1/matches/${m.id}/confirm`, { body: {}, idempotencyKey: newIdempotencyKey() });
      setRows((rs) => rs.map((r) => (r.id === m.id ? { ...r, status: 'Confirmed' } : r)));
      shell.toast(`${m.code} confirmed`);
      notifyDataChanged();
    } catch (e) {
      shell.toast(describeError(e));
    } finally {
      setBusy(null);
    }
  }

  async function reject(m: MatchRow, reasonCode: string) {
    setBusy(m.id);
    try {
      await call('POST', `/v1/matches/${m.id}/reject`, { body: { reasonCode }, idempotencyKey: newIdempotencyKey() });
      setRows((rs) => rs.filter((r) => r.id !== m.id));
      setRejecting(null);
      shell.toast(`${m.code} removed. This pair will not come back.`);
      notifyDataChanged();
    } catch (e) {
      shell.toast(describeError(e));
    } finally {
      setBusy(null);
    }
  }

  return (
    <div className="screen matches">
      {!demandId && !offerId && (
        <div className="screen-h">
          <h2>Matches</h2>
          <p className="small muted">Suggestions only: nothing is sent to anyone from here.</p>
        </div>
      )}
      {(demandId || offerId) && top && <p className="small muted">Top {top} by score.</p>}
      {!demandId && !offerId && (
        <div className="chips" role="group" aria-label="Filters">
          {FILTERS.map(([v, l]) => (
            <button key={v} type="button" className={`chipbtn ${filter === v ? 'on' : ''}`} aria-pressed={filter === v} onClick={() => setFilter(v)}>
              {l}
            </button>
          ))}
          <Link href="/?side=Demand" className="linkbtn small" style={{ marginLeft: 'auto' }}>
            Find matches: tick demands in the Inbox
          </Link>
        </div>
      )}
      <div className="tablewrap">
        <table className="inbox-table">
          <thead>
            <tr>
              {['Score', 'Demand', 'Supply', 'Why it fits', 'Actions'].map((h) => (
                <th key={h} scope="col">
                  {h}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((m) => (
              <tr key={m.id}>
                <td className="nowrap">
                  <b>{m.score}</b>
                  <div className="bar" role="img" aria-label={`Score ${m.score} of 100`} style={{ width: 80, height: 6, background: 'var(--line, #ddd)', borderRadius: 3 }}>
                    <div style={{ width: `${m.score}%`, height: 6, background: m.score >= 70 ? 'var(--good, #2a9d4a)' : 'var(--warn, #d9a21b)', borderRadius: 3 }} />
                  </div>
                  <span className="small muted">{m.code}</span>
                </td>
                <td>
                  <SideCell s={m.demand} />
                </td>
                <td>
                  {m.supply.map((s) => (
                    <SideCell key={s.id} s={s} />
                  ))}
                  {m.isBundle && <span className="tag">Bundle of {m.supply.length}</span>}
                </td>
                <td>
                  {m.whyItFits}
                  {m.reconfirm && <span className="tag warn">Reconfirm</span>}
                  {m.flags.includes('price_above_budget') && <span className="tag warn">Above budget</span>}
                </td>
                <td className="nowrap">
                  {m.status === 'Confirmed' ? (
                    <span className="chip good">Matched</span>
                  ) : (
                    <button type="button" className="btn sm primary" disabled={!canAct || busy === m.id} title={canAct ? undefined : 'Demand agents and managers confirm matches'} onClick={() => void confirm(m)}>
                      Confirm match
                    </button>
                  )}{' '}
                  {rejecting?.id === m.id ? (
                    <span className="row" role="group" aria-label="Why is it not a match?">
                      {rejecting.area ? (
                        <>
                          <button type="button" className="chipbtn" disabled={busy === m.id} onClick={() => void reject(m, 'too_small')}>
                            Too small
                          </button>
                          <button type="button" className="chipbtn" disabled={busy === m.id} onClick={() => void reject(m, 'too_large')}>
                            Too large
                          </button>
                        </>
                      ) : (
                        REASONS.map(([code, label]) => (
                          <button
                            key={code}
                            type="button"
                            className="chipbtn"
                            disabled={busy === m.id}
                            onClick={() => (code === 'area' ? setRejecting({ id: m.id, area: true }) : void reject(m, code))}
                          >
                            {label}
                          </button>
                        ))
                      )}
                      <button type="button" className="linkbtn small" onClick={() => setRejecting(null)}>
                        Cancel
                      </button>
                    </span>
                  ) : (
                    <button type="button" className="btn sm" disabled={!canAct} onClick={() => setRejecting({ id: m.id, area: false })}>
                      Not a match
                    </button>
                  )}
                  <div>
                    <Link className="btn ghost sm" href={`/r/${m.demand.code}?mode=call`}>
                      Call demand
                    </Link>{' '}
                    <Link className="btn ghost sm" href={`/r/${m.supply[0]?.code ?? ''}?mode=call`}>
                      Call supply
                    </Link>
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        {!loading && !error && rows.length === 0 && <div className="empty"><p>No matches to show.</p></div>}
        {error && (
          <p className="small" role="alert">
            {error}{' '}
            <button type="button" className="linkbtn" onClick={() => void load(null)}>
              Try again
            </button>
          </p>
        )}
        {loading && <p className="small muted">Loading…</p>}
        {cursor && !loading && (
          <button type="button" className="btn sm" onClick={() => void load(cursor)}>
            Load more
          </button>
        )}
      </div>
    </div>
  );
}

function SideCell({ s }: { s: Side }) {
  const phone = s.contact?.phones[0] ?? null;
  const wa = s.contact?.whatsappPhone ?? phone;
  return (
    <div style={{ marginBottom: 4 }}>
      <Link href={`/r/${s.code}`}>{s.code}</Link> {s.advertiserName ?? ''}{' '}
      {s.advertiserTag !== 'Unknown' && s.subjectType === 'offer' && <span className="tag">{s.advertiserTag}</span>}
      <div className="small">{[s.locality, s.config, s.areaText, s.priceText].filter(Boolean).join(' · ')}</div>
      <div className="small nowrap">
        {s.contactMasked ? (
          <span className="muted">Hidden (Pilot mode)</span>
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
          <span className="chip bad">No contact</span>
        )}
      </div>
    </div>
  );
}
