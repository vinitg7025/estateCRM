// Deal Desk use cases (CR-021): share, unshare, preview, the staff list and the public masked feed.
// Each offer runs in its own transaction, so one failure never blocks the rest of a bulk call.
import {
  DEAL_DESK_REASONS,
  dealDeskMandate,
  dealDeskReasons,
  firstDealDeskReason,
} from '../domain/dealDesk.js';
import type { DealDeskMandate, DealDeskReason } from '../domain/dealDesk.js';
import { contentOf } from '../domain/projection.js';
import type { Services } from './context.js';
import { ensurePublicId, loadFacts, newPublication, savePublication } from './engine.js';
import type { Actor } from './publication.js';
import type { DealDeskFilter, DealDeskRow } from './ports.js';
import { runScan } from './scan.js';

export interface DealDeskActor extends Actor {
  role: string;
}

export type Outcome = { ok: true; offerId: string; publicId: string | null } | { ok: false; offerId: string; reason: string };

const ref = (r: DealDeskRow) => r.payload as unknown as DealDeskMandate;

/** Share one offer (idempotent: an offer already shared is refreshed, not duplicated). */
export async function shareOffer(s: Services, actor: DealDeskActor, idOrCode: string): Promise<Outcome> {
  return s.uow.run(actor.tenantId, actor.correlationId, async (store): Promise<Outcome> => {
    const id = await store.findOfferId(idOrCode);
    const facts = id ? await loadFacts(store, 'offer', id) : undefined;
    if (!id || !facts || facts.type !== 'offer')
      return { ok: false, offerId: idOrCode, reason: DEAL_DESK_REASONS.not_found };
    const offer = facts.offer;
    // D3: a Supply agent shares only their own offers; Managers and Admins share any.
    if (actor.role === 'Supply agent' && offer.ownerUserId !== actor.userId)
      return { ok: false, offerId: id, reason: DEAL_DESK_REASONS.not_yours };
    const reasons = dealDeskReasons(offer);
    if (reasons.length) return { ok: false, offerId: id, reason: firstDealDeskReason(reasons) };

    const pub = await newPublication(s, store, 'offer', id);
    const publicId = await ensurePublicId(s, store, pub);
    const now = s.clock.now();
    const existing = await store.getDealDesk(id);
    const sharedAt = existing?.sharedAt ?? now;
    const mandate = dealDeskMandate({ offer, publicId, sharedAt, updatedAt: now });

    // The blocking privacy scan on everything free text the card carries (title, location, summary).
    const settings = await store.getSettings();
    const scan = await runScan(
      s,
      store,
      { subjectType: 'offer', subjectId: id, offer, project: facts.project },
      `${mandate.title}. ${mandate.location.line}. ${mandate.summary}`,
      { includePhotos: false, scannedBy: actor.userId, settings },
    );
    pub.lastScanId = scan.record.id;
    if (scan.blocked) {
      // The scan row is kept; nothing is shared.
      await savePublication(s, store, pub);
      return { ok: false, offerId: id, reason: DEAL_DESK_REASONS.privacy_blocked };
    }

    const hash = s.sha256(contentOf(mandate as unknown as Record<string, unknown>));
    const changed = !existing || existing.payloadHash !== hash;
    if (changed)
      await store.upsertDealDesk({
        offerId: id,
        code: offer.code,
        publicId,
        payload: mandate as unknown as Record<string, unknown>,
        payloadHash: hash,
        segment: mandate.segment,
        dealType: mandate.dealType,
        sharedAt,
        sharedBy: existing?.sharedBy ?? actor.userId,
        updatedAt: now,
      });
    await savePublication(s, store, pub);
    if (!existing) {
      await store.emitDealDeskShared({ offerId: id, publicId, sharedBy: actor.userId, version: pub.version });
      await store.emitAudit({
        action: 'deal_desk.shared',
        actorUserId: actor.userId,
        subjectType: 'offer',
        subjectId: id,
        via: 'ui',
        details: { publicId },
      });
    }
    return { ok: true, offerId: id, publicId };
  });
}

/** Take one offer off the Deal Desk. A Supply agent may take down only their own. */
export async function unshareOffer(s: Services, actor: DealDeskActor, idOrCode: string): Promise<Outcome> {
  return s.uow.run(actor.tenantId, actor.correlationId, async (store): Promise<Outcome> => {
    const id = await store.findOfferId(idOrCode);
    if (!id) return { ok: false, offerId: idOrCode, reason: DEAL_DESK_REASONS.not_found };
    const row = await store.getDealDesk(id);
    if (!row) return { ok: false, offerId: id, reason: 'Not shared on the Deal Desk' };
    const offer = await store.getOffer(id);
    if (actor.role === 'Supply agent' && offer?.ownerUserId !== actor.userId)
      return { ok: false, offerId: id, reason: DEAL_DESK_REASONS.not_yours };
    await store.deleteDealDesk(id);
    const pub = await newPublication(s, store, 'offer', id);
    await savePublication(s, store, pub);
    await store.emitDealDeskUnshared({
      offerId: id,
      publicId: row.publicId,
      reason: 'user',
      unsharedBy: actor.userId,
      version: pub.version,
    });
    await store.emitAudit({
      action: 'deal_desk.unshared',
      actorUserId: actor.userId,
      subjectType: 'offer',
      subjectId: id,
      via: 'ui',
      details: { publicId: row.publicId },
    });
    return { ok: true, offerId: id, publicId: row.publicId };
  });
}

export interface Preview {
  offerId: string;
  code: string | null;
  eligible: boolean;
  reason: string | null;
  shared: boolean;
  mandate: DealDeskMandate | null;
}

/** Exactly what the website would show, built by the same projection as the feed. Writes nothing. */
export async function previewOffers(s: Services, actor: Actor, idsOrCodes: readonly string[]): Promise<Preview[]> {
  return s.uow.run(actor.tenantId, actor.correlationId, async (store) => {
    const out: Preview[] = [];
    for (const idOrCode of [...new Set(idsOrCodes)]) {
      const id = await store.findOfferId(idOrCode);
      const offer = id ? await store.getOffer(id) : undefined;
      if (!id || !offer) {
        out.push({ offerId: idOrCode, code: null, eligible: false, reason: DEAL_DESK_REASONS.not_found, shared: false, mandate: null });
        continue;
      }
      const row = await store.getDealDesk(id);
      const reasons: DealDeskReason[] = dealDeskReasons(offer);
      const now = s.clock.now();
      const mandate =
        reasons.length === 0
          ? (dealDeskMandate({ offer, publicId: row?.publicId ?? 'Assigned on share', sharedAt: row?.sharedAt ?? now, updatedAt: now }) ?? null)
          : null;
      out.push({
        offerId: id,
        code: offer.code,
        eligible: reasons.length === 0 && mandate !== null,
        reason: reasons.length ? firstDealDeskReason(reasons) : null,
        shared: Boolean(row),
        mandate,
      });
    }
    return out;
  });
}

export async function listDealDesk(
  s: Services,
  actor: Actor,
  filter: DealDeskFilter,
  limit: number,
  after: { t: string; id: string } | undefined,
): Promise<DealDeskRow[]> {
  return s.uow.run(actor.tenantId, actor.correlationId, (store) => store.listDealDesk(filter, limit + 1, after));
}

/** The website feed: tenant from the API key, masked payloads only. */
export async function listDealDeskPublic(
  s: Services,
  tenantId: string,
  correlationId: string,
  filter: DealDeskFilter,
  limit: number,
  after: { t: string; id: string } | undefined,
): Promise<{ items: DealDeskMandate[]; next: { t: string; id: string } | null }> {
  const rows = await s.uow.run(tenantId, correlationId, (store) => store.listDealDesk(filter, limit + 1, after));
  const page = rows.slice(0, limit);
  const last = page.at(-1);
  return {
    items: page.map(ref),
    next: rows.length > limit && last ? { t: last.sharedAt.toISOString(), id: last.offerId } : null,
  };
}
