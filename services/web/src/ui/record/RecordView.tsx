'use client';
// Record screen (CR-019 step 1; brief §8.2 call mode, §8.6 open mode, §8.7 cleanup, rule 8.8 control budget).
// Header: one-line facts, advertiser with tag, the phone large with dial and WhatsApp, age tag, small grey code, other ads
// from the same number, Add another. A one-line status (the three axes live in History). Missing now (empty required
// fields as inputs), Known details (collapsed, pencil per field). Six outcome buttons and Save and next. Five tabs:
// Details, History, Matches, Source rows, Same phone. Outcome effects beyond today's call outcomes are build step 5.
import { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { panelFor } from '../cards/registry';
import { LifeStage, Tabs } from '../cards/common';
import { call, describeError, newIdempotencyKey, notifyDataChanged, useResource } from '../lib/api';
import { date } from '../lib/format';
import { areaText, displayPhone, priceText, seenText, waLink } from '../inbox/format';
import { MatchesView } from '../matches/MatchesView';
import { NotesBox, OriginalAd } from './RecordExtras';
import { PhotoManager } from './Photos';
import type { Row } from '../inbox/InboxView';
import { CALLS_QUEUE_KEY } from '../calls/CallsView';
import { DEAL_DESK_ROLES, DealDeskShare } from '../dealdesk/DealDeskShare';
import { useShell } from '../shell/ShellProvider';
import { parsePrice } from './parse';
import { AREA_UNITS, DEMAND_OUTCOMES, NO_NEXT_DATE, OUTCOMES, applyProposal, areaToSqft, defaultNextCall, formatInrShort, liveScore } from './call-screen';
import type { Applied, NoteProposal, OutcomeKey } from './call-screen';

type Facts = Record<string, unknown> & { id: string; code: string; version: number; propertyId?: string };
type Field = {
  key: string;
  label: string;
  value: string | null;
  input?: 'text' | 'number' | 'price' | 'date' | 'owner' | 'furnishing' | 'basis-area' | 'choice' | 'movein';
  /** Score key of a core field (CR-019 step 3, brief §14.1): it can be marked "Unknown, owner will not say". */
  core?: string;
  options?: readonly string[];
};

const UNKNOWN = 'Unknown, owner will not say';
/** Brief §8.4 value lists (CR-019 step 5, S5-9). */
const BUYER_TYPES = ['End user', 'Investor', 'Tenant (company)', 'Tenant (family)'] as const;
const FINANCING = ['Self funded', 'Bank loan', 'Not sure'] as const;
const MOVE_IN = ['Immediately', 'Within 1 month', '1 to 3 months', '3 to 6 months', 'Later'] as const;
/** Brief §14.2 bands. */
export function bandOf(score: number): { label: string; tone: 'bad' | 'warn' | 'good' } {
  return score >= 8 ? { label: 'Complete', tone: 'good' } : score >= 5 ? { label: 'Getting there', tone: 'warn' } : { label: 'Needs a call', tone: 'bad' };
}

/** Brief §8.3 fields 11 to 15 (nice to have): kept out of Missing now, offered in More details. */
const OPTIONAL: { key: string; label: string; options?: readonly string[] }[] = [
  { key: 'parking', label: 'Parking' },
  { key: 'floor', label: 'Floor' },
  { key: 'totalFloors', label: 'Total floors' },
  { key: 'facing', label: 'Facing', options: ['North', 'East', 'South', 'West', 'North east', 'North west', 'South east', 'South west'] },
  { key: 'buildingAgeYears', label: 'Age of building (years)' },
  { key: 'negotiable', label: 'Negotiable', options: ['Yes', 'No'] },
];
const TABS = ['Details', 'History', 'Matches', 'Source rows', 'Same phone'] as const;
type Tab = (typeof TABS)[number];
const FURNISHING = ['Unfurnished', 'Semi furnished', 'Fully furnished'];

/** Today in IST (YYYY-MM-DD). */
const todayIst = () => new Date(Date.now() + 5.5 * 3_600_000).toISOString().slice(0, 10);

/** Supply core fields (brief §8.3, 1-9; photos come with listing in step 4) and demand fields (§8.4). */
function fieldsOf(kind: 'offer' | 'demand', f: Facts, r: Row | undefined, person: Record<string, unknown> | undefined): Field[] {
  const s = (v: unknown) => (v === null || v === undefined || v === '' || (Array.isArray(v) && v.length === 0) ? null : String(v));
  const price = r ? priceText(r) : null;
  if (kind === 'offer') {
    return [
      { key: 'locality', label: 'Locality', value: s(f['locality']), input: 'text', core: 'locality' },
      { key: 'dealType', label: 'Deal type', value: dealWord(s(f['dealType']), s(f['market'])), core: 'dealType' },
      { key: 'config', label: 'Config', value: r?.config ?? null, input: 'number', core: 'config' },
      { key: 'area', label: 'Area', value: r && (r.areaSqftMin ?? r.areaSqftMax) != null ? areaText(r) : null, input: 'basis-area', core: 'area' },
      { key: 'price', label: f['dealType'] === 'Lease' ? 'Rent per month' : 'Price', value: price, input: 'price', core: 'price' },
      { key: 'ownerBroker', label: 'Owner or broker', value: r && r.advertiserTag !== 'Unknown' ? r.advertiserTag : null, input: 'owner', core: 'ownerBroker' },
      { key: 'contactName', label: 'Contact name', value: s(person?.['name']) ?? (r?.contactMasked ? 'Hidden' : null), input: 'text', core: 'contactName' },
      { key: 'availableFrom', label: 'Available from', value: s(f['possessionDate']) ?? (f['possessionStatus'] === 'Ready' ? 'Ready now' : s(f['possessionStatus'])), input: 'date', core: 'availableFrom' },
      // Furnishing applies to flats, offices and shops, not to land, plots or a JV.
      ...(f['segment'] === 'Land' || f['dealType'] === 'JV' ? [] : [{ key: 'furnishing', label: 'Furnishing', value: s(f['furnishing']), input: 'furnishing' as const, core: 'furnishing' }]),
      ...(f['dealType'] === 'Lease' ? [{ key: 'deposit', label: 'Deposit', value: s(f['depositInr']) ? price && f['depositInr'] ? String(f['depositInr']) : null : null, input: 'price' as const }] : []),
    ];
  }
  return [
    { key: 'segmentDeal', label: 'Segment and deal type', value: [s(f['segment']), s((f['dealTypes'] as string[] | undefined)?.map((d) => dealWord(d, s(f['market']))).join(', '))].filter(Boolean).join(' · ') || null, core: 'segmentDeal' },
    { key: 'localities', label: 'Localities wanted', value: s((f['localities'] as string[] | undefined)?.join(', ')), input: 'text', core: 'localities' },
    { key: 'config', label: 'Config', value: r?.config ?? null, input: 'number', core: 'config' },
    { key: 'budget', label: 'Budget', value: price, input: 'price', core: 'budget' },
    { key: 'area', label: 'Area needed', value: r && (r.areaSqftMin ?? r.areaSqftMax) != null ? areaText(r) : null, input: 'basis-area', core: 'area' },
    { key: 'moveIn', label: 'Move in timing', value: s(f['moveInText']) ?? s(f['moveInBy']), input: 'movein', core: 'moveIn' },
    // CR-019 step 3: brief §8.4 fields 7 and 9
    { key: 'buyerType', label: 'Buyer type', value: s(f['buyerType']), input: 'choice', options: BUYER_TYPES, core: 'buyerType' },
    { key: 'decisionMaker', label: 'Decision maker', value: s(f['decisionMaker']), input: 'text', core: 'decisionMaker' },
    { key: 'financing', label: 'Financing', value: s(f['financing']), input: 'choice', options: FINANCING, core: 'financing' },
    { key: 'contactName', label: 'Name', value: s(person?.['name']) ?? (r?.contactMasked ? 'Hidden' : null), input: 'text', core: 'nameContact' },
  ];
}

/** Brief §15.7: Resale (Sale + Secondary), New project (Sale + Primary), Lease or Rent. Stored values are unchanged. */
function dealWord(deal: string | null, market: string | null): string | null {
  if (!deal) return null;
  if (deal === 'Lease') return 'Lease or Rent';
  if (deal === 'Sale') return market === 'Primary' ? 'New project' : 'Resale';
  return deal;
}

export function RecordView({ code, mode }: { code: string; mode: 'call' | 'open' }) {
  const shell = useShell();
  const router = useRouter();
  const kind: 'offer' | 'demand' = code.startsWith('DEM') ? 'demand' : 'offer';
  const base = kind === 'offer' ? '/v1/offers' : '/v1/demands';
  const facts = useResource<Facts>(`${base}/${encodeURIComponent(code)}`);
  const id = facts.data?.id;
  const inbox = useResource<{ items: Row[] }>(id ? '/v1/inbox' : null, id ? { ids: id, includeNotRelevant: true } : undefined);
  const row = inbox.data?.items[0];
  const person = useResource<Record<string, unknown>>(row?.personId ? `/v1/people/${row.personId}` : null);
  const curve = useResource<{ stage: string; dayCount: number }>(id ? `/v1/life-curves/${kind}/${id}` : null);
  const [tab, setTab] = useState<Tab>('Details');
  // CR-021: Share on Deal Desk (supply records; the service re-checks the role and ownership)
  const [deskOpen, setDeskOpen] = useState(false);
  const onDesk = useResource<{ items: { offerId: string }[] }>(kind === 'offer' && id ? '/v1/deal-desk' : null, id ? { offerIds: id } : undefined);
  const isShared = (onDesk.data?.items.length ?? 0) > 0;
  const canShareDesk = kind === 'offer' && !!id && row?.side === 'Supply' && DEAL_DESK_ROLES.includes(shell.me.role);
  const [outcome, setOutcome] = useState<OutcomeKey | null>(null);
  const [nextDate, setNextDate] = useState(defaultNextCall('no_answer', todayIst()));
  // call note (brief §8.2 block 4): what the user typed, the proposals read from it, the corrected number
  const [noteText, setNoteText] = useState('');
  const [proposals, setProposals] = useState<{ p: NoteProposal; applied: Applied; before: Record<string, string | undefined>; kept: boolean }[]>([]);
  const [noteBusy, setNoteBusy] = useState(false);
  const [correctNumber, setCorrectNumber] = useState('');
  const [moreOpen, setMoreOpen] = useState(false);
  const [edits, setEdits] = useState<Record<string, string>>({});
  const [editing, setEditing] = useState<Set<string>>(new Set());
  const [showKnown, setShowKnown] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!id) return;
    // Access log (PRD §5.6.5): one entry per open; failures never block the screen.
    void call('POST', '/v1/me/record-views', { body: { subjectType: kind, subjectId: id } }).catch(() => undefined);
  }, [id, kind]);

  const fields = useMemo(() => {
    if (!facts.data) return [];
    // A core field marked "Unknown, owner will not say" counts as filled (brief §14.1).
    const marked = new Set((facts.data['unknownFields'] as string[] | undefined) ?? []);
    return fieldsOf(kind, facts.data, row, person.data).map((x) => (x.value === null && x.core && marked.has(x.core) ? { ...x, value: UNKNOWN } : x));
  }, [facts.data, kind, row, person.data]);
  if (facts.error !== undefined) return <p className="small" role="alert">{describeError(facts.error)}</p>;
  if (!facts.data) return <p className="small muted">Loading…</p>;
  const f = facts.data;
  const missing = fields.filter((x) => x.value === null && x.input);
  const known = fields.filter((x) => x.value !== null);
  const saved = typeof f['completeness'] === 'number' ? f['completeness'] : null;
  // T37: the bar moves as soon as a core field is typed, before Save
  const score = saved === null ? null : liveScore(saved, missing, edits);
  const band = score === null ? null : bandOf(score);

  /** Marks a core field "Unknown, owner will not say" (it then counts in the score; brief §14.1). */
  async function markUnknown(core: string) {
    const marks = [...new Set([...(((f['unknownFields'] as string[] | undefined) ?? [])), core])];
    try {
      await call('PATCH', `${base}/${f.id}`, { body: { unknownFields: marks }, ifMatch: f.version, contentType: 'application/merge-patch+json' });
      facts.reload();
      notifyDataChanged();
    } catch (e) {
      setError(describeError(e));
    }
  }

  const phone = row?.contact?.phones[0] ?? null;
  const wa = row?.contact?.whatsappPhone ?? phone;
  const listed = row?.state === 'Listed anonymous' || row?.state === 'Listed with details';
  const set = (k: string, v: string) => setEdits((e) => ({ ...e, [k]: v }));

  async function saveFields(): Promise<string | null> {
    const offer: Record<string, unknown> = {};
    const property: Record<string, unknown> = {};
    const demand: Record<string, unknown> = {};
    const personPatch: Record<string, unknown> = {};
    for (const [k, raw] of Object.entries(edits)) {
      const v = raw.trim();
      if (!v) continue;
      if (k === 'price' || k === 'budget' || k === 'deposit') {
        const p = parsePrice(v);
        if (!p) return `${k === 'budget' ? 'Budget' : k === 'deposit' ? 'Deposit' : 'Price'}: write it like 4.65 cr, 85 L or 95K`;
        if (kind === 'offer' && k === 'deposit') offer['depositInr'] = p.inr;
        else if (kind === 'offer') offer[f['dealType'] === 'Lease' ? 'rentMonthlyInrMin' : 'salePriceInrMin'] = p.inr;
        else demand[p.monthly ? 'rentMonthlyInrMax' : 'budgetInrMax'] = p.inr;
      } else if (k === 'locality') property['locality'] = v;
      else if (k === 'localities') demand['localities'] = v.split(',').map((x) => x.trim()).filter(Boolean).slice(0, 5);
      else if (k === 'config') (kind === 'offer' ? property : demand)['bhkMin'] = Number(v);
      else if (k === 'area') (kind === 'offer' ? property : demand)['areaSqftMin'] = areaToSqft(Number(v), edits['areaUnit']);
      else if (k === 'areaBasis') (kind === 'offer' ? property : demand)['areaBasis'] = v;
      else if (k === 'availableFrom') {
        if (v === 'ready') offer['possessionStatus'] = 'Ready';
        else offer['possessionDate'] = v;
      } else if (k === 'moveIn') {
        if (v === 'ready') demand['moveInText'] = 'Immediately';
        else if (/^\d{4}-\d{2}-\d{2}$/.test(v)) demand['moveInBy'] = v;
        else demand['moveInText'] = v;
      } else if (k === 'budgetMin' && kind === 'demand') {
        const p = parsePrice(v);
        if (p) demand['budgetInrMin'] = p.inr;
      } else if (k === 'parking') property['parking'] = Number(v);
      else if (k === 'floor') property['floorNo'] = Number(v);
      else if (k === 'totalFloors') property['totalFloors'] = Number(v);
      else if (k === 'facing') property['facing'] = v;
      else if (k === 'buildingAgeYears') property['buildingAgeYears'] = Number(v);
      else if (k === 'negotiable') offer['priceNegotiable'] = v === 'Yes';
      else if (k === 'furnishing') offer['furnishing'] = v;
      else if (k === 'decisionMaker') demand['decisionMaker'] = v;
      else if (k === 'buyerType') demand['buyerType'] = v;
      else if (k === 'financing') demand['financing'] = v;
      else if (k === 'contactName') personPatch['name'] = v;
      else if (k === 'ownerBroker') personPatch['partyType'] = v;
    }
    if (Object.keys(offer).length) await call('PATCH', `/v1/offers/${f.id}`, { body: offer, ifMatch: f.version });
    if (Object.keys(demand).length) await call('PATCH', `/v1/demands/${f.id}`, { body: demand, ifMatch: f.version });
    if (Object.keys(property).length && f.propertyId) {
      const p = (await call<{ version: number }>('GET', `/v1/properties/${f.propertyId}`)).data;
      await call('PATCH', `/v1/properties/${f.propertyId}`, { body: property, ifMatch: p.version });
    }
    if (Object.keys(personPatch).length && row?.personId) {
      const p = (await call<{ version: number }>('GET', `/v1/people/${row.personId}`)).data;
      await call('PATCH', `/v1/people/${row.personId}`, { body: personPatch, ifMatch: p.version });
    }
    return null;
  }

  async function saveAndNext() {
    if (!outcome) {
      setError('Choose an outcome first.');
      return;
    }
    if (outcome === 'price' && !edits['price'] && !edits['budget']) {
      setError('Type the new price, then Save and next.');
      setTab('Details');
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const before = saved;
      const problem = await saveFields();
      if (problem) {
        setError(problem);
        return;
      }
      // Brief §14.5: a save that raises the score by 3 or more says so.
      if (before !== null && Object.keys(edits).length) {
        const now = (await call<{ completeness?: number }>('GET', `${base}/${f.id}`).catch(() => null))?.data.completeness;
        if (typeof now === 'number' && now - before >= 3) shell.toast(`Record improved: ${before} to ${now}`);
      }
      const o = OUTCOMES.find((x) => x.key === outcome)!;
      // Wrong number: the correct number, when the user has it, replaces the list (records flags the old one invalid)
      if (outcome === 'wrong' && row?.personId && correctNumber.trim()) {
        const p = (await call<{ version: number }>('GET', `/v1/people/${row.personId}`)).data;
        await call('PATCH', `/v1/people/${row.personId}`, { body: { phones: [correctNumber.trim()] }, ifMatch: p.version });
      }
      const text = noteText.trim();
      await call('POST', '/v1/calls', {
        body: {
          subjectType: kind,
          subjectId: f.id,
          outcome: o.api,
          ...(row?.personId ? { personId: row.personId } : {}),
          ...(NO_NEXT_DATE.has(outcome) ? {} : { nextCallDate: nextDate }),
          notes: text ? `${o.label}: ${text.slice(0, 480)}` : o.label,
        },
        idempotencyKey: newIdempotencyKey(),
      });
      // S5-2: what they told you is kept as a note on the record (24 h edit window, CR-020)
      if (text) await call('POST', '/v1/notes', { body: { subjectType: kind, subjectId: f.id, text }, idempotencyKey: newIdempotencyKey() }).catch(() => undefined);
      shell.toast(`${o.label} saved for ${code}`);
      notifyDataChanged();
      router.push(await nextCallPath(code));
    } catch (e) {
      setError(describeError(e));
    } finally {
      setBusy(false);
    }
  }

  /** The first row of a fresh Calls list (Queue of as chosen there), skipping the record just saved (T39). */
  async function nextCallPath(current: string): Promise<string> {
    let queueOf = 'everyone';
    try {
      queueOf = sessionStorage.getItem(CALLS_QUEUE_KEY) ?? 'everyone';
    } catch {
      /* storage unavailable: everyone */
    }
    try {
      const page = (await call<{ items: { subjectCode: string }[] }>('GET', '/v1/calls-list', { query: { limit: 5, queueOf } })).data;
      const next = page.items.find((i) => i.subjectCode !== current);
      return next ? `/r/${next.subjectCode}?mode=call` : '/calls';
    } catch {
      return '/calls';
    }
  }

  /** Brief §8.2 block 4: read the sentence, fill what is recognised, show each filled field with Keep or Undo. */
  async function readNote() {
    const text = noteText.trim();
    if (!text) return;
    setNoteBusy(true);
    setError(null);
    try {
      const r = (await call<{ fields: NoteProposal[] }>('POST', '/v1/notes/parse', { body: { text, subjectType: kind, dealType: typeof f['dealType'] === 'string' ? f['dealType'] : null } })).data;
      const dealType = typeof f['dealType'] === 'string' ? f['dealType'] : null;
      const next: typeof proposals = [];
      const patch: Record<string, string> = {};
      for (const p of r.fields) {
        const applied = applyProposal(p, { kind, dealType });
        if (!applied) continue;
        const before: Record<string, string | undefined> = {};
        for (const k of Object.keys(applied.set)) before[k] = edits[k];
        Object.assign(patch, applied.set);
        next.push({ p, applied, before, kept: false });
      }
      setEdits((e) => ({ ...e, ...patch }));
      setProposals(next);
      if (!next.length) setError('Nothing to fill from that note. It is still saved with the call.');
    } catch (e) {
      setError(describeError(e));
    } finally {
      setNoteBusy(false);
    }
  }
  function undoProposal(i: number) {
    const x = proposals[i];
    if (!x) return;
    setEdits((e) => {
      const n = { ...e };
      for (const [k, v] of Object.entries(x.before)) {
        if (v === undefined) delete n[k];
        else n[k] = v;
      }
      return n;
    });
    setProposals((ps) => ps.filter((_, j) => j !== i));
  }

  function addAnother() {
    try {
      sessionStorage.setItem('11e.quickadd.prefill', JSON.stringify({ text: phone ?? '', at: Date.now() }));
    } catch {
      /* the user types the phone again */
    }
    router.push(`/quick-add?side=${kind === 'offer' ? 'Supply' : 'Demand'}&from=record`);
  }

  const input = (x: Field) => {
    const v = edits[x.key] ?? '';
    switch (x.input) {
      case 'owner':
        return (
          <span className="row">
            {['Owner', 'Broker'].map((o) => (
              <button key={o} type="button" className={`chipbtn ${v === o ? 'on' : ''}`} aria-pressed={v === o} onClick={() => set(x.key, o)}>
                {o}
              </button>
            ))}
          </span>
        );
      case 'furnishing':
        return (
          <span className="row">
            {FURNISHING.map((o) => (
              <button key={o} type="button" className={`chipbtn ${v === o ? 'on' : ''}`} aria-pressed={v === o} onClick={() => set(x.key, o)}>
                {o}
              </button>
            ))}
          </span>
        );
      case 'basis-area':
        return (
          <span className="row">
            <input aria-label={x.label} inputMode="decimal" value={v} onChange={(e) => set(x.key, e.target.value)} placeholder="area" style={{ width: 110 }} />
            <select aria-label="Area unit" value={edits['areaUnit'] ?? 'sqft'} onChange={(e) => set('areaUnit', e.target.value)}>
              {AREA_UNITS.map((u) => (
                <option key={u.key} value={u.key}>
                  {u.label}
                </option>
              ))}
            </select>
            <select aria-label="Area type" value={edits['areaBasis'] ?? 'Carpet'} onChange={(e) => set('areaBasis', e.target.value)}>
              <option value="Carpet">Carpet</option>
              <option value="Builtup">Built up</option>
              <option value="Saleable">Saleable</option>
            </select>
          </span>
        );
      case 'choice':
        return (
          <span className="row">
            {(x.options ?? []).map((o) => (
              <button key={o} type="button" className={`chipbtn ${v === o ? 'on' : ''}`} aria-pressed={v === o} onClick={() => set(x.key, o)}>
                {o}
              </button>
            ))}
          </span>
        );
      case 'date':
        return (
          <span className="row">
            <input type="date" aria-label={x.label} value={v === 'ready' ? '' : v} onChange={(e) => set(x.key, e.target.value)} />
            <button type="button" className={`chipbtn ${v === 'ready' ? 'on' : ''}`} aria-pressed={v === 'ready'} onClick={() => set(x.key, v === 'ready' ? '' : 'ready')}>
              Ready now
            </button>
          </span>
        );
      case 'movein':
        return (
          <span className="row">
            {MOVE_IN.map((o) => (
              <button key={o} type="button" className={`chipbtn ${v === o ? 'on' : ''}`} aria-pressed={v === o} onClick={() => set(x.key, v === o ? '' : o)}>
                {o}
              </button>
            ))}
            <input type="date" aria-label={`${x.label} (date)`} value={/^\d{4}-/.test(v) ? v : ''} onChange={(e) => set(x.key, e.target.value)} />
          </span>
        );
      case 'price':
        return (
          <span className="row">
            <input aria-label={x.label} value={v} onChange={(e) => set(x.key, e.target.value)} placeholder="e.g. 4.65 cr, 85 L, 95K" />
            {v && <span className="small muted">{parsePrice(v) ? formatInrShort(parsePrice(v)!.inr) : 'Not readable'}</span>}
          </span>
        );
      case 'number':
        return <input aria-label={`${x.label} (BHK)`} inputMode="decimal" value={v} onChange={(e) => set(x.key, e.target.value)} placeholder="BHK" style={{ width: 80 }} />;
      default:
        return <input aria-label={x.label} value={v} onChange={(e) => set(x.key, e.target.value)} />;
    }
  };

  return (
    <div className="screen record">
      <header className="rec-h">
        <div className="rec-line">
          {row && <span className={`sbadge ${row.side.toLowerCase()}`}>{row.side === 'NotRelevant' ? 'Not relevant' : row.side}</span>}
          <b>{[row?.typeLabel, row?.locality, row?.config, row ? areaText(row) : null, row ? priceText(row) : null].filter(Boolean).join(' · ')}</b>
          {curve.data && <LifeStage stage={curve.data.stage} day={curve.data.dayCount} />}
          <span className="rec-code">{code}</span>
        </div>
        <div className="rec-line">
          <span>{row?.advertiserName ?? row?.companyName ?? (kind === 'demand' ? 'Name not known' : 'Advertiser not known')}</span>
          {row && kind === 'offer' && <span className={`tag ${row.advertiserTag === 'Unknown' ? 'grey' : ''}`}>{row.advertiserTag}</span>}
          {row && row.adsFromSamePhone > 0 && (
            <button type="button" className="linkbtn small" onClick={() => setTab('Same phone')}>
              Also {row.adsFromSamePhone} other ad{row.adsFromSamePhone === 1 ? '' : 's'} from this number
            </button>
          )}
          {row && row.seenIn.date && <span className="small muted">Seen in {seenText(row)}</span>}
          {isShared && <span className="chip good" title="Brokers can see the masked card">On Deal Desk</span>}
          {canShareDesk && (
            <button type="button" className="btn sm" style={{ marginLeft: 'auto' }} onClick={() => setDeskOpen(true)}>
              {isShared ? 'Manage on Deal Desk' : 'Share on Deal Desk'}
            </button>
          )}
          <button type="button" className="btn sm" style={canShareDesk ? undefined : { marginLeft: 'auto' }} onClick={addAnother}>
            Add another
          </button>
        </div>
        {deskOpen && id && (
          <DealDeskShare
            offers={[{ id, code }]}
            onClose={() => setDeskOpen(false)}
            onDone={() => onDesk.reload()}
          />
        )}
        <div className="rec-phone">
          {row?.contactMasked ? (
            <span className="muted">Phone hidden (Pilot mode)</span>
          ) : phone ? (
            <>
              <span className="mono big">{displayPhone(phone)}</span>
              <a className="btn primary sm" href={`tel:${phone}`}>
                Dial
              </a>
              {wa && (
                <a className="btn sm" href={waLink(wa)} target="_blank" rel="noreferrer">
                  WhatsApp
                </a>
              )}
            </>
          ) : row ? (
            <span className="chip bad">No contact</span>
          ) : (
            <span className="small muted">Loading…</span>
          )}
          <span className="small muted" style={{ marginLeft: 'auto' }}>
            {band && score !== null ? (
              <span className={`chip ${band.tone}`} title={band.label}>
                Complete {score} of 10 · {band.label}
              </span>
            ) : null}
          </span>
        </div>
        <p className="small muted" style={{ margin: 0 }}>
          State: {row?.state ?? '—'}. Listed: {listed ? 'Yes' : 'No'}.{row?.flag ? ` ⚑ ${row.flag}` : ''}
        </p>
      </header>

      <OriginalAd kind={kind} code={code} sourceAdId={typeof f['sourceAdId'] === 'string' ? f['sourceAdId'] : null} />

      <Tabs tabs={TABS} value={tab} onChange={setTab} label="Record sections" />

      {tab === 'Details' && (
        <div className="rec-body">
          <section aria-label="Missing now">
            <h3 className="slabel">Missing now</h3>
            {missing.length === 0 ? (
              <p className="small">✓ Nothing missing</p>
            ) : (
              <dl className="kv">
                {missing.map((x) => (
                  <div key={x.key} style={{ display: 'contents' }}>
                    <dt>{x.label}</dt>
                    <dd>
                      {input(x)}
                      {x.core && (
                        <button type="button" className="linkbtn small" onClick={() => void markUnknown(x.core!)} title={UNKNOWN}>
                          Unknown
                        </button>
                      )}
                    </dd>
                  </div>
                ))}
              </dl>
            )}
          </section>
          <section aria-label="Known details">
            <button type="button" className="linkbtn" aria-expanded={showKnown} onClick={() => setShowKnown(!showKnown)}>
              Known details ({known.length}) {showKnown ? '▲' : '▼'}
            </button>
            {showKnown && (
              <dl className="kv">
                {known.map((x) => (
                  <div key={x.key} style={{ display: 'contents' }}>
                    <dt>{x.label}</dt>
                    <dd>
                      {editing.has(x.key) && x.input ? (
                        input(x)
                      ) : (
                        <>
                          {x.value}{' '}
                          {x.input && (
                            <button type="button" className="ibtn sm" aria-label={`Correct ${x.label}`} onClick={() => setEditing(new Set([...editing, x.key]))}>
                              ✎
                            </button>
                          )}
                        </>
                      )}
                    </dd>
                  </div>
                ))}
              </dl>
            )}
          </section>
          {kind === 'offer' && typeof f['propertyId'] === 'string' && <PhotoManager propertyId={f['propertyId']} />}
          {kind === 'offer' && (
            <section aria-label="More details">
              <button type="button" className="linkbtn" aria-expanded={moreOpen} onClick={() => setMoreOpen(!moreOpen)}>
                More details (optional) {moreOpen ? '▲' : '▼'}
              </button>
              {moreOpen && (
                <dl className="kv">
                  {OPTIONAL.map((o) => (
                    <div key={o.key} style={{ display: 'contents' }}>
                      <dt>{o.label}</dt>
                      <dd>
                        {o.options ? (
                          <span className="row">
                            {o.options.map((x) => (
                              <button key={x} type="button" className={`chipbtn ${edits[o.key] === x ? 'on' : ''}`} aria-pressed={edits[o.key] === x} onClick={() => set(o.key, edits[o.key] === x ? '' : x)}>
                                {x}
                              </button>
                            ))}
                          </span>
                        ) : (
                          <input aria-label={o.label} inputMode="numeric" value={edits[o.key] ?? ''} onChange={(e) => set(o.key, e.target.value)} style={{ width: 110 }} />
                        )}
                      </dd>
                    </div>
                  ))}
                </dl>
              )}
            </section>
          )}
          {mode === 'call' ? (
            <section aria-label="Type what they told you">
              <label className="slabel" htmlFor="call-note">
                Type what they told you
              </label>
              <textarea id="call-note" rows={3} value={noteText} onChange={(e) => setNoteText(e.target.value)} onBlur={() => void readNote()} placeholder="e.g. owner wants 3.2 cr, vacant, available from Jan, one parking" style={{ width: '100%' }} />
              {noteBusy && <p className="small muted">Reading…</p>}
              {proposals.length > 0 && (
                <ul className="small" aria-label="Filled from your note" style={{ listStyle: 'none', padding: 0 }}>
                  {proposals.map((x, i) => (
                    <li key={`${x.p.key}-${i}`} className={x.kept ? '' : 'filled'} style={{ background: x.kept ? undefined : 'var(--hl, #fff6d6)', padding: '2px 6px', margin: '2px 0' }}>
                      <b>{x.applied.label}:</b> {x.p.display}{' '}
                      <span className="muted">“{x.p.matched}”</span>{' '}
                      {x.kept ? (
                        <span className="muted">kept</span>
                      ) : (
                        <>
                          <button type="button" className="linkbtn small" onClick={() => setProposals((ps) => ps.map((y, j) => (j === i ? { ...y, kept: true } : y)))}>
                            Keep
                          </button>{' '}
                          <button type="button" className="linkbtn small" onClick={() => undoProposal(i)}>
                            Undo
                          </button>
                        </>
                      )}
                    </li>
                  ))}
                </ul>
              )}
              <p className="small muted" style={{ margin: 0 }}>Nothing is saved until you press Save and next.</p>
            </section>
          ) : (
            <NotesBox kind={kind} id={f.id} />
          )}
        </div>
      )}
      {tab === 'History' && <HistoryTab kind={kind} id={f.id} facts={f} />}
      {tab === 'Matches' && <MatchesView {...(kind === 'offer' ? { offerId: f.id } : { demandId: f.id })} top={5} />}
      {tab === 'Source rows' && <SourceRows facts={f} />}
      {tab === 'Same phone' && (person.data?.['code'] ? <EmbeddedPanel kind="person" props={{ code: person.data['code'] }} /> : <p className="small muted">No person linked.</p>)}

      <footer className="rec-foot" aria-label="Outcome">
        <div className="row" role="group" aria-label="Outcome">
          {OUTCOMES.filter((o) => kind === 'offer' || DEMAND_OUTCOMES.has(o.key)).map((o) => {
            return (
              <button
                key={o.key}
                type="button"
                className={`chipbtn ${outcome === o.key ? 'on' : ''}`}
                aria-pressed={outcome === o.key}
                onClick={() => {
                  setOutcome(o.key);
                  setNextDate(defaultNextCall(o.key, todayIst()));
                }}
              >
                {o.label}
              </button>
            );
          })}
        </div>
        <div className="row">
          {outcome === 'wrong' && row?.personId && (
            <label className="small">
              Correct number{' '}
              <input inputMode="tel" value={correctNumber} onChange={(e) => setCorrectNumber(e.target.value)} placeholder="if you have it" style={{ width: 150 }} />
            </label>
          )}
          {outcome && !NO_NEXT_DATE.has(outcome) && (
            <label className="small">
              Next call{' '}
              <input type="date" value={nextDate} onChange={(e) => setNextDate(e.target.value)} />
            </label>
          )}
          {error && (
            <span className="small" role="alert">
              {error}
            </span>
          )}
          <button type="button" className="btn primary" style={{ marginLeft: 'auto' }} disabled={busy} onClick={() => void saveAndNext()}>
            {mode === 'call' ? 'Save and next' : 'Save'}
          </button>
        </div>
      </footer>
    </div>
  );
}

function EmbeddedPanel({ kind, props }: { kind: string; props: Record<string, unknown> }) {
  const shell = useShell();
  const P = panelFor(kind);
  return <P props={props} shell={shell} />;
}

interface CallEntry {
  id: string;
  outcome: string;
  loggedAt: string;
  notes?: string | null;
  nextCallDate?: string | null;
}

function HistoryTab({ kind, id, facts }: { kind: string; id: string; facts: Facts }) {
  const calls = useResource<{ items: CallEntry[] }>('/v1/calls', { subjectId: id, limit: 50 });
  return (
    <div className="rec-body">
      <p className="small muted">
        Record: {String(facts['recordStage'] ?? '—')} · Publication: {String(facts['publicationLevel'] ?? 'Private')} · Created{' '}
        {date(String(facts['createdAt'] ?? ''))} · {kind}
      </p>
      {(calls.data?.items ?? []).length === 0 ? (
        <p className="small muted">No calls yet.</p>
      ) : (
        <ul className="small">
          {calls.data!.items.map((c) => (
            <li key={c.id}>
              {date(c.loggedAt, true)}: {c.notes ?? c.outcome}
              {c.nextCallDate ? ` · next call ${date(c.nextCallDate)}` : ''}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function SourceRows({ facts }: { facts: Facts }) {
  const path = facts.propertyId ? `/v1/properties/${facts.propertyId}/sightings` : null;
  const s = useResource<{ items: { id: string; seenOn: string; sourceName?: string | null; sourceType?: string | null; rawText?: string | null }[] }>(path, { limit: 50 });
  if (!path) return <p className="small muted">A demand's original ad or message is shown above, under the header.</p>;
  const items = s.data?.items ?? [];
  return (
    <div className="rec-body">
      {items.length === 0 ? (
        <p className="small muted">No source rows.</p>
      ) : (
        <ul className="small">
          {items.map((x) => (
            <li key={x.id}>
              {date(x.seenOn)} · {x.sourceName ?? x.sourceType ?? 'Source'}
              {x.rawText && <blockquote className="ad-text">{x.rawText}</blockquote>}
            </li>
          ))}
        </ul>
      )}
      <Link className="small" href={`/r/${String(facts['propertyCode'] ?? '')}`}>
        Property details
      </Link>
    </div>
  );
}
