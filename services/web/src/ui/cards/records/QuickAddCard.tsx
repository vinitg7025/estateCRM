'use client';
// C-06 Quick add, one page (CR-014 step 3, brief §9): phone (looked up at 10 digits), side and classification, locality,
// size, price; "Type what they told you" fills fields through intake POST /v1/parse with Undo per field; More details
// folded. Save, Save and add another (same person), Save and open record. A close match offers Merge (open the existing
// record, create nothing) or Create anyway; a phone alone never blocks a save. Nothing is created before a Save.
import { useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import type { components as R, operations as Records } from '@11e/contracts/records';
import type { operations as Intake } from '@11e/contracts/intake';
import { ApiError, call, notifyDataChanged } from '../../lib/api';
import type { Body, Ok } from '../../lib/contract';
import { useVocabulary } from '../../lib/vocabulary';
import type { CardProps } from '../../shell/types';
import { ActionButton, Card, Chip, Done, ErrorNote, Loading, useAction } from '../Card';
import { Checkbox, Input } from '../common';
import { RecordFields } from './RecordFields';
import {
  applyParse,
  buildQuickAddRequest,
  candidatesOf,
  codesFromQuickAdd,
  emptyForm,
  FLAG_LABELS,
  missingRequired,
  quickAddOutcomeText,
  roleAllows,
  ROLES,
} from './logic';
import type { QuickAddChoice, RecordForm, SideValue } from './logic';

export interface QuickAddProps {
  side?: SideValue;
  text?: string;
  /** Add another (record screen): the caller's number, prefilled as is. */
  phone?: string;
  done?: boolean;
  outcome?: string;
  message?: string;
  demandCode?: string | null;
  offerCodes?: string[];
}

type Lookup = Ok<Records['quickAddLookup']>;
type QuickAddResult = Ok<Records['quickAdd']>;
type ParseResult = Ok<Intake['parseFreeText']>;
type Candidate = R['schemas']['PropertyCandidate'];

export function QuickAddCard({ spec, shell, patch }: CardProps<QuickAddProps>) {
  const p = spec.props;
  const router = useRouter();
  const { vocab } = useVocabulary();
  // Contact fields live only in this component's memory; never patched into the conversation.
  const [phone, setPhone] = useState<string>(p.phone ?? '');
  const [name, setName] = useState('');
  const [company, setCompany] = useState('');
  const [sourceDetail, setSourceDetail] = useState('');
  const [duringCall, setDuringCall] = useState(false);
  const [form, setForm] = useState<RecordForm>(() => emptyForm(p.side ?? null));
  const [lookup, setLookup] = useState<Lookup | null>(null);
  const [lookedUp, setLookedUp] = useState('');
  const [choice, setChoice] = useState<QuickAddChoice>({});
  const [candidates, setCandidates] = useState<Candidate[]>([]);
  const [more, setMore] = useState(false);
  const [notes, setNotes] = useState(p.text ?? '');
  const [filled, setFilled] = useState<{ before: RecordForm; keys: (keyof RecordForm)[] } | null>(null);
  const [parseState, setParseState] = useState<'idle' | 'loading' | 'failed'>('idle');
  const [saved, setSaved] = useState<string[]>([]);
  const after = useRef<'done' | 'another' | 'open'>('done');

  // Rule 9.2 field 1: after 10 digits the CRM shows at once what it holds for the number.
  const digits = phone.replace(/\D/g, '');
  useEffect(() => {
    if (digits.length < 10 || digits === lookedUp) return;
    let live = true;
    const t = setTimeout(() => {
      call<Lookup>('POST', '/v1/quick-add/lookup', { body: { phone: phone.trim() } satisfies Body<Records['quickAddLookup']> })
        .then((r) => {
          if (!live) return;
          setLookup(r.data);
          setLookedUp(digits);
          setChoice(r.data.people?.[0] ? { existingPersonId: r.data.people[0].person.id } : {});
        })
        .catch(() => live && setLookup(null));
    }, 300);
    return () => {
      live = false;
      clearTimeout(t);
    };
  }, [digits, lookedUp, phone]);

  // Rule 9.5: "Type what they told you" fills the fields it understands; each filled field can be undone.
  async function fillFromNotes() {
    if (!notes.trim()) return;
    setParseState('loading');
    try {
      const body: Body<Intake['parseFreeText']> = { text: notes, sourceType: 'Direct', ...(form.side ? { sideHint: form.side } : {}) };
      const r = (await call<ParseResult>('POST', '/v1/parse', { body })).data;
      const before = form;
      const next = applyParse(form, r, vocab);
      const keys = (Object.keys(next) as (keyof RecordForm)[]).filter((k) => JSON.stringify(next[k]) !== JSON.stringify(before[k]));
      setForm(next);
      setFilled(keys.length ? { before, keys } : null);
      const ph = r.contacts?.phones?.[0];
      if (ph && !phone.trim()) setPhone(ph);
      if (r.contacts?.nameCandidate && !name) setName(r.contacts.nameCandidate);
      setParseState('idle');
    } catch {
      setParseState('failed');
    }
  }
  const undoField = (k: keyof RecordForm) => {
    if (!filled) return;
    setForm((f) => ({ ...f, [k]: filled.before[k] }));
    setFilled({ ...filled, keys: filled.keys.filter((x) => x !== k) });
  };

  const onCreateError = (e: unknown) => {
    if (e instanceof ApiError && e.code === 'duplicate-property-suspected') setCandidates(candidatesOf(e.problem));
  };
  const makeCreate = (confirmNew: boolean) => async (key: string) => {
    const body = buildQuickAddRequest(phone, form, choice, { name, companyName: company, sourceDetail, duringCall, confirmNewDespiteCandidates: confirmNew });
    try {
      const r = await call<QuickAddResult>('POST', '/v1/quick-add', { body, idempotencyKey: key });
      notifyDataChanged();
      return r.data;
    } catch (e) {
      onCreateError(e);
      throw e;
    }
  };
  const finish = (r: QuickAddResult) => {
    const c = codesFromQuickAdd(r);
    const primary = c.demandCode ?? c.offerCodes[0] ?? null;
    if (after.current === 'open' && primary) {
      router.push(`/r/${primary}`);
      return;
    }
    if (after.current === 'another') {
      // Rule 9.3: the same person stays; the record fields start again.
      setSaved((s) => [...s, primary ?? 'saved']);
      setForm(emptyForm(form.side));
      setFilled(null);
      setNotes('');
      setCandidates([]);
      setChoice(lookup?.people?.[0] ? { existingPersonId: lookup.people[0].person.id } : {});
      setLookedUp('');
      return;
    }
    patch({ done: true, outcome: c.outcome, message: quickAddOutcomeText(c), demandCode: c.demandCode, offerCodes: c.offerCodes });
  };
  const create = useAction(makeCreate(false), finish);
  const createAnyway = useAction(makeCreate(true), finish);
  const save = (mode: 'done' | 'another' | 'open') => {
    after.current = mode;
    void create.run();
  };

  const canAct = roleAllows(shell.me.role, ROLES.quickAdd);
  if (p.done) {
    const primary = p.demandCode ?? p.offerCodes?.[0] ?? null;
    return (
      <Card kicker="Quick add" title={p.outcome === 'touch_added' ? 'Touch added' : 'Created'}>
        <Done>{p.message ?? 'Saved'}</Done>
        <div className="row">
          {primary && (
            <button type="button" className="btn sm" onClick={() => router.push(`/r/${primary}`)}>
              Open {primary}
            </button>
          )}
          <button type="button" className="btn sm" onClick={() => patch({ done: false })}>
            Add another
          </button>
        </div>
      </Card>
    );
  }

  const touchOnly = Boolean(choice.existingDemandId);
  const missing = [
    ...missingRequired(form),
    ...(digits.length < 10 ? ['phone'] : []),
    ...(form.side === 'Supply' && !form.locality.trim() ? ['locality'] : []),
  ];
  const person = lookup?.people?.[0];
  const records = person ? (person.openDemands?.length ?? 0) + (person.offers?.length ?? 0) : 0;
  const blocked = !canAct || (!touchOnly && missing.length > 0) || candidates.length > 0;

  return (
    <Card
      kicker="Quick add"
      title={touchOnly ? 'Add a touch to the existing demand' : person ? `New record for ${person.person.displayName}` : 'New record'}
      footer={
        <>
          {candidates.length > 0 && (
            <ActionButton onClick={createAnyway.run} pending={createAnyway.pending} disabled={!canAct}>
              Create anyway
            </ActionButton>
          )}
          <span className="grow" />
          {!touchOnly && (
            <>
              <ActionButton onClick={() => save('another')} pending={create.pending && after.current === 'another'} disabled={blocked}>
                Save and add another
              </ActionButton>
              <ActionButton onClick={() => save('open')} pending={create.pending && after.current === 'open'} disabled={blocked}>
                Save and open record
              </ActionButton>
            </>
          )}
          <ActionButton primary onClick={() => save('done')} pending={create.pending && after.current === 'done'} disabled={blocked}>
            {touchOnly ? 'Add touch' : 'Save'}
          </ActionButton>
        </>
      }
    >
      {saved.length > 0 && <Done>Saved {saved.join(', ')}. Same person, next record.</Done>}
      <div className="form-grid">
        <Input label="Phone" type="tel" inputMode="tel" value={phone} onChange={setPhone} required placeholder="98200 12345" />
      </div>
      {person && (
        <div className="box">
          <div className="row">
            <b>{person.person.displayName}</b>
            {person.person.companyName && <span className="small muted">{person.person.companyName}</span>}
            <span className="small muted">
              {records} record{records === 1 ? '' : 's'} linked
            </span>
            {(person.person.flags ?? []).map((f) => (
              <Chip key={f} tone="bad">
                {FLAG_LABELS[f] ?? f}
              </Chip>
            ))}
          </div>
          {records > 0 && <p className="small">This person already has a record.</p>}
          <div className="row">
            {(person.openDemands ?? []).slice(0, 5).map((d) => (
              <span key={d.id} className="row">
                <button type="button" className="btn ghost sm mono" onClick={() => router.push(`/r/${d.code}`)}>
                  Open {d.code}
                </button>
                <button type="button" className="btn sm" onClick={() => setChoice({ existingPersonId: person.person.id, existingDemandId: d.id })}>
                  Add a touch instead
                </button>
              </span>
            ))}
            {(person.offers ?? []).slice(0, 5).map((o) => (
              <button key={o.id} type="button" className="btn ghost sm mono" onClick={() => router.push(`/r/${o.code}`)}>
                Open {o.code}
              </button>
            ))}
          </div>
          {touchOnly && (
            <button type="button" className="linkbtn small" onClick={() => setChoice({ existingPersonId: person.person.id })}>
              No, create a new record for this person
            </button>
          )}
        </div>
      )}
      {lookup && !lookup.normalised && <p className="small muted">That number did not read as an Indian number; check it.</p>}
      {!canAct && <p className="small muted">Your role cannot quick add.</p>}

      {!touchOnly && (
        <>
          {!vocab && <Loading label="Loading the controlled lists" />}
          <RecordFields form={form} onChange={setForm} vocab={vocab} />
          <section aria-label="Type what they told you">
            <label className="small" htmlFor="qa-notes">
              Type what they told you
            </label>
            <textarea
              id="qa-notes"
              rows={2}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="e.g. owner wants 3.2 cr, 2bhk Khar West, 850 carpet"
              style={{ width: '100%' }}
            />
            <div className="row">
              <button type="button" className="btn sm" disabled={!notes.trim() || parseState === 'loading'} onClick={() => void fillFromNotes()}>
                {parseState === 'loading' ? 'Reading…' : 'Fill the fields'}
              </button>
              {parseState === 'failed' && <span className="small">Could not read it; fill the fields by hand.</span>}
              {filled?.keys.map((k) => (
                <span key={String(k)} className="chip">
                  {FIELD_NAMES[String(k)] ?? String(k)} filled{' '}
                  <button type="button" className="linkbtn small" onClick={() => undoField(k)}>
                    Undo
                  </button>
                </span>
              ))}
            </div>
          </section>
          <button type="button" className="linkbtn" aria-expanded={more} onClick={() => setMore(!more)}>
            More details {more ? '▲' : '▼'}
          </button>
          {more && (
            <>
              <div className="form-grid">
                {!choice.existingPersonId && <Input label="Name" value={name} onChange={setName} placeholder="optional" />}
                <Input label="Company" value={company} onChange={setCompany} placeholder="optional" />
                <Input label="Source detail" value={sourceDetail} onChange={setSourceDetail} placeholder="e.g. referred by Mr Shah" />
              </div>
              <Checkbox label="Entered during a call (starts at Contacted)" checked={duringCall} onChange={setDuringCall} />
            </>
          )}
          {missing.length > 0 && <p className="small muted">Still needed: {missing.join(', ')}.</p>}
        </>
      )}

      {candidates.length > 0 && (
        <div className="box">
          <div className="qh">This looks like a record you already have</div>
          {candidates.slice(0, 5).map((c) => (
            <div key={c.propertyId} className="qitem2">
              <div className="grow">
                <b>{c.code}</b>
                <div className="small muted">
                  {c.summary ?? ''} {c.reasons?.length ? `· same ${c.reasons.join(', ')}` : ''}
                </div>
              </div>
              <button type="button" className="btn sm primary" onClick={() => router.push(`/r/${c.code}`)}>
                Merge: keep {c.code}
              </button>
            </div>
          ))}
          <p className="small muted">Merge opens the existing record and creates nothing. Create anyway saves a new one.</p>
        </div>
      )}
      {create.error !== undefined && candidates.length === 0 && <ErrorNote error={create.error} />}
      {createAnyway.error !== undefined && <ErrorNote error={createAnyway.error} />}
    </Card>
  );
}

const FIELD_NAMES: Record<string, string> = {
  side: 'Side',
  dealType: 'Deal type',
  market: 'Market',
  segment: 'Segment',
  propertyType: 'Type',
  bhkMin: 'BHK',
  bhkMax: 'BHK',
  areaMin: 'Area',
  areaMax: 'Area',
  areaBasis: 'Area basis',
  priceMin: 'Price',
  priceMax: 'Price',
  locality: 'Locality',
  tags: 'Details',
};
