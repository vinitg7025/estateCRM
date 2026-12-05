'use client';
// Photos of a property (CR-014 step 4, brief §32.6): add several files with progress, reorder by dragging (the first
// is the cover), Make cover, Checked per photo and Mark all checked, Delete with Undo for 10 seconds. Photos belong to
// the property, so every offer on it shows the same strip. Only Checked photos can ever be public.
import { useEffect, useRef, useState } from 'react';
import { call, describeError, newIdempotencyKey, notifyDataChanged, useResource } from '../lib/api';

interface Photo {
  id: string;
  url: string | null;
  width: number | null;
  status: string;
  checked?: boolean;
  isCover?: boolean;
}

const ACCEPT = ['image/jpeg', 'image/png', 'image/webp'];
const MAX_BYTES = 15 * 1024 * 1024;
const MAX_PHOTOS = 20;

/** PUT with progress (fetch has no upload progress). */
function putWithProgress(url: string, file: File, onProgress: (pct: number) => void): Promise<void> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('PUT', url);
    xhr.setRequestHeader('content-type', file.type);
    xhr.upload.onprogress = (e) => e.lengthComputable && onProgress(Math.round((100 * e.loaded) / e.total));
    xhr.onload = () => (xhr.status < 300 ? resolve() : reject(new Error(`upload failed (${xhr.status})`)));
    xhr.onerror = () => reject(new Error('upload failed'));
    xhr.send(file);
  });
}

export function PhotoManager({ propertyId }: { propertyId: string }) {
  const res = useResource<{ items: Photo[] }>(`/v1/properties/${propertyId}/photos`, { limit: 100 });
  const [order, setOrder] = useState<Photo[]>([]);
  const [uploads, setUploads] = useState<{ name: string; pct: number; note?: string }[]>([]);
  const [undo, setUndo] = useState<{ id: string; until: number } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const drag = useRef<string | null>(null);

  useEffect(() => {
    setOrder((res.data?.items ?? []).filter((p) => p.status === 'ready'));
  }, [res.data]);
  useEffect(() => {
    if (!undo) return;
    const t = setTimeout(() => setUndo(null), Math.max(0, undo.until - Date.now()));
    return () => clearTimeout(t);
  }, [undo]);

  const changed = () => {
    res.reload();
    notifyDataChanged();
  };

  async function addFiles(files: FileList | null) {
    if (!files?.length) return;
    setError(null);
    const list = [...files].slice(0, Math.max(0, MAX_PHOTOS - order.length));
    setUploads(list.map((f) => ({ name: f.name, pct: 0 })));
    await Promise.all(
      list.map(async (file, i) => {
        const set = (u: Partial<{ pct: number; note: string }>) => setUploads((all) => all.map((x, j) => (j === i ? { ...x, ...u } : x)));
        if (/heic|heif/i.test(file.type) || /\.hei[cf]$/i.test(file.name))
          return set({ note: 'HEIC is not supported yet: export it as JPG (iPhone: Settings, Camera, Formats, Most Compatible).' });
        if (!ACCEPT.includes(file.type)) return set({ note: 'Only JPG, PNG and WebP photos.' });
        if (file.size > MAX_BYTES) return set({ note: 'Over 15 MB.' });
        try {
          const ticket = (
            await call<{ photoId: string; uploadUrl: string }>('POST', '/v1/photos', {
              body: { propertyId, contentType: file.type, sizeBytes: file.size, origin: 'upload', isReal: true },
              idempotencyKey: newIdempotencyKey(),
            })
          ).data;
          await putWithProgress(ticket.uploadUrl, file, (pct) => set({ pct }));
          const photo = (await call<Photo>('POST', `/v1/photos/${ticket.photoId}/attach`, { body: {}, idempotencyKey: newIdempotencyKey() })).data;
          set({ pct: 100, note: photo.width !== null && photo.width < 800 ? 'Added (small photo: under 800 px).' : 'Added.' });
        } catch (e) {
          set({ note: describeError(e) });
        }
      }),
    );
    changed();
  }

  async function saveOrder(next: Photo[]) {
    setOrder(next);
    try {
      await call('PUT', `/v1/properties/${propertyId}/photo-order`, { body: { photoIds: next.map((p) => p.id) } });
      changed();
    } catch (e) {
      setError(describeError(e));
    }
  }

  async function check(ids: string[], checked: boolean) {
    try {
      await call('POST', '/v1/photos/check', { body: { photoIds: ids, checked }, idempotencyKey: newIdempotencyKey() });
      changed();
    } catch (e) {
      setError(describeError(e));
    }
  }

  async function remove(id: string) {
    try {
      await call('DELETE', `/v1/photos/${id}`);
      setUndo({ id, until: Date.now() + 10_000 });
      changed();
    } catch (e) {
      setError(describeError(e));
    }
  }

  async function restore() {
    if (!undo) return;
    try {
      await call('POST', `/v1/photos/${undo.id}/restore`, { idempotencyKey: newIdempotencyKey() });
      setUndo(null);
      changed();
    } catch (e) {
      setError(describeError(e));
    }
  }

  const checkedCount = order.filter((p) => p.checked).length;
  return (
    <section className="photos" aria-label="Photos">
      <h3 className="slabel">
        Photos · {checkedCount} of {order.length} checked
      </h3>
      <div className="row">
        <label className="btn sm">
          Add photos
          <input type="file" accept="image/jpeg,image/png,image/webp,image/heic" multiple hidden onChange={(e) => void addFiles(e.target.files)} />
        </label>
        {order.length > 0 && checkedCount < order.length && (
          <button type="button" className="btn sm" onClick={() => void check(order.map((p) => p.id), true)}>
            Mark all checked
          </button>
        )}
        <span className="small muted">Checked = no phone number, watermark, name board or nameplate shows. Up to 20 photos.</span>
      </div>
      {uploads.length > 0 && (
        <ul className="small">
          {uploads.map((u, i) => (
            <li key={i}>
              {u.name} <progress max={100} value={u.pct} /> {u.note ?? ''}
            </li>
          ))}
        </ul>
      )}
      {undo && (
        <p className="small" role="status">
          Photo deleted.{' '}
          <button type="button" className="linkbtn" onClick={() => void restore()}>
            Undo
          </button>
        </p>
      )}
      {error && (
        <p className="small" role="alert">
          {error}
        </p>
      )}
      <div className="photo-grid">
        {order.map((p, i) => (
          <figure
            key={p.id}
            className="photo-tile"
            draggable
            onDragStart={() => (drag.current = p.id)}
            onDragOver={(e) => e.preventDefault()}
            onDrop={() => {
              const from = order.findIndex((x) => x.id === drag.current);
              if (from < 0 || from === i) return;
              const next = [...order];
              const [moved] = next.splice(from, 1);
              next.splice(i, 0, moved!);
              void saveOrder(next);
            }}
          >
            {p.url ? <img src={p.url} alt={`Photo ${i + 1}`} /> : <div className="muted small">Processing…</div>}
            <figcaption className="small">
              {i === 0 ? (
                <b>Cover</b>
              ) : (
                <button type="button" className="linkbtn small" onClick={() => void saveOrder([p, ...order.filter((x) => x.id !== p.id)])}>
                  Make cover
                </button>
              )}{' '}
              <label>
                <input type="checkbox" checked={!!p.checked} onChange={(e) => void check([p.id], e.target.checked)} /> Checked
              </label>{' '}
              <button type="button" className="linkbtn small" onClick={() => void remove(p.id)}>
                Delete
              </button>
            </figcaption>
          </figure>
        ))}
      </div>
    </section>
  );
}
