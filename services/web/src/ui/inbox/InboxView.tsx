'use client';
// Inbox (CR-014 step 1, brief §7): the home screen. Six tiles, filter chips and search, the 15-column table with dial
// and WhatsApp buttons, the side badge menu and the bulk bar. Reads records GET /v1/inbox and /v1/inbox/tiles.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { operations as Records } from '@11e/contracts/records';
import Link from 'next/link';
import { call, describeError, newIdempotencyKey, notifyDataChanged, useResource } from '../lib/api';
import type { Ok } from '../lib/contract';
import { relative } from '../lib/format';
import { useShell } from '../shell/ShellProvider';
import { areaText, displayPhone, downloadCsv, priceText, waLink } from './format';

type Page = Ok<Records['listInbox']>;
export type Row = Page['items'][number];
type Tiles = Ok<Records['getInboxTiles']>;
type TileKey = 'newToday' | 'readyToList' | 'needsSide' | 'enquiriesToCall';

export interface InboxPreset {
  title?: string;
  note?: string;
  sort?: string;
  q?: string;
  hideTiles?: boolean;
  /** Other opportunities (brief §13.3): scope fixed to other, Business and Region columns, no Config, own bulk bar. */
  other?: boolean;
  /** CR-014 step 6 (brief §15.4): only records a person must decide, in the five groups, with the four review buttons. */
  review?: boolean;
}

const SIDES = ['Supply', 'Demand', 'Unsure'] as const;
const SEGMENTS = ['Residential', 'Commercial', 'Industrial', 'Land'] as const;
const DEALS = [
  ['Resale', 'Resale'],
  ['Lease', 'Lease or Rent'],
  ['NewProject', 'New project'],
] as const;

const OTHER_COLUMNS: [string, string | null][] = [
  ['Side', 'side'],
  ['Type', 'type'],
  ['Business or sector', null],
  ['Region', null],
  ['Locality', 'locality'],
  ['Area', 'area'],
  ['Price', 'price'],
  ['Advertiser', 'advertiser'],
  ['Phone', null],
  ['State', 'state'],
  ['Flag', null],
  ['Open', null],
];

/** Review (brief §15.4): the Inbox columns with why the record is waiting. */
const REVIEW_COLUMNS: [string, string | null][] = [
  ['Side', 'side'],
  ['Type', 'type'],
  ['Locality', 'locality'],
  ['Config', 'config'],
  ['Area', 'area'],
  ['Price', 'price'],
  ['Advertiser', 'advertiser'],
  ['Phone', null],
  ['Why in Review', null],
  ['State', 'state'],
  ['Open', null],
];
/** Brief 15.4: Review's bulk buttons work on up to this many rows at once. */
const REVIEW_MAX = 100;

const COLUMNS: [string, string | null][] = [
  ['Side', 'side'],
  ['Type', 'type'],
  ['Locality', 'locality'],
  ['Config', 'config'],
  ['Area', 'area'],
  ['Price', 'price'],
  ['Advertiser', 'advertiser'],
  ['Phone', null],
  ['Complete', null],
  ['State', 'state'],
  ['Flag', null],
  ['Open', null],
];

export function InboxView({ preset = {}, initialTile = null }: { preset?: InboxPreset; initialTile?: string | null }) {
  const shell = useShell();
  const [tile, setTile] = useState<TileKey | null>(
    initialTile === 'newToday' || initialTile === 'readyToList' || initialTile === 'needsSide' || initialTile === 'enquiriesToCall' ? initialTile : null,
  );
  const [side, setSide] = useState<string[]>([]);
  const [segment, setSegment] = useState<string[]>([]);
  const [deal, setDeal] = useState<string | null>(null);
  const [flags, setFlags] = useState<Record<string, boolean>>({});
  const [scope, setScope] = useState<'mumbai' | 'all' | 'other'>(preset.other ? 'other' : preset.review ? 'all' : 'mumbai');
  const [q, setQ] = useState(preset.q ?? '');
  const [qDebounced, setQDebounced] = useState(preset.q ?? '');
  const [sort, setSort] = useState(preset.sort ?? 'default');
  const [rows, setRows] = useState<Row[]>([]);
  // Business or sector shows only when a row on the page has one (property rows carry none).
  const showBusiness = !!preset.other && rows.some((r) => !!r.business);
  const [total, setTotal] = useState(0);
  const [cursor, setCursor] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [busy, setBusy] = useState(false);
  const [undo, setUndo] = useState<{ ids: Row[]; timer: ReturnType<typeof setTimeout> } | null>(null);
  const [freshTiles, setFreshTiles] = useState(0);

  useEffect(() => {
    const t = setTimeout(() => setQDebounced(q.trim().length >= 2 ? q.trim() : ''), 300);
    return () => clearTimeout(t);
  }, [q]);

  const query = useMemo(() => {
    const out: Record<string, string | string[]> = { limit: '50', sort, scope };
    if (preset.review) out['review'] = 'true';
    if (tile) out['tile'] = tile;
    if (side.length) out['side'] = side;
    if (segment.length) out['segment'] = segment;
    if (deal) out['deal'] = deal;
    for (const [k, v] of Object.entries(flags)) if (v) out[k] = 'true';
    if (qDebounced) out['q'] = qDebounced;
    return out;
  }, [tile, side, segment, deal, flags, scope, qDebounced, sort, preset.review]);

  const load = useCallback(
    async (after: string | null) => {
      setLoading(true);
      setError(null);
      try {
        const r = await call<Page>('GET', '/v1/inbox', { query: { ...query, ...(after ? { cursor: after } : {}) } });
        setRows((prev) => (after ? [...prev, ...r.data.items] : r.data.items));
        setTotal(r.data.total);
        setCursor(r.data.nextCursor);
      } catch (e) {
        setError(describeError(e));
      } finally {
        setLoading(false);
      }
    },
    [query],
  );

  useEffect(() => {
    setSelected(new Set());
    setConfirmReview(null);
    void load(null);
  }, [load]);

  const tiles = useResource<Tiles>(preset.hideTiles ? null : '/v1/inbox/tiles', freshTiles ? { fresh: true, n: freshTiles } : undefined, 5 * 60_000);

  const refresh = () => {
    setFreshTiles((n) => n + 1);
    notifyDataChanged();
    void load(null);
  };

  const toggleTile = (k: TileKey) => setTile((t) => (t === k ? null : k));
  const toggle = (list: string[], v: string, set: (x: string[]) => void) => set(list.includes(v) ? list.filter((x) => x !== v) : [...list, v]);
  const clearFilters = () => {
    setTile(null);
    setSide([]);
    setSegment([]);
    setDeal(null);
    setFlags({});
    setScope('mumbai');
    setQ('');
  };

  const chosen = rows.filter((r) => selected.has(r.id));
  const [confirmList, setConfirmList] = useState(false);
  const [listResult, setListResult] = useState<{ listed: number; skipped: string[] } | null>(null);
  const allSelected = rows.length > 0 && rows.every((r) => selected.has(r.id));

  const [confirmReview, setConfirmReview] = useState<'applySuggestion' | 'markNotReal' | null>(null);

  async function bulk(action: 'setSide' | 'notRelevant' | 'moveToScope' | 'markNotReal' | 'applySuggestion', items: Row[], sideTo?: 'Supply' | 'Demand') {
    if ((action === 'markNotReal' || action === 'applySuggestion') && items.length > REVIEW_MAX) {
      shell.toast(`Select at most ${REVIEW_MAX} rows at once.`);
      return;
    }
    setBusy(true);
    try {
      const r = await call<{ done: unknown[]; skipped: { message: string; id: string }[] }>('POST', '/v1/inbox/bulk', {
        body: { action, ...(sideTo ? { side: sideTo } : {}), items: items.map((x) => ({ subjectType: x.subjectType, id: x.id })) },
        idempotencyKey: newIdempotencyKey(),
      });
      const skipped = r.data.skipped.length;
      shell.toast(`${r.data.done.length} updated${skipped ? `, ${skipped} skipped: ${r.data.skipped[0]?.message ?? ''}` : ''}`);
      setSelected(new Set());
      setConfirmReview(null);
      refresh();
    } catch (e) {
      shell.toast(describeError(e));
    } finally {
      setBusy(false);
    }
  }

  function notRelevant(items: Row[]) {
    // Undo for 10 seconds (brief §7.6): nothing is sent until the time is up.
    if (undo) clearTimeout(undo.timer);
    const ids = new Set(items.map((x) => x.id));
    setRows((prev) => prev.filter((r) => !ids.has(r.id)));
    setSelected(new Set());
    const timer = setTimeout(() => {
      setUndo(null);
      void bulk('notRelevant', items);
    }, 10_000);
    setUndo({ ids: items, timer });
  }

  function undoNotRelevant() {
    if (!undo) return;
    clearTimeout(undo.timer);
    setUndo(null);
    void load(null);
  }

  /** CR-014 step 4 (T32): list eligible supply anonymously; the rest is named with its reason. */
  async function listAnonymously(items: Row[]) {
    const offers = items.filter((x) => x.subjectType === 'offer' && x.side === 'Supply');
    if (!offers.length) {
      shell.toast('Only supply records can be listed.');
      return;
    }
    setBusy(true);
    try {
      const r = await call<{ done: string[]; skipped: { offerId: string; reason: string }[] }>('POST', '/v1/publications/bulk', {
        body: { action: 'list_anonymous', offerIds: offers.map((x) => x.id) },
        idempotencyKey: newIdempotencyKey(),
      });
      const code = new Map(offers.map((x) => [x.id, x.code]));
      const skipped = r.data.skipped.map((x) => `${code.get(x.offerId) ?? x.offerId}: ${x.reason}`);
      setListResult({ listed: r.data.done.length, skipped });
      setConfirmList(false);
      setSelected(new Set());
      notifyDataChanged();
      void load(null);
    } catch (e) {
      shell.toast(describeError(e));
    } finally {
      setBusy(false);
    }
  }

  async function addToCalls(items: Row[]) {
    setBusy(true);
    try {
      const r = await call<{ added: number; alreadyListed: number; skipped: unknown[] }>('POST', '/v1/calls-list/additions', {
        body: { items: items.map((x) => ({ subjectType: x.subjectType, subjectId: x.id })) },
        idempotencyKey: newIdempotencyKey(),
      });
      shell.toast(`${r.data.added} added to calls${r.data.alreadyListed ? `, ${r.data.alreadyListed} already there` : ''}${r.data.skipped.length ? `, ${r.data.skipped.length} skipped` : ''}`);
      setSelected(new Set());
    } catch (e) {
      shell.toast(describeError(e));
    } finally {
      setBusy(false);
    }
  }

  async function findMatches(items: Row[]) {
    const demands = items.filter((x) => x.subjectType === 'demand');
    if (!demands.length) {
      shell.toast('Find matches runs for demands. Pick at least one demand.');
      return;
    }
    setBusy(true);
    try {
      for (const d of demands.slice(0, 50))
        await call('POST', `/v1/demands/${d.id}/matching-runs`, { body: {}, idempotencyKey: newIdempotencyKey() }).catch(() => undefined);
      shell.toast(`Matching started for ${Math.min(demands.length, 50)} demand${demands.length === 1 ? '' : 's'}`);
      shell.send('/find matches');
    } finally {
      setBusy(false);
    }
  }

  async function downloadExcel(items: Row[]) {
    setBusy(true);
    try {
      const r = await call<Page>('GET', '/v1/inbox', {
        query: { export: true, limit: 1000, ids: items.map((x) => x.id), includeNotRelevant: true },
      });
      downloadCsv(r.data.items, `inbox-${new Date().toISOString().slice(0, 10)}.csv`);
    } catch (e) {
      shell.toast(describeError(e));
    } finally {
      setBusy(false);
    }
  }

  const t = tiles.data;
  const tileDefs: { key: TileKey | 'callsToday'; label: string; n: number | undefined; sub?: string | undefined }[] = [
    { key: 'newToday', label: 'New today', n: t?.newToday.total, sub: t ? `${t.newToday.supply} supply, ${t.newToday.demand} demand` : undefined },
    { key: 'readyToList', label: 'Ready to list', n: t?.readyToList },
    { key: 'needsSide', label: 'Needs a side', n: t?.needsSide },
    { key: 'enquiriesToCall', label: 'Enquiries to call', n: t?.enquiriesToCall },
    { key: 'callsToday', label: 'Calls today', n: undefined },
  ];

  return (
    <div className="screen inbox">
      <div className="screen-h">
        <h2>{preset.title ?? 'Inbox'}</h2>
        {preset.note && <p className="small muted">{preset.note}</p>}
      </div>

      {!preset.hideTiles && (
        <section className="tiles" aria-label="Today">
          {tileDefs.map((d) => {
            const filterTile = d.key !== 'callsToday';
            const on = filterTile && tile === d.key;
            const onClick = () => {
              if (d.key === 'callsToday') shell.send('/calls');
              else toggleTile(d.key);
            };
            return (
              <button key={d.key} type="button" className={`tile ${on ? 'on' : ''}`} aria-pressed={filterTile ? on : undefined} onClick={onClick}>
                <b>{d.key === 'callsToday' ? <CallsCount /> : (d.n ?? '–')}</b>
                <span>{d.label}</span>
                {d.sub && <span className="small muted">{d.sub}</span>}
              </button>
            );
          })}
          <div className="tiles-side">
            <Link href="/upload" className="btn primary sm">
              Upload file
            </Link>
            {t && <span className="small faint">Updated {relative(t.computedAt)}</span>}
            {t && t.newToday.total === 0 && <span className="small muted">No file uploaded today</span>}
          </div>
        </section>
      )}

      <div className="chips" role="group" aria-label="Filters">
        {SIDES.map((s) => (
          <button key={s} type="button" className={`chipbtn ${side.includes(s) ? 'on' : ''}`} aria-pressed={side.includes(s)} onClick={() => toggle(side, s, setSide)}>
            {s}
          </button>
        ))}
        <span className="chip-sep" aria-hidden="true" />
        {SEGMENTS.map((s) => (
          <button key={s} type="button" className={`chipbtn ${segment.includes(s) ? 'on' : ''}`} aria-pressed={segment.includes(s)} onClick={() => toggle(segment, s, setSegment)}>
            {s}
          </button>
        ))}
        <span className="chip-sep" aria-hidden="true" />
        {DEALS.map(([v, l]) => (
          <button key={v} type="button" className={`chipbtn ${deal === v ? 'on' : ''}`} aria-pressed={deal === v} onClick={() => setDeal(deal === v ? null : v)}>
            {l}
          </button>
        ))}
        <span className="chip-sep" aria-hidden="true" />
        {(
          [
            ['ownerOnly', 'Owner only'],
            ['readyToList', 'Ready to list'],
            ['todaysFile', "Today's file"],
            ['hasPhone', 'Has phone'],
            ['priceMissing', 'Price missing'],
          ] as const
        ).map(([k, l]) => (
          <button key={k} type="button" className={`chipbtn ${flags[k] ? 'on' : ''}`} aria-pressed={!!flags[k]} onClick={() => setFlags({ ...flags, [k]: !flags[k] })}>
            {l}
          </button>
        ))}
        {!preset.other && <label className="small">
          <span className="sr-only">Scope</span>
          <select value={scope} onChange={(e) => setScope(e.target.value as typeof scope)} aria-label="Scope">
            <option value="mumbai">Mumbai region</option>
            <option value="all">All</option>
            <option value="other">Other opportunities</option>
          </select>
        </label>}
        <input
          type="search"
          className="search"
          placeholder="Search locality, advertiser, phone, project, ad text"
          aria-label="Search"
          value={q}
          onChange={(e) => setQ(e.target.value)}
        />
        <span className="small muted" aria-live="polite">
          {total.toLocaleString('en-IN')} rows
        </span>
        {sort !== 'default' && (
          <button type="button" className="linkbtn small" onClick={() => setSort('default')}>
            Reset sort
          </button>
        )}
      </div>

      {(selected.size > 0 || undo) && (
        <div className="bulkbar" role="toolbar" aria-label="Bulk actions">
          {selected.size > 0 && preset.other && (
            <>
              <b>{selected.size} selected</b>
              <button type="button" className="btn sm" disabled={busy} onClick={() => void bulk('setSide', chosen, 'Supply')}>
                Mark as Supply
              </button>
              <button type="button" className="btn sm" disabled={busy} onClick={() => void bulk('setSide', chosen, 'Demand')}>
                Mark as Demand
              </button>
              <button type="button" className="btn sm" disabled={busy} onClick={() => void bulk('moveToScope', chosen)}>
                Move to Mumbai scope
              </button>
              <button type="button" className="btn sm" disabled={busy} onClick={() => void downloadExcel(chosen)}>
                Download Excel
              </button>
            </>
          )}
          {selected.size > 0 && preset.review && (
            <>
              <b>{selected.size} selected</b>
              {confirmReview === 'applySuggestion' ? (
                <button type="button" className="btn sm primary" disabled={busy} onClick={() => void bulk('applySuggestion', chosen)}>
                  Confirm: apply to {chosen.length} {chosen.length === 1 ? 'row' : 'rows'}
                </button>
              ) : (
                <button type="button" className="btn sm" disabled={busy} onClick={() => setConfirmReview('applySuggestion')} title="Merges duplicate pairs rated high and confirms an Unsure side as it stands">
                  Apply suggestion
                </button>
              )}
              <button type="button" className="btn sm" disabled={busy} onClick={() => void bulk('setSide', chosen, 'Supply')}>
                Mark as Supply
              </button>
              <button type="button" className="btn sm" disabled={busy} onClick={() => void bulk('setSide', chosen, 'Demand')}>
                Mark as Demand
              </button>
              {confirmReview === 'markNotReal' ? (
                <button type="button" className="btn sm primary" disabled={busy} onClick={() => void bulk('markNotReal', chosen)}>
                  Confirm: remove {chosen.length} {chosen.length === 1 ? 'record' : 'records'}
                </button>
              ) : (
                <button type="button" className="btn sm" disabled={busy} onClick={() => setConfirmReview('markNotReal')}>
                  Not a real record
                </button>
              )}
              {chosen.length > REVIEW_MAX && <span className="small" role="alert">At most {REVIEW_MAX} rows at once.</span>}
            </>
          )}
          {selected.size > 0 && !preset.other && !preset.review && (
            <>
              <b>{selected.size} selected</b>
              <button type="button" className="btn sm" disabled={busy} onClick={() => void bulk('setSide', chosen, 'Supply')}>
                Mark as Supply
              </button>
              <button type="button" className="btn sm" disabled={busy} onClick={() => void bulk('setSide', chosen, 'Demand')}>
                Mark as Demand
              </button>
              <button type="button" className="btn sm" disabled={busy} onClick={() => notRelevant(chosen)}>
                Mark not relevant
              </button>
              <button type="button" className="btn sm" disabled={busy} onClick={() => void findMatches(chosen)}>
                Find matches
              </button>
              <button type="button" className="btn sm" disabled={busy} onClick={() => void addToCalls(chosen)}>
                Add to calls
              </button>
              {!confirmList ? (
                <button type="button" className="btn sm" disabled={busy} onClick={() => setConfirmList(true)}>
                  List anonymously
                </button>
              ) : (
                <button type="button" className="btn sm primary" disabled={busy} onClick={() => void listAnonymously(chosen)}>
                  Confirm: list {chosen.filter((x) => x.readyToList).length} of {chosen.length}
                </button>
              )}
              <button type="button" className="btn sm" disabled={busy} onClick={() => void downloadExcel(chosen)}>
                Download Excel
              </button>
            </>
          )}
          {listResult && (
            <span className="small" role="status">
              {listResult.listed} listed anonymously.
              {listResult.skipped.length > 0 && ` Skipped ${listResult.skipped.length}: ${listResult.skipped.slice(0, 5).join('; ')}${listResult.skipped.length > 5 ? '…' : ''}`}{' '}
              <button type="button" className="linkbtn" onClick={() => setListResult(null)}>
                Close
              </button>
            </span>
          )}
          {undo && (
            <span className="small">
              {undo.ids.length} marked not relevant.{' '}
              <button type="button" className="linkbtn" onClick={undoNotRelevant}>
                Undo
              </button>
            </span>
          )}
        </div>
      )}

      <div className="tablewrap">
        <table className="inbox-table">
          <thead>
            <tr>
              <th scope="col" className="cb">
                <input
                  type="checkbox"
                  aria-label={allSelected ? `${rows.length} selected` : 'Select all rows'}
                  checked={allSelected}
                  onChange={() => setSelected(allSelected ? new Set() : new Set(rows.map((r) => r.id)))}
                />
              </th>
              {(preset.other ? OTHER_COLUMNS.filter(([label]) => showBusiness || label !== 'Business or sector') : preset.review ? REVIEW_COLUMNS : COLUMNS).map(([label, key]) => (
                <th key={label} scope="col" aria-sort={key && (sort === key ? 'ascending' : sort === `-${key}` ? 'descending' : undefined) || undefined}>
                  {key ? (
                    <button type="button" className="sortbtn" onClick={() => setSort(sort === key ? `-${key}` : key)}>
                      {label}
                      {sort === key ? ' ▲' : sort === `-${key}` ? ' ▼' : ''}
                    </button>
                  ) : (
                    label
                  )}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <InboxRow
                key={r.id}
                other={!!preset.other}
                review={!!preset.review}
                showBusiness={showBusiness}
                onList={() => void listAnonymously([r])}
                r={r}
                checked={selected.has(r.id)}
                onCheck={() => {
                  const next = new Set(selected);
                  if (next.has(r.id)) next.delete(r.id);
                  else next.add(r.id);
                  setSelected(next);
                }}
                onSide={(s) => (s === 'NotRelevant' ? notRelevant([r]) : void bulk('setSide', [r], s))}
              />
            ))}
          </tbody>
        </table>
        {!loading && !error && rows.length === 0 && (
          <div className="empty">
            <p>No records match these filters.</p>
            <button type="button" className="btn sm" onClick={clearFilters}>
              Clear filters
            </button>
          </div>
        )}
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

function CallsCount() {
  const r = useResource<{ callsLeft: number }>('/v1/calls-list', { limit: 1 }, 5 * 60_000);
  return <>{r.data?.callsLeft ?? '–'}</>;
}

function SideBadge({ r, onSide }: { r: Row; onSide: (s: 'Supply' | 'Demand' | 'NotRelevant') => void }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent) => {
      if (!ref.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener('mousedown', close);
    return () => document.removeEventListener('mousedown', close);
  }, [open]);
  const label = r.side === 'NotRelevant' ? 'Not relevant' : r.side;
  return (
    <div className="sidebadge" ref={ref}>
      <button type="button" className={`sbadge ${r.side.toLowerCase()}`} aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen(!open)}>
        {label}
      </button>
      {open && (
        <div className="menu" role="menu">
          {(['Supply', 'Demand', 'NotRelevant'] as const).map((s) => (
            <button
              key={s}
              type="button"
              role="menuitem"
              onClick={() => {
                setOpen(false);
                onSide(s);
              }}
            >
              {s === 'NotRelevant' ? 'Not relevant' : s}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

function InboxRow({ r, checked, onCheck, onSide, other, review, showBusiness, onList }: { r: Row; checked: boolean; onCheck: () => void; onSide: (s: 'Supply' | 'Demand' | 'NotRelevant') => void; other: boolean; review: boolean; showBusiness: boolean; onList: () => void }) {
  const phone = r.contact?.phones[0] ?? null;
  const second = r.contact?.phones[1] ?? null;
  const wa = r.contact?.whatsappPhone ?? phone;
  const email = r.contact?.emails[0] ?? null;
  const price = priceText(r);
  return (
    <tr className={checked ? 'sel' : undefined}>
      <td className="cb">
        <input type="checkbox" aria-label={`Select ${r.code}`} checked={checked} onChange={onCheck} />
      </td>
      <td>
        <SideBadge r={r} onSide={onSide} />
      </td>
      <td>
        {r.typeLabel}
        {(r.tags ?? []).filter((t) => t === 'Auction' || t === 'Tenanted').map((t) => (
          <span key={t} className="tag">{t}</span>
        ))}
      </td>
      {other && showBusiness && <td>{r.business ?? ''}</td>}
      {other && <td>{r.region ?? ''}</td>}
      <td>
        {r.locality ?? ''}
        {r.moreLocalities > 0 && <span className="tag">+{r.moreLocalities}</span>}
      </td>
      {!other && <td>{r.config ?? ''}</td>}
      <td className="nowrap">{areaText(r)}</td>
      <td className="nowrap">{price ?? <span className="chip warn">Add price</span>}</td>
      <td>
        {r.advertiserName ?? r.companyName ?? ''} <span className={`tag ${r.advertiserTag === 'Unknown' ? 'grey' : ''}`}>{r.advertiserTag}</span>
        {r.adsFromSamePhone > 0 && <span className="small muted"> {r.adsFromSamePhone + 1} ads</span>}
      </td>
      <td className="nowrap" title={second ? `Also ${displayPhone(second)}` : undefined}>
        {r.contactMasked ? (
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
        ) : email ? (
          <a href={`mailto:${email}`} aria-label={`Email ${email}`}>
            ✉ {email}
          </a>
        ) : (
          <span className="chip bad">No contact</span>
        )}
      </td>
      {review && <td>{r.reviewReasonText ?? ''}</td>}
      {!other && !review && (
        <td>
          {r.complete === null ? '' : (
            // Brief §14.2 bands: red 0 to 4, amber 5 to 7, green 8 to 10
            <span className={`chip ${r.complete >= 8 ? 'good' : r.complete >= 5 ? 'warn' : 'bad'}`} title={r.complete >= 8 ? 'Complete' : r.complete >= 5 ? 'Getting there' : 'Needs a call'}>
              {r.complete} of 10
            </span>
          )}
        </td>
      )}
      <td>{r.state}</td>
      {!review && <td>{r.flag ? <span title={r.flag} aria-label={`Flag: ${r.flag}`}>⚑</span> : ''}</td>}
      <td>
        <Link className="btn ghost sm" href={`/r/${r.code}`}>
          Open
        </Link>
        {/* CR-014 step 4 (T33): supply can be listed from the row; a greyed button names the first failing rule */}
        {!other && !review && r.subjectType === 'offer' && r.state !== 'Listed anonymous' && r.state !== 'Listed with details' && r.side === 'Supply' && (
          <button
            type="button"
            className="btn sm"
            disabled={!r.readyToList}
            title={r.readyToList ? 'List anonymously on the website' : (r.listBlockReason ?? 'Cannot be listed yet')}
            onClick={() => onList()}
          >
            List
          </button>
        )}
        {!other && !review && r.subjectType === 'offer' && !r.readyToList && r.listBlockReason && r.side === 'Supply' && (
          <div className="small muted">{r.listBlockReason}</div>
        )}
      </td>
    </tr>
  );
}

