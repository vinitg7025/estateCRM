'use client';
// Share on Deal Desk (CR-021): preview exactly what the website will show (masked), then share or take off in one
// click. Used for one record (record screen) or many (Inbox bulk bar). Nothing changes until the confirm click.
import { useCallback, useEffect, useState } from 'react';
import type { operations as Listings } from '@11e/contracts/listings';
import { call, describeError, newIdempotencyKey, notifyDataChanged } from '../lib/api';
import type { Ok } from '../lib/contract';
import { useShell } from '../shell/ShellProvider';

type Preview = Ok<Listings['previewDealDesk']>['items'][number];
type Result = Ok<Listings['shareDealDesk']>;

/** Roles that may share (CR-021 D3); a Supply agent only for their own offers, which the service checks. */
export const DEAL_DESK_ROLES = ['Admin', 'Manager', 'Supply agent'];
const CHUNK = 20;

export interface DealDeskOffer {
  id: string;
  code: string;
}

/** The KPI line of the masked card: ticket, else yield, else area, else the post-NDA note. */
export function kpiText(m: NonNullable<Preview['mandate']>): string {
  if (m.price) return `${m.price.label === 'ASKING LEASE' ? 'Asking lease' : 'Indicative ticket'} ${m.price.display}`;
  if (m.yieldPct !== null && m.yieldPct !== undefined) return `~${m.yieldPct}% net yield`;
  if (m.area) return `${m.area.label.toLowerCase()} ${m.area.display}`;
  return 'Full dossier post-NDA';
}

export function DealDeskShare({
  offers,
  onClose,
  onDone,
}: {
  offers: DealDeskOffer[];
  onClose: () => void;
  onDone?: () => void;
}) {
  const shell = useShell();
  const [items, setItems] = useState<Preview[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<{ action: 'share' | 'unshare'; r: Result } | null>(null);

  const ids = offers.map((o) => o.id).join(',');
  const load = useCallback(async () => {
    setItems(null);
    setError(null);
    try {
      const all: Preview[] = [];
      for (let i = 0; i < offers.length; i += CHUNK) {
        const r = await call<{ items: Preview[] }>('POST', '/v1/deal-desk/preview', {
          body: { offerIds: offers.slice(i, i + CHUNK).map((o) => o.id) },
        });
        all.push(...r.data.items);
      }
      setItems(all);
    } catch (e) {
      setError(describeError(e));
    }
  }, [ids]);
  useEffect(() => {
    void load();
  }, [load]);

  const canShare = (items ?? []).filter((i) => i.eligible);
  const sharedNow = (items ?? []).filter((i) => i.shared);
  const blocked = (items ?? []).filter((i) => !i.eligible);

  async function run(action: 'share' | 'unshare', offerIds: string[]) {
    setBusy(true);
    try {
      const done: Result['done'] = [];
      const skipped: Result['skipped'] = [];
      for (let i = 0; i < offerIds.length; i += 200) {
        const r = await call<Result>('POST', `/v1/deal-desk/${action}`, {
          body: { offerIds: offerIds.slice(i, i + 200) },
          idempotencyKey: newIdempotencyKey(),
        });
        done.push(...r.data.done);
        skipped.push(...r.data.skipped);
      }
      setResult({ action, r: { done, skipped } });
      shell.toast(
        `${done.length} ${action === 'share' ? 'shared on' : 'taken off'} the Deal Desk${skipped.length ? `, ${skipped.length} skipped` : ''}`,
      );
      notifyDataChanged();
      onDone?.();
    } catch (e) {
      shell.toast(describeError(e));
    } finally {
      setBusy(false);
    }
  }

  const code = new Map((items ?? []).map((i) => [i.offerId, i.code ?? i.offerId]));

  return (
    <section className="dd-panel" role="region" aria-label="Share on Deal Desk">
      <header className="dd-head">
        <b>Share on Deal Desk</b>
        <span className="small muted">
          Brokers see only what is shown here. Contacts, owner, building, unit and address are never sent.
        </span>
        <button type="button" className="linkbtn" style={{ marginLeft: 'auto' }} onClick={onClose}>
          Close
        </button>
      </header>

      {error && (
        <p className="small" role="alert">
          {error}{' '}
          <button type="button" className="linkbtn" onClick={() => void load()}>
            Try again
          </button>
        </p>
      )}
      {!items && !error && <p className="small muted">Preparing the preview…</p>}

      {result ? (
        <div role="status" className="small">
          <p>
            {result.r.done.length} {result.action === 'share' ? 'shared on' : 'taken off'} the Deal Desk.
          </p>
          {result.r.skipped.length > 0 && (
            <ul>
              {result.r.skipped.map((s) => (
                <li key={s.offerId}>
                  {code.get(s.offerId) ?? s.offerId}: {s.reason}
                </li>
              ))}
            </ul>
          )}
          <button type="button" className="btn sm" onClick={onClose}>
            Done
          </button>
        </div>
      ) : (
        items && (
          <>
            <ul className="dd-list">
              {canShare.map((i) => (
                <li key={i.offerId} className="dd-card">
                  <div className="small muted">
                    {i.mandate?.segment} · {i.mandate?.dealType.replace('|', ' | ')} · {i.code}
                    {i.shared && <span className="chip good" style={{ marginLeft: 6 }}>Already shared</span>}
                    {i.mandate?.institutional && <span className="chip warn" style={{ marginLeft: 6 }}>Institutional</span>}
                  </div>
                  <b>{i.mandate?.title}</b>
                  <div className="small">{i.mandate?.location.line}</div>
                  <div className="dd-kpi">{i.mandate ? kpiText(i.mandate) : ''}</div>
                  <p className="small muted">{i.mandate?.summary}</p>
                </li>
              ))}
            </ul>
            {blocked.length > 0 && (
              <ul className="small dd-blocked" aria-label="Cannot be shared">
                {blocked.map((i) => (
                  <li key={i.offerId}>
                    <b>{i.code ?? i.offerId}</b>: {i.reason}
                  </li>
                ))}
              </ul>
            )}
            <div className="dd-actions">
              <button
                type="button"
                className="btn sm primary"
                disabled={busy || canShare.length === 0}
                onClick={() => void run('share', canShare.map((i) => i.offerId))}
              >
                Share {canShare.length} on Deal Desk
              </button>
              {sharedNow.length > 0 && (
                <button
                  type="button"
                  className="btn sm"
                  disabled={busy}
                  onClick={() => void run('unshare', sharedNow.map((i) => i.offerId))}
                >
                  Take {sharedNow.length} off
                </button>
              )}
              <button type="button" className="btn sm" onClick={onClose}>
                Cancel
              </button>
            </div>
          </>
        )
      )}
    </section>
  );
}
