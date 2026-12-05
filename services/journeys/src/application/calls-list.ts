// Calls list (CR-014 step 1, brief §8.1): one ranked list of today's calls for both teams, no capacity; a plain-words
// reason on every row; Add to calls by hand (rank 8).
import { istStartOfDay, addDays } from '../domain/dates.js';
import type { CallsListRow } from './model.js';
import type { Tx } from './ports.js';

const ago = (at: Date | null, now: Date): string => {
  if (!at) return '';
  const mins = Math.max(0, Math.round((now.getTime() - at.getTime()) / 60_000));
  if (mins < 60) return `, ${mins} min ago`;
  const hours = Math.round(mins / 60);
  if (hours < 48) return `, ${hours} hour${hours === 1 ? '' : 's'} ago`;
  return `, ${Math.round(hours / 24)} days ago`;
};

/** One plain sentence: why this record is on today's list. */
export function reasonText(r: CallsListRow, now: Date): string {
  if (r.reason === 'call_back') return 'Call back as agreed.';
  switch (r.call_rank) {
    case 1:
      return `Enquiry from website${ago(r.reason_at, now)}.`;
    case 2:
      if (r.open_matches > 0)
        return r.subject_type === 'offer'
          ? `Matched to ${r.open_matches} demand${r.open_matches === 1 ? '' : 's'}.`
          : `${r.open_matches} match${r.open_matches === 1 ? '' : 'es'} to review.`;
      return 'New match found.';
    case 3:
      return r.reason === 'follow_up' ? 'Deal follow-up due.' : r.reason === 'visit' ? 'Site visit this week.' : 'Follow-up due.';
    case 4:
      return r.price_missing ? 'Owner, price missing.' : 'Owner, not yet called.';
    case 5:
      return r.price_missing ? 'Price missing.' : 'Details to confirm.';
    case 6:
      return r.day_count !== null ? `Last confirmed ${r.day_count} days ago.` : 'Going stale.';
    case 8:
      return 'Added to calls by hand.';
    default:
      return r.reason === 'unreachable' ? 'Tried before, not reached.' : 'Due for a call.';
  }
}

export function callsListItem(r: CallsListRow, now: Date) {
  return {
    id: r.item_id,
    subjectType: r.subject_type,
    subjectId: r.subject_id,
    subjectCode: r.subject_code,
    callRank: r.call_rank,
    queue: r.call_rank <= 3 ? ('must_call' as const) : ('should_call' as const),
    reasonText: reasonText(r, now),
    reasonAt: r.reason_at ? r.reason_at.toISOString() : null,
    assignedUserId: r.assignee_user_id,
    lifeStage: (r.life_stage as 'Fresh' | null) ?? null,
    dayCount: r.day_count,
    attempts: r.attempts,
    nextCallDate: r.next_call_date,
  };
}

export async function callsListPage(tx: Tx, queueOf: string, page: { offset: number; limit: number }) {
  const assignee = queueOf === 'everyone' ? undefined : queueOf;
  const endOfToday = istStartOfDay(addDays(tx.today, 1));
  const [list, done] = await Promise.all([
    tx.q.callsList({ assignee, now: tx.now, endOfToday, today: tx.today }, page),
    tx.q.callsLoggedCount(assignee ?? null, istStartOfDay(tx.today)),
  ]);
  return {
    items: list.rows.map((r) => callsListItem(r, tx.now)),
    total: list.total,
    callsDoneToday: done,
    callsLeft: list.total,
    generatedAt: tx.now.toISOString(),
  };
}

export async function addToCallsList(
  tx: Tx,
  caller: { userId: string },
  items: readonly { subjectType: 'offer' | 'demand'; subjectId: string }[],
) {
  let added = 0;
  let alreadyListed = 0;
  const skipped: { subjectId: string; reason: 'unknown-record' | 'no-contact' | 'closed' }[] = [];
  for (const it of items) {
    const view = it.subjectType === 'offer' ? await tx.rows.get('offer_view', it.subjectId) : await tx.rows.get('demand_view', it.subjectId);
    if (!view) {
      skipped.push({ subjectId: it.subjectId, reason: 'unknown-record' });
      continue;
    }
    if (view.voided || view.merged_into) {
      skipped.push({ subjectId: it.subjectId, reason: 'closed' });
      continue;
    }
    if (view.has_contact === false) {
      skipped.push({ subjectId: it.subjectId, reason: 'no-contact' });
      continue;
    }
    const ok = await tx.q.addCallsListItem({ id: tx.newId(), subjectType: it.subjectType, subjectId: it.subjectId, subjectCode: view.code, addedBy: caller.userId, at: tx.now });
    if (ok) added += 1;
    else alreadyListed += 1;
  }
  return { added, alreadyListed, skipped };
}

