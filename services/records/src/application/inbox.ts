// Inbox use cases (CR-014 step 1, records LLD §4.20): contact visibility by Pilot mode, the tile counts (cached up to
// 5 minutes), bulk side changes and Not relevant, and the projection kept from match, call and settings events.
import type { EventDataMap } from '@11e/contracts/events';
import { emitAudit } from './audit.js';
import { mergeInTx } from './merges.js';
import type { Actor, App } from './context.js';
import { bumpDemandsUpdated, bumpOffersUpdated } from './emit.js';
import type { InboxTileCounts } from './inbox-model.js';
import type { DemandRow, IngestedRecordRow, MergeCandidateRow, OfferRow } from './model.js';
import type { Tx } from './ports.js';
import { reclassify } from './review.js';

type Data<E extends keyof EventDataMap> = EventDataMap[E];
interface Inbound {
  aggregateVersion: number;
  occurredAt?: string | undefined;
}

// --- settings --------------------------------------------------------------------------------------------------

/** Pilot mode of the tenant: the copy of web's setting, or the deployment default when web never sent one. */
export async function pilotModeOf(app: App, tx: Tx): Promise<boolean> {
  const row = await tx.store.get('tenant_settings', tx.tenantId);
  return row ? row.pilot_mode : (app.pilotModeDefault ?? false);
}

export async function onTenantSettingsChanged(tx: Tx, data: Data<'tenant.settings_changed.v1'>, inbound: Inbound) {
  const row = await tx.store.get('tenant_settings', tx.tenantId, { lock: true });
  if (row && inbound.aggregateVersion <= row.source_version) return;
  const values = { pilot_mode: data.pilotMode, keep_crm_notes: data.keepCrmNotes, source_version: inbound.aggregateVersion };
  if (row) await tx.store.update('tenant_settings', row.id, values);
  else await tx.store.insert('tenant_settings', { id: tx.tenantId, ...values });
}

/**
 * CR-014 step 4: listings judged the offer against rules L1 to L9. records keeps the answer for the Ready to list tile
 * and filter and for the greyed List button's reason, so all three agree with what listings will accept.
 */
export async function onListabilityChanged(tx: Tx, data: Data<'offer.listability_changed.v1'>, inbound: Inbound) {
  const offer = await tx.store.get('offers', data.offerId, { lock: true });
  if (!offer || inbound.aggregateVersion <= offer.listability_version) return;
  await tx.store.update('offers', offer.id, {
    listable: data.listable,
    with_details_allowed: data.withDetailsAllowed,
    list_block_reason: data.reason ?? null,
    listability_version: inbound.aggregateVersion,
  });
}

// --- tiles -----------------------------------------------------------------------------------------------------

const TILE_TTL_MS = 5 * 60_000;
const tileCache = new Map<string, { at: number; value: InboxTileCounts & { computedAt: Date } }>();

export async function inboxTiles(app: App, actor: Actor, matchesSeenAt: Date | undefined, fresh: boolean) {
  const now = app.clock.now();
  const seen = matchesSeenAt ?? new Date(now.getTime() - 7 * 86_400_000);
  const key = `${actor.tenantId}:${seen.toISOString().slice(0, 16)}`;
  const hit = tileCache.get(key);
  if (!fresh && hit && now.getTime() - hit.at < TILE_TTL_MS) return hit.value;
  const counts = await app.uow.run(actor, (tx) => tx.q.inboxTiles(now, seen));
  const value = { ...counts, computedAt: now };
  if (tileCache.size > 200) tileCache.clear();
  tileCache.set(key, { at: now.getTime(), value });
  return value;
}

/** A bulk action changes the counts: the next tile read recomputes. */
const dropTiles = (tenantId: string) => {
  for (const k of tileCache.keys()) if (k.startsWith(`${tenantId}:`)) tileCache.delete(k);
};

// --- bulk ------------------------------------------------------------------------------------------------------

export type BulkSkip = 'not-found' | 'typed-in-record' | 'already-voided' | 'not-uploaded' | 'already-in-scope' | 'no-suggestion' | 'not-high-confidence';
export interface BulkItem {
  subjectType: 'offer' | 'demand';
  id: string;
}
export interface BulkOutcome {
  done: { subjectType: string; id: string; newSubjectType: string | null; newId: string | null }[];
  skipped: { subjectType: string; id: string; reason: BulkSkip; message: string }[];
}

const SKIP_TEXT: Record<BulkSkip, string> = {
  'not-found': 'Record not found',
  'typed-in-record': 'Typed in by staff: change its side by editing the record',
  'already-voided': 'Already removed',
  'not-uploaded': 'No upload row behind this record',
  'already-in-scope': 'Already in the Mumbai scope',
  'no-suggestion': 'No suggestion stored for this record',
  'not-high-confidence': 'The duplicate suggestion is not rated high: decide it one by one',
};

/** CR-014 step 6 (S6-10): a duplicate pair is merged in bulk only at or above this score. */
export const HIGH_CONFIDENCE = 0.9;
/** Review's bulk buttons work on up to this many rows at once (brief 15.4). */
export const REVIEW_BULK_MAX = 100;

const CHUNK = 100;

/**
 * Inbox bulk action on up to 1,000 rows, in chunks of 100 per transaction (each chunk is atomic; a failure stops
 * later chunks and is reported by the caller's error).
 */
export async function inboxBulk(
  app: App,
  actor: Actor,
  input: { action: 'setSide' | 'notRelevant' | 'moveToScope' | 'markNotReal' | 'applySuggestion'; side?: 'Supply' | 'Demand' | undefined; items: BulkItem[] },
): Promise<BulkOutcome> {
  const out: BulkOutcome = { done: [], skipped: [] };
  const items = [...new Map(input.items.map((i) => [`${i.subjectType}:${i.id}`, i])).values()];
  const merging = input.action === 'applySuggestion';
  // Merges move many rows: a few per transaction and a longer statement budget.
  const chunkSize = merging ? 5 : CHUNK;
  for (let i = 0; i < items.length; i += chunkSize) {
    const chunk = items.slice(i, i + chunkSize);
    await app.uow.run(actor, async (tx) => {
      for (const item of chunk) {
        const r =
          input.action === 'notRelevant'
            ? await markNotRelevant(tx, actor, item)
            : input.action === 'markNotReal'
              ? await markNotReal(tx, actor, item)
              : input.action === 'applySuggestion'
                ? await applySuggestion(app, tx, actor, item)
                : input.action === 'moveToScope'
                  ? await moveToScope(tx, item)
                  : await setSide(app, tx, actor, item, input.side!);
        if ('skip' in r) out.skipped.push({ ...item, reason: r.skip, message: SKIP_TEXT[r.skip] });
        else out.done.push({ ...item, newSubjectType: r.newSubjectType ?? null, newId: r.newId ?? null });
      }
    }, merging ? { timeoutMs: 10_000 } : undefined);
  }
  if (out.done.length) {
    await app.uow.run(actor, (tx) =>
      emitAudit(app, tx, {
        action: 'inbox_bulk_action',
        actorUserId: actor.userId,
        subjectType: 'inbox',
        subjectId: app.ids.next(),
        via: actor.via ?? 'ui',
        details: { action: input.action, ...(input.side ? { side: input.side } : {}), rows: String(out.done.length) },
      }),
    );
  }
  dropTiles(actor.tenantId);
  return out;
}

type ItemResult = { skip: BulkSkip } | { newSubjectType?: string | null; newId?: string | null };

async function subjectOf(
  tx: Tx,
  item: BulkItem,
): Promise<{ skip: BulkSkip } | { row: OfferRow | DemandRow; rec: IngestedRecordRow | undefined }> {
  const row = item.subjectType === 'offer' ? await tx.store.get('offers', item.id, { lock: true }) : await tx.store.get('demands', item.id, { lock: true });
  if (!row) return { skip: 'not-found' };
  if (row.status !== 'active') return { skip: 'already-voided' };
  const rec = row.ingested_record_id ? await tx.store.get('ingested_records', row.ingested_record_id) : undefined;
  return { row, rec };
}

async function announceReclassified(tx: Tx, actor: Actor, rec: IngestedRecordRow, item: BulkItem, action: 'side_set' | 'not_relevant', side?: 'Supply' | 'Demand') {
  await tx.events.emit(
    'ingested_record.reclassified.v1',
    // The ingested record has no version of its own: seconds since the epoch keep the order per ref (int4 until 2038).
    { aggregateType: 'ingested_record', aggregateId: rec.id, aggregateVersion: Math.floor(tx.now.getTime() / 1000) },
    {
      externalSource: rec.external_source,
      externalRef: rec.external_ref,
      subjectType: item.subjectType,
      subjectId: item.id,
      action,
      ...(side ? { side } : {}),
      changedBy: actor.userId,
    },
  );
}

async function setSide(app: App, tx: Tx, actor: Actor, item: BulkItem, side: 'Supply' | 'Demand'): Promise<ItemResult> {
  const s = await subjectOf(tx, item);
  if ('skip' in s) return { skip: s.skip };
  const current = item.subjectType === 'offer' ? 'Supply' : 'Demand';
  if (current === side) {
    // Same side: the side is confirmed and the side flag clears.
    if (item.subjectType === 'offer') {
      await tx.store.update('offers', item.id, { needs_review: false, review_reason: null, review_reason_code: null, side_source: 'User' });
      await bumpOffersUpdated(tx, [item.id]);
    } else {
      await tx.store.update('demands', item.id, { needs_review: false, review_reason: null, review_reason_code: null, side_source: 'User' });
      await bumpDemandsUpdated(tx, [item.id]);
    }
    if (s.rec) await announceReclassified(tx, actor, s.rec, item, 'side_set', side);
    return {};
  }
  if (!s.rec) return { skip: s.row.capture_mode === 'typed_in' ? 'typed-in-record' : 'not-uploaded' };
  const rec = s.rec;
  await reclassify(app, tx, rec, { side, action: 'set' } as never, side === 'Supply' ? 'offer' : 'demand', 'side_changed');
  const [created] = await tx.store.find('ingested_records', { external_source: rec.external_source, external_ref: rec.external_ref }, { limit: 1 });
  // A side set by a person is never overwritten by a re-upload (brief §15.1 step 2).
  if (created?.primary_subject_id && created.primary_subject_type === 'offer') {
    await tx.store.updateWhere('offers', { ingested_record_id: created.id }, { side_source: 'User' });
  } else if (created?.primary_subject_id && created.primary_subject_type === 'demand') {
    await tx.store.update('demands', created.primary_subject_id, { side_source: 'User' });
  }
  await announceReclassified(tx, actor, rec, item, 'side_set', side);
  return { newSubjectType: created?.primary_subject_type ?? null, newId: created?.primary_subject_id ?? null };
}

async function markNotRelevant(tx: Tx, actor: Actor, item: BulkItem): Promise<ItemResult> {
  const s = await subjectOf(tx, item);
  if ('skip' in s) return { skip: s.skip };
  const version = s.row.version + 1;
  if (item.subjectType === 'offer') {
    await tx.store.update('offers', item.id, { status: 'voided', void_reason: 'not_relevant', version });
    await tx.events.emit('offer.voided.v1', { aggregateType: 'offer', aggregateId: item.id, aggregateVersion: version }, { offerId: item.id, reason: 'not_relevant' });
  } else {
    await tx.store.update('demands', item.id, { status: 'voided', void_reason: 'not_relevant', version });
    await tx.events.emit('demand.voided.v1', { aggregateType: 'demand', aggregateId: item.id, aggregateVersion: version }, { demandId: item.id, reason: 'not_relevant' });
  }
  if (s.rec) await announceReclassified(tx, actor, s.rec, item, 'not_relevant');
  return {};
}

/** Open duplicate candidates a record is part of (CR-014 step 6, brief 15.4). */
async function openCandidatesOf(tx: Tx, item: BulkItem): Promise<MergeCandidateRow[]> {
  const where = { aggregate_type: item.subjectType, status: 'open' as const };
  const left = await tx.store.find('merge_candidates', { ...where, left_id: item.id });
  const right = await tx.store.find('merge_candidates', { ...where, right_id: item.id });
  return [...left, ...right].sort((a, b) => b.score - a.score);
}

/** Not a real record: removed like Not relevant, and its open duplicate suggestions are closed. */
async function markNotReal(tx: Tx, actor: Actor, item: BulkItem): Promise<ItemResult> {
  const r = await markNotRelevant(tx, actor, item);
  if ('skip' in r) return r;
  for (const c of await openCandidatesOf(tx, item))
    await tx.store.update('merge_candidates', c.id, { status: 'skipped', resolved_by: actor.userId, resolved_at: tx.now, note: 'not a real record' });
  return r;
}

/**
 * Apply suggestion (brief 15.4, S6-10): a duplicate pair rated high is merged (the listed or older record survives);
 * an Unsure side is confirmed as it stands; anything else is reported, never guessed.
 */
async function applySuggestion(app: App, tx: Tx, actor: Actor, item: BulkItem): Promise<ItemResult> {
  const s = await subjectOf(tx, item);
  if ('skip' in s) return { skip: s.skip };
  const cands = await openCandidatesOf(tx, item);
  const best = cands.find((c) => c.right_id && c.score >= HIGH_CONFIDENCE);
  if (best?.right_id) {
    const otherId = best.left_id === item.id ? best.right_id : best.left_id;
    const other = item.subjectType === 'offer' ? await tx.store.get('offers', otherId, { lock: true }) : await tx.store.get('demands', otherId, { lock: true });
    if (!other || other.status !== 'active') return { skip: 'not-found' };
    const listed = (r: OfferRow | DemandRow) => r.publication_level !== 'Private';
    const keepThis = listed(s.row) !== listed(other) ? listed(s.row) : s.row.created_at <= other.created_at;
    const survivorId = keepThis ? item.id : otherId;
    await mergeInTx(
      app,
      tx,
      { aggregateType: item.subjectType, survivorId, mergedIds: [survivorId === item.id ? otherId : item.id], candidateId: best.id, source: 'user', performedBy: actor.userId, userRequest: true },
      actor,
    );
    return { newSubjectType: item.subjectType, newId: survivorId };
  }
  if (cands.length) return { skip: 'not-high-confidence' };
  const unsure = s.row.needs_review && ['side_defaulted', 'side_unclear'].includes(s.row.review_reason_code ?? '');
  if (unsure) return setSide(app, tx, actor, item, item.subjectType === 'offer' ? 'Supply' : 'Demand');
  return { skip: 'no-suggestion' };
}

/** Other opportunities → Mumbai scope (brief §13.2): the row joins the Inbox, Calls, matching and listing. */
async function moveToScope(tx: Tx, item: BulkItem): Promise<ItemResult> {
  const s = await subjectOf(tx, item);
  if ('skip' in s) return { skip: s.skip };
  if (s.row.in_scope) return { skip: 'already-in-scope' };
  if (item.subjectType === 'offer') {
    await tx.store.update('offers', item.id, { in_scope: true });
    await bumpOffersUpdated(tx, [item.id]);
  } else {
    await tx.store.update('demands', item.id, { in_scope: true });
    await bumpDemandsUpdated(tx, [item.id]);
  }
  return {};
}

// --- projection ------------------------------------------------------------------------------------------------

export async function recordCallSignal(tx: Tx, subjectType: string, subjectId: string, at: Date) {
  if (subjectType !== 'offer' && subjectType !== 'demand') return;
  const row = await tx.store.get('inbox_signals', subjectId, { lock: true });
  if (row) {
    const last = row.last_call_at && row.last_call_at > at ? row.last_call_at : at;
    await tx.store.update('inbox_signals', row.id, { last_call_at: last, calls: row.calls + 1 });
  } else {
    await tx.store.insert('inbox_signals', { id: subjectId, subject_type: subjectType, last_call_at: at, calls: 1 });
  }
}

interface MatchPatch {
  demand_id: string;
  offer_ids?: string[];
  status: 'open' | 'closed';
  suggested_at?: Date;
  code?: string;
  score?: number;
  match_status?: 'Suggested' | 'Confirmed';
  flags?: string[];
  is_bundle?: boolean;
}

async function upsertMatch(tx: Tx, matchId: string, version: number, patch: MatchPatch) {
  const row = await tx.store.get('inbox_matches', matchId, { lock: true });
  if (row && version <= row.source_version) return;
  const extra = {
    ...(patch.code ? { code: patch.code } : {}),
    ...(patch.score !== undefined ? { score: patch.score } : {}),
    // a re-ranked suggestion never downgrades a confirmed match
    ...(patch.match_status && !(row?.match_status === 'Confirmed' && patch.match_status === 'Suggested') ? { match_status: patch.match_status } : {}),
    ...(patch.flags ? { flags: patch.flags } : {}),
    ...(patch.is_bundle !== undefined ? { is_bundle: patch.is_bundle } : {}),
  };
  if (row) {
    await tx.store.update('inbox_matches', matchId, {
      status: patch.status,
      demand_id: patch.demand_id,
      ...(patch.offer_ids ? { offer_ids: patch.offer_ids } : {}),
      ...(patch.suggested_at ? { suggested_at: patch.suggested_at } : {}),
      ...extra,
      source_version: version,
    });
  } else {
    await tx.store.insert('inbox_matches', {
      id: matchId,
      demand_id: patch.demand_id,
      offer_ids: patch.offer_ids ?? [],
      status: patch.status,
      suggested_at: patch.suggested_at ?? tx.now,
      code: null,
      score: null,
      match_status: 'Suggested',
      flags: [],
      is_bundle: false,
      ...extra,
      source_version: version,
    });
  }
}

const at = (inbound: Inbound, tx: Tx) => (inbound.occurredAt ? new Date(inbound.occurredAt) : tx.now);

export const onMatchSuggested = (tx: Tx, d: Data<'match.suggested.v1'>, inbound: Inbound) =>
  upsertMatch(tx, d.matchId, inbound.aggregateVersion, {
    demand_id: d.demandId,
    offer_ids: d.offerIds,
    status: 'open',
    suggested_at: at(inbound, tx),
    code: d.code,
    score: d.score,
    match_status: 'Suggested',
    flags: d.flags ?? [],
    is_bundle: d.isBundle ?? d.offerIds.length > 1,
  });
export const onMatchConfirmed = (tx: Tx, d: Data<'match.confirmed.v1'>, inbound: Inbound) =>
  upsertMatch(tx, d.matchId, inbound.aggregateVersion, { demand_id: d.demandId, offer_ids: d.offerIds, status: 'open', match_status: 'Confirmed' });
export const onMatchEnded = (tx: Tx, d: Data<'match.rejected.v1'> | Data<'match.closed.v1'>, inbound: Inbound) =>
  upsertMatch(tx, d.matchId, inbound.aggregateVersion, { demand_id: d.demandId, status: 'closed' });
export const onMatchReopened = (tx: Tx, d: Data<'match.reopened.v1'>, inbound: Inbound) =>
  upsertMatch(tx, d.matchId, inbound.aggregateVersion, { demand_id: d.demandId, status: 'open' });

/**
 * match.flagged.v1 (CR-014 step 6): keeps the flags of the Matches table (Reconfirm, price above budget) current. The
 * event has no version of its own, so it never moves the projection's source_version.
 */
export async function onMatchFlagged(tx: Tx, d: Data<'match.flagged.v1'>) {
  const row = await tx.store.get('inbox_matches', d.matchId, { lock: true });
  if (!row) return;
  const flags = d.cleared ? row.flags.filter((f) => f !== d.flag) : [...new Set([...row.flags, d.flag])];
  await tx.store.update('inbox_matches', row.id, { flags });
}

/**
 * offer.privacy_blocked.v1 (CR-014 step 6, brief 15.4 group 5): a listing attempt found a contact detail in the public
 * text. The offer goes to Review with that reason; it never blocks calls or listing elsewhere.
 */
export async function onPrivacyBlocked(tx: Tx, d: Data<'offer.privacy_blocked.v1'>) {
  const offer = await tx.store.get('offers', d.offerId, { lock: true });
  if (!offer || offer.status !== 'active' || offer.needs_review) return; // never overwrite another reason
  await tx.store.update('offers', offer.id, { needs_review: true, review_reason: 'Contact detail found in text', review_reason_code: 'contact_in_text' });
  await bumpOffersUpdated(tx, [offer.id]);
}
