// Inbox routes (CR-014 step 1): the table, the tile counts and the bulk actions. Contacts are returned in full to staff
// unless the tenant's Pilot mode is ON; service callers never get them.
import { HttpError, decodeCursor, encodeCursor } from '@11e/http';
import type { operations } from '@11e/contracts/records';
import type { Service } from '@11e/http';
import type { Actor } from '../../application/context.js';
import { REVIEW_BULK_MAX, inboxBulk, inboxTiles, pilotModeOf } from '../../application/inbox.js';
import type { InboxContactRow, InboxFilter, InboxQueryRow, InboxSort } from '../../application/inbox-model.js';
import { advertiserTag, configLabel, flagText, typeLabel } from '../../domain/inbox.js';
import { inrWords, whyItFits } from '../../domain/match-text.js';
import type { AppDeps } from '../../deps.js';
import { actorOf, json, withIdempotency, wrap } from './support.js';

type Ops = operations;

export const isStaff = (actor: Actor) => !actor.role.startsWith('service:') && actor.role !== 'System';

export function inboxRowDto(r: InboxQueryRow, contact: InboxContactRow | undefined, masked: boolean) {
  const showContact = !masked && contact !== undefined;
  return {
    subjectType: r.subject_type,
    id: r.id,
    code: r.code,
    side: r.side,
    reviewGroup: r.review_group,
    reviewReasonText: r.review_group ? REVIEW_TEXT[r.review_group] : null,
    typeLabel: typeLabel(r.segment, r.deal_types, r.market, r.property_types),
    segment: r.segment,
    dealTypes: r.deal_types,
    market: r.market,
    locality: r.localities[0] ?? null,
    moreLocalities: Math.max(0, r.localities.length - 1),
    config: configLabel(r.bhk_min, r.bhk_max, r.property_types),
    areaSqftMin: r.area_sqft_min,
    areaSqftMax: r.area_sqft_max,
    areaBasis: r.area_basis,
    priceKind: r.price_kind,
    priceInrMin: r.price_min,
    priceInrMax: r.price_max,
    priceText: r.price_text,
    advertiserName: masked ? r.name_initials : r.person_name,
    companyName: r.company_name,
    advertiserTag: advertiserTag(r.party_type),
    personId: r.person_id,
    personCode: null,
    adsFromSamePhone: Math.max(0, (contact?.linked_records ?? 1) - 1),
    hasContact: r.has_contact,
    contactMasked: masked && r.has_contact,
    contact: showContact ? { phones: contact.phones, whatsappPhone: contact.whatsapp, emails: contact.emails } : null,
    seenIn: { sourceName: r.source_name, date: r.source_date ?? r.seen_on, timesSeen: r.times_seen ?? 1 },
    complete: r.completeness ?? null,
    listBlockReason: r.subject_type === 'offer' && !r.ready_to_list ? (r.list_block_reason ?? null) : null,
    matchCount: r.match_count,
    hasNewMatch: r.has_new_match,
    state: r.state,
    flag: flagText(r.needs_review, r.review_reason_code, r.review_reason, r.outside, r.row_flags),
    readyToList: r.ready_to_list,
    enquiryWaiting: r.enquiry_waiting,
    createdAt: r.created_at.toISOString(),
    uploadedToday: r.today,
    region: r.region,
    business: r.business,
    tags: r.tags,
  };
}

/** Brief 15.4: one plain sentence per Review group. */
const REVIEW_TEXT: Record<1 | 2 | 3 | 4 | 5, string> = {
  1: 'Possible duplicate of a listed record',
  2: 'Side not confirmed (has a phone and a price)',
  3: 'Possible duplicate',
  4: 'Side not confirmed',
  5: 'Contact detail found in text',
};

/** One side of a match row (CR-014 step 6, brief 10.3): what the Matches table shows about a record. */
function matchSideDto(r: InboxQueryRow, contact: InboxContactRow | undefined, masked: boolean) {
  const showContact = !masked && contact !== undefined;
  const area =
    r.area_sqft_min !== null
      ? `${r.area_sqft_min.toLocaleString('en-IN')}${r.area_sqft_max !== null && r.area_sqft_max !== r.area_sqft_min ? ` to ${r.area_sqft_max.toLocaleString('en-IN')}` : ''} sq ft`
      : null;
  const amount = r.price_min ?? r.price_max;
  const unit = r.price_kind === 'rent' || r.price_kind === 'budget_rent' ? '/month' : '';
  const price = amount === null ? null : r.subject_type === 'demand' ? `up to ${inrWords(r.price_max ?? amount)}${unit}` : `${inrWords(amount)}${unit}`;
  return {
    id: r.id,
    code: r.code,
    subjectType: r.subject_type,
    typeLabel: typeLabel(r.segment, r.deal_types, r.market, r.property_types),
    locality: r.localities[0] ?? null,
    config: configLabel(r.bhk_min, r.bhk_max, r.property_types),
    areaText: area,
    priceText: price,
    advertiserName: masked ? r.name_initials : r.person_name,
    advertiserTag: advertiserTag(r.party_type),
    contactMasked: masked && r.has_contact,
    contact: showContact ? { phones: contact.phones, whatsappPhone: contact.whatsapp, emails: contact.emails } : null,
  };
}

const MAX_PAGE = 100;
const MAX_EXPORT = 1000;

export function registerInboxRoutes(svc: Service<Ops>, deps: AppDeps): void {
  const { app } = deps;

  svc.op(
    'listInbox',
    wrap(async (c, { query }) => {
      const actor = actorOf(c);
      const max = query.export ? MAX_EXPORT : MAX_PAGE;
      const limit = Math.min(query.limit ?? 50, max);
      const pos = decodeCursor<{ o?: number }>(query.cursor);
      const offset = pos?.o ?? 0;
      if (!Number.isInteger(offset) || offset < 0 || offset > 100_000)
        throw new HttpError(400, 'validation-failed', { errors: [{ field: 'cursor', code: 'invalid-cursor' }] });
      const filter: InboxFilter = {
        ids: query.ids,
        tile: query.tile,
        side: query.side,
        locality: query.locality,
        segment: query.segment,
        deal: query.deal,
        ownerOnly: query.ownerOnly,
        readyToList: query.readyToList,
        todaysFile: query.todaysFile,
        hasPhone: query.hasPhone,
        priceMissing: query.priceMissing,
        scope: query.ids?.length ? 'all' : (query.scope ?? 'mumbai'),
        includeNotRelevant: query.includeNotRelevant,
        review: query.review,
        q: query.q,
      };
      const now = app.clock.now();
      const { rows, total, contacts, masked } = await app.uow.run(actor, async (tx) => {
        const page = await tx.q.listInbox(now, filter, (query.sort ?? 'default') as InboxSort, { offset, limit });
        const hidden = !isStaff(actor) || (await pilotModeOf(app, tx));
        const ids = page.rows.map((r) => r.person_id).filter((x): x is string => !!x);
        return { ...page, masked: hidden, contacts: await tx.q.inboxContacts(ids) };
      });
      const byPerson = new Map(contacts.map((x) => [x.person_id, x]));
      const items = rows.map((r) => inboxRowDto(r, r.person_id ? byPerson.get(r.person_id) : undefined, masked));
      const nextCursor = offset + rows.length < total && rows.length === limit ? encodeCursor({ o: offset + rows.length }) : null;
      return json(c, { items, nextCursor, total });
    }),
  );

  svc.op(
    'listMatchRows',
    wrap(async (c, { query }) => {
      const actor = actorOf(c);
      const top = query.demandId || query.offerId ? query.top : undefined;
      const limit = Math.min(top ?? query.limit ?? 50, MAX_PAGE);
      const pos = decodeCursor<{ o?: number }>(query.cursor);
      const offset = top ? 0 : (pos?.o ?? 0);
      if (!Number.isInteger(offset) || offset < 0 || offset > 100_000)
        throw new HttpError(400, 'validation-failed', { errors: [{ field: 'cursor', code: 'invalid-cursor' }] });
      const now = app.clock.now();
      const { items, more } = await app.uow.run(actor, async (tx) => {
        const found = await tx.q.listMatchRows({ status: query.status, bundle: query.bundle, demandId: query.demandId, offerId: query.offerId }, { offset, limit: limit + 1 });
        const page = found.slice(0, limit);
        const ids = [...new Set(page.flatMap((m) => [m.demand_id, ...m.offer_ids]))];
        const rows = ids.length ? (await tx.q.listInbox(now, { ids, scope: 'all', includeNotRelevant: true }, 'default', { offset: 0, limit: 1000 })).rows : [];
        const byId = new Map(rows.map((r) => [r.id, r]));
        const hidden = !isStaff(actor) || (await pilotModeOf(app, tx));
        const contacts = await tx.q.inboxContacts(rows.map((r) => r.person_id).filter((x): x is string => !!x));
        const byPerson = new Map(contacts.map((x) => [x.person_id, x]));
        const side = (id: string) => {
          const r = byId.get(id);
          return r ? matchSideDto(r, r.person_id ? byPerson.get(r.person_id) : undefined, hidden) : undefined;
        };
        const out = page.flatMap((m) => {
          const d = byId.get(m.demand_id);
          const offers = m.offer_ids.map((id) => byId.get(id)).filter((r): r is InboxQueryRow => !!r);
          const demand = side(m.demand_id);
          const supply = m.offer_ids.map((id) => side(id)).filter((s): s is NonNullable<typeof s> => !!s);
          if (!d || !demand || !supply.length || !m.code || m.score === null) return [];
          return [
            {
              id: m.id,
              code: m.code,
              status: m.match_status,
              score: m.score,
              isBundle: m.is_bundle,
              flags: m.flags,
              reconfirm: m.flags.includes('reconfirm'),
              suggestedAt: m.suggested_at.toISOString(),
              whyItFits: whyItFits(d, offers),
              demand,
              supply,
            },
          ];
        });
        return { items: out, more: found.length > limit };
      });
      return json(c, { items, nextCursor: !top && more ? encodeCursor({ o: offset + limit }) : null });
    }),
  );

  svc.op(
    'getInboxTiles',
    wrap(async (c, { query }) => {
      const actor = actorOf(c);
      const t = await inboxTiles(app, actor, query.matchesSeenAt ? new Date(query.matchesSeenAt) : undefined, query.fresh ?? false);
      return json(c, {
        computedAt: t.computedAt.toISOString(),
        newToday: { total: t.newToday, supply: t.newSupply, demand: t.newDemand },
        readyToList: t.readyToList,
        needsSide: t.needsSide,
        enquiriesToCall: t.enquiriesToCall,
        newMatches: t.newMatches,
        actionToday: t.enquiriesToCall + t.newMatches + t.needsSideToday,
      });
    }),
  );

  svc.op(
    'inboxBulkAction',
    wrap(async (c, { body }) => {
      const actor = actorOf(c);
      if (body.action === 'setSide' && !body.side)
        throw new HttpError(400, 'validation-failed', { errors: [{ field: 'side', code: 'required' }] });
      if ((body.action === 'markNotReal' || body.action === 'applySuggestion') && body.items.length > REVIEW_BULK_MAX)
        throw new HttpError(400, 'validation-failed', { errors: [{ field: 'items', code: 'too-many', message: `At most ${REVIEW_BULK_MAX} rows at once` }] });
      return withIdempotency(c, deps, actor, body, async () => ({
        status: 200,
        body: await inboxBulk(app, actor, { action: body.action, side: body.side, items: body.items }),
      }));
    }),
  );
}
