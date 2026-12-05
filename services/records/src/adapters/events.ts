// Event consumers for q_records (contracts/asyncapi/events.yaml x-consumers: records). Handlers run inside the
// drain transaction together with processed_events dedupe (libs/outbox); stale journeys/listings events are dropped
// by version (inbound_versions / exit_version / publication_version). Unknown event types are dead-lettered.
import type { EventHandlers } from '@11e/outbox';
import { systemActor } from '../application/context.js';
import { ingestBatch } from '../application/ingest.js';
import {
  onMatchConfirmed,
  onMatchEnded,
  onMatchFlagged,
  onMatchReopened,
  onMatchSuggested,
  onListabilityChanged,
  onPrivacyBlocked,
  onTenantSettingsChanged,
} from '../application/inbox.js';
import {
  onCallLogged,
  onDealCancelled,
  onDealClosed,
  onDemandExited,
  onDemandReactivated,
  onLeaseRenewalDue,
  onOfferConfirmed,
  onOfferRetired,
  onPublicationChanged,
  onReviewResolved,
  onSiteVisitCompleted,
} from '../application/reactions.js';
import type { AppDeps } from '../deps.js';
import { bindTx } from './db/uow.js';
import type { RecordsDb } from './db/schema.js';

export function eventHandlers(deps: AppDeps): EventHandlers<RecordsDb> {
  const { app } = deps;
  const txOf = (trx: Parameters<typeof bindTx>[0], e: { tenantId: string; correlationId: string }) =>
    bindTx(trx, systemActor(e.tenantId, e.correlationId));
  const inbound = (e: { aggregateId: string; aggregateVersion: number; occurredAt?: string }) => ({
    aggregateId: e.aggregateId,
    aggregateVersion: e.aggregateVersion,
    occurredAt: e.occurredAt,
  });
  return {
    'rows.classified.v1': async (event, { trx }) => {
      const actor = systemActor(event.tenantId, event.correlationId);
      const tx = bindTx(trx, actor);
      const { uploadId, batchNo } = event.data;
      await ingestBatch(app, actor, event.data, {
        alreadyApplied: async () => (await tx.store.find('upload_batches', { upload_id: uploadId, batch_no: batchNo }, { limit: 1 })).length > 0,
        markApplied: async (rows) => {
          await tx.store.insertIgnore('upload_batches', {
            id: app.ids.next(),
            upload_id: uploadId,
            batch_no: batchNo,
            status: 'applied',
            rows_applied: rows,
            applied_at: new Date(),
          });
        },
      });
    },
    'review_item.resolved.v1': (e, { trx }) => onReviewResolved(app, txOf(trx, e), e.data, inbound(e)),
    'offer.confirmed.v1': (e, { trx }) => onOfferConfirmed(txOf(trx, e), e.data),
    'site_visit.completed.v1': (e, { trx }) => onSiteVisitCompleted(txOf(trx, e), e.data),
    'call.logged.v1': (e, { trx }) => onCallLogged(txOf(trx, e), e.data, new Date(e.occurredAt)),
    'demand.exited.v1': (e, { trx }) => onDemandExited(app, txOf(trx, e), e.data, inbound(e)),
    'demand.reactivated.v1': (e, { trx }) => onDemandReactivated(txOf(trx, e), e.data, inbound(e)),
    'deal.closed.v1': (e, { trx }) => onDealClosed(app, txOf(trx, e), e.data),
    'deal.cancelled.v1': (e, { trx }) => onDealCancelled(txOf(trx, e), e.data),
    'offer.retired.v1': (e, { trx }) => onOfferRetired(app, txOf(trx, e), e.data),
    'lease_renewal.due.v1': (e, { trx }) => onLeaseRenewalDue(app, txOf(trx, e), e.data),
    'publication.changed.v1': (e, { trx }) => onPublicationChanged(txOf(trx, e), e.data, inbound(e)),
    // CR-014 step 1: Inbox projection and tenant settings
    'match.suggested.v1': (e, { trx }) => onMatchSuggested(txOf(trx, e), e.data, inbound(e)),
    'match.confirmed.v1': (e, { trx }) => onMatchConfirmed(txOf(trx, e), e.data, inbound(e)),
    'match.rejected.v1': (e, { trx }) => onMatchEnded(txOf(trx, e), e.data, inbound(e)),
    'match.closed.v1': (e, { trx }) => onMatchEnded(txOf(trx, e), e.data, inbound(e)),
    'match.reopened.v1': (e, { trx }) => onMatchReopened(txOf(trx, e), e.data, inbound(e)),
    'match.flagged.v1': (e, { trx }) => onMatchFlagged(txOf(trx, e), e.data),
    'offer.privacy_blocked.v1': (e, { trx }) => onPrivacyBlocked(txOf(trx, e), e.data),
    'tenant.settings_changed.v1': (e, { trx }) => onTenantSettingsChanged(txOf(trx, e), e.data, inbound(e)),
    // CR-014 step 4: listings' answer to the listing rules L1 to L9
    'offer.listability_changed.v1': (e, { trx }) => onListabilityChanged(txOf(trx, e), e.data, inbound(e)),
  };
}
