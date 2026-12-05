// Event helpers: aggregateVersion = the row version after the change (records LLD §5.1), facts from fresh views.
import { randomUUID } from 'node:crypto';
import type { EventDataMap } from '@11e/contracts/events';
import { demandFacts, offerFacts, priceSnapshot, projectFacts } from './facts.js';
import type { OfferRow } from './model.js';
import { demandReadiness, offerReadiness } from './completeness.js';
import type { DemandView, OfferView } from './queries.js';
import type { Tx } from './ports.js';

const PRICE_HISTORY_FIELDS = ['salePriceInrMin', 'salePriceInrMax', 'rentMonthlyInrMin', 'rentMonthlyInrMax', 'depositInr'] as const;

/** CR-014 step 3: keeps the stored score equal to the facts every event carries (recomputed on every write). */
async function storeOfferScore(tx: Tx, v: OfferView) {
  const { completeness } = offerReadiness(v);
  if (v.offer.completeness !== completeness) await tx.store.update('offers', v.offer.id, { completeness });
}
async function storeDemandScore(tx: Tx, v: DemandView) {
  const { completeness } = demandReadiness(v);
  if (v.demand.completeness !== completeness) await tx.store.update('demands', v.demand.id, { completeness });
}

/** Emits offer.created.v1 for offers inserted at version 1. */
export async function emitOffersCreated(tx: Tx, offerIds: readonly string[]): Promise<void> {
  for (const v of await tx.q.offerViews(offerIds)) {
    await storeOfferScore(tx, v);
    await tx.events.emit('offer.created.v1', agg('offer', v.offer.id, v.offer.version), offerFacts(v));
  }
}

/**
 * Bumps each offer's version and emits offer.updated.v1 with the full current facts. Use after a change to the offer,
 * its property or its project (the offer facts include them).
 */
export async function bumpOffersUpdated(tx: Tx, offerIds: readonly string[]): Promise<void> {
  const ids = [...new Set(offerIds)];
  if (!ids.length) return;
  const rows = await tx.store.getMany('offers', ids);
  for (const o of rows) await tx.store.update('offers', o.id, { version: o.version + 1 });
  for (const v of await tx.q.offerViews(ids)) {
    if (v.offer.status === 'voided') continue;
    await storeOfferScore(tx, v);
    await tx.events.emit('offer.updated.v1', agg('offer', v.offer.id, v.offer.version), offerFacts(v));
  }
}

/** Emits offer.updated.v1 for offers whose version the caller already bumped. */
export async function emitOffersUpdated(tx: Tx, offerIds: readonly string[]): Promise<void> {
  for (const v of await tx.q.offerViews([...new Set(offerIds)])) {
    await storeOfferScore(tx, v);
    await tx.events.emit('offer.updated.v1', agg('offer', v.offer.id, v.offer.version), offerFacts(v));
  }
}

/** Active offers of these properties. */
export async function activeOfferIdsOf(tx: Tx, propertyIds: readonly string[]): Promise<string[]> {
  const offers = await tx.store.findIn('offers', 'property_id', propertyIds, { status: 'active' });
  return offers.map((o) => o.id);
}

/**
 * Emits offer.price_changed.v1 when a price field differs between `before` and the stored row. Every event on an
 * aggregate gets its own version (the row version is bumped per event), so consumers that drop versions they have
 * already applied never lose the following offer.updated.v1.
 */
export async function emitPriceChanged(
  tx: Tx,
  before: OfferRow,
  cause: EventDataMap['offer.price_changed.v1']['cause'],
  by: string | null = null,
): Promise<boolean> {
  const after = await tx.store.get('offers', before.id);
  if (!after) return false;
  const prev = priceSnapshot(before) as Record<string, number | null | undefined>;
  const cur = priceSnapshot(after) as Record<string, number | null | undefined>;
  if (JSON.stringify(prev) === JSON.stringify(cur)) return false;
  // CR-014 step 5 (S5-6): the old and new value of every price field that moved, kept for the History tab
  const rows = PRICE_HISTORY_FIELDS.filter((k) => (prev[k] ?? null) !== (cur[k] ?? null)).map((field) => ({
    id: randomUUID(),
    offer_id: after.id,
    field,
    previous_inr: prev[field] ?? null,
    current_inr: cur[field] ?? null,
    source: (cause === 'call' || cause === 'price_sheet' || cause === 'upload' ? cause : 'edit') as 'edit' | 'call' | 'price_sheet' | 'upload',
    changed_by: by,
    changed_at: tx.now,
    created_at: tx.now,
    updated_at: tx.now,
  }));
  if (rows.length) await tx.store.insert('offer_price_history', rows);
  const version = after.version + 1;
  await tx.store.update('offers', after.id, { version });
  await tx.events.emit('offer.price_changed.v1', agg('offer', after.id, version), {
    offerId: after.id,
    previous: prev as EventDataMap['offer.price_changed.v1']['previous'],
    current: cur as EventDataMap['offer.price_changed.v1']['current'],
    ...(cause ? { cause } : {}),
  });
  return true;
}

/** Bumps the offer version and emits offer.record_stage_changed.v1. */
export async function emitStageChanged(tx: Tx, offerId: string, from: string, to: string, changedBy: string, hasRealPhotos: boolean) {
  const row = await tx.store.get('offers', offerId);
  if (!row) return;
  const version = row.version + 1;
  await tx.store.update('offers', offerId, { version });
  await tx.events.emit('offer.record_stage_changed.v1', agg('offer', offerId, version), {
    offerId,
    from,
    to,
    hasRealPhotos,
    changedBy,
  });
}

export async function emitDemand(tx: Tx, type: 'demand.created.v1' | 'demand.updated.v1', demandIds: readonly string[]) {
  for (const v of await tx.q.demandViews([...new Set(demandIds)])) {
    await storeDemandScore(tx, v);
    await tx.events.emit(type, agg('demand', v.demand.id, v.demand.version), demandFacts(v));
  }
}

/** Bumps each demand's version and emits demand.updated.v1. */
export async function bumpDemandsUpdated(tx: Tx, demandIds: readonly string[]): Promise<void> {
  const ids = [...new Set(demandIds)];
  const rows = await tx.store.getMany('demands', ids);
  for (const d of rows) await tx.store.update('demands', d.id, { version: d.version + 1 });
  await emitDemand(tx, 'demand.updated.v1', ids);
}

export async function emitProject(tx: Tx, type: 'project.created.v1' | 'project.updated.v1', projectId: string) {
  const [v] = await tx.q.projectViews([projectId]);
  if (v) await tx.events.emit(type, agg('project', v.project.id, v.project.version), projectFacts(v));
}

export const agg = (aggregateType: string, aggregateId: string, aggregateVersion: number) => ({
  aggregateType,
  aggregateId,
  aggregateVersion,
});
