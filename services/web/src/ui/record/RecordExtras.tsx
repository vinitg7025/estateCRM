'use client';
// CR-015 on the record screen: the Original ad block (C15-1, C15-2) and the Notes box (C15-4).
// The ad text comes from records (in full for staff, masked when Pilot mode is on); notes come from journeys.
import { useState } from 'react';
import { call, describeError, newIdempotencyKey, useResource } from '../lib/api';
import { date } from '../lib/format';

interface SourceAd {
  id: string;
  code: string;
  sourceName?: string | null;
  sourceDate?: string | null;
  sourceChannel?: string | null;
  rawText?: string | null;
  textVariants?: string | null;
}

/** The latest ad or message behind the record, collapsible, with the other wordings seen. */
export function OriginalAd({ kind, code, sourceAdId }: { kind: 'offer' | 'demand'; code: string; sourceAdId: string | null }) {
  const touches = useResource<{ items: { sourceAdId?: string | null }[] }>(
    kind === 'demand' ? `/v1/demands/${encodeURIComponent(code)}/touches` : null,
    { limit: 20 },
  );
  const adId = kind === 'offer' ? sourceAdId : (touches.data?.items.find((t) => t.sourceAdId)?.sourceAdId ?? null);
  const ad = useResource<SourceAd>(adId ? `/v1/source-ads/${adId}` : null);
  const [open, setOpen] = useState(true);
  const [variants, setVariants] = useState(false);
  const loading = (kind === 'demand' && touches.loading) || ad.loading;
  const text = ad.data?.rawText ?? null;
  const others = (ad.data?.textVariants ?? '')
    .split(/\n{2,}|\s*\|\|\s*/)
    .map((x) => x.trim())
    .filter((x) => x && x !== text);

  return (
    <section className="orig-ad" aria-label="Original ad">
      <button type="button" className="linkbtn" aria-expanded={open} onClick={() => setOpen(!open)}>
        Original ad {open ? '▲' : '▼'}
      </button>
      {open &&
        (loading ? (
          <p className="small muted">Loading…</p>
        ) : !adId ? (
          <p className="small muted">Typed in by hand: there is no original ad or message.</p>
        ) : ad.error !== undefined ? (
          <p className="small" role="alert">
            {describeError(ad.error)}
          </p>
        ) : text ? (
          <>
            <blockquote className="ad-text">{text}</blockquote>
            <p className="small muted" style={{ margin: 0 }}>
              {[ad.data?.sourceName, ad.data?.sourceDate ? date(ad.data.sourceDate) : null].filter(Boolean).join(' · ')}
              {others.length > 0 && (
                <>
                  {' · '}
                  <button type="button" className="linkbtn small" aria-expanded={variants} onClick={() => setVariants(!variants)}>
                    {others.length + 1} versions
                  </button>
                </>
              )}
            </p>
            {variants && others.map((v, i) => <blockquote key={i} className="ad-text muted">{v}</blockquote>)}
          </>
        ) : (
          <p className="small muted">The source file had no ad text for this record.</p>
        ))}
    </section>
  );
}

interface Note {
  id: string;
  source: 'staff' | 'upload';
  label: string;
  text: string | null;
  authorName: string | null;
  createdAt: string;
  editedAt: string | null;
  editable: boolean;
}

/** Add a note (never overwrites); the list shows newest first; your own note can be changed for 24 hours. */
export function NotesBox({ kind, id }: { kind: 'offer' | 'demand'; id: string }) {
  const notes = useResource<{ items: Note[] }>('/v1/notes', { subjectType: kind, subjectId: id, limit: 50 });
  const [draft, setDraft] = useState('');
  const [editing, setEditing] = useState<{ id: string; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function run(fn: () => Promise<unknown>) {
    setBusy(true);
    setError(null);
    try {
      await fn();
      notes.reload();
      return true;
    } catch (err) {
      setError(describeError(err));
      return false;
    } finally {
      setBusy(false);
    }
  }

  const add = async () => {
    const text = draft.trim();
    if (!text) return;
    if (await run(() => call('POST', '/v1/notes', { body: { subjectType: kind, subjectId: id, text }, idempotencyKey: newIdempotencyKey() }))) setDraft('');
  };
  const save = async () => {
    if (!editing || !editing.text.trim()) return;
    if (await run(() => call('PATCH', `/v1/notes/${editing.id}`, { body: { text: editing.text.trim() }, contentType: 'application/merge-patch+json' })))
      setEditing(null);
  };
  const remove = (noteId: string) => run(() => call('DELETE', `/v1/notes/${noteId}`));

  const items = notes.data?.items ?? [];
  return (
    <section className="notes" aria-label="Notes">
      <h3 className="slabel">Notes</h3>
      <textarea
        aria-label="New note"
        rows={3}
        maxLength={4000}
        value={draft}
        onChange={(e) => setDraft(e.target.value)}
        placeholder="Write a note about this record. It is saved with your name and the time."
        style={{ width: '100%' }}
      />
      <div className="row">
        <button type="button" className="btn sm" disabled={busy || !draft.trim()} onClick={() => void add()}>
          Add note
        </button>
        {error && (
          <span className="small" role="alert">
            {error}
          </span>
        )}
      </div>
      {notes.error !== undefined ? (
        <p className="small" role="alert">
          {describeError(notes.error)}
        </p>
      ) : items.length === 0 ? (
        <p className="small muted">{notes.loading ? 'Loading…' : 'No notes yet.'}</p>
      ) : (
        <ul className="note-list">
          {items.map((n) => (
            <li key={n.id}>
              <div className="small muted">
                {n.source === 'upload' ? n.label : (n.authorName ?? 'Someone')} · {date(n.createdAt, true)}
                {n.editedAt ? ' · edited' : ''}
                {n.editable && editing?.id !== n.id && (
                  <>
                    {' '}
                    <button type="button" className="linkbtn small" onClick={() => setEditing({ id: n.id, text: n.text ?? '' })}>
                      Edit
                    </button>{' '}
                    <button type="button" className="linkbtn small" disabled={busy} onClick={() => void remove(n.id)}>
                      Delete
                    </button>
                  </>
                )}
              </div>
              {editing?.id === n.id ? (
                <>
                  <textarea
                    aria-label="Edit note"
                    rows={3}
                    maxLength={4000}
                    value={editing.text}
                    onChange={(e) => setEditing({ id: n.id, text: e.target.value })}
                    style={{ width: '100%' }}
                  />
                  <div className="row">
                    <button type="button" className="btn sm" disabled={busy} onClick={() => void save()}>
                      Save
                    </button>
                    <button type="button" className="btn ghost sm" onClick={() => setEditing(null)}>
                      Cancel
                    </button>
                  </div>
                </>
              ) : (
                <p className="note-text">{n.text ?? '(removed by retention)'}</p>
              )}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
