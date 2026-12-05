// Call screen helpers (CR-014 step 5, brief §8.2 to §8.5). Pure: outcome table, next-call defaults, area units, the
// live Complete score and the mapping of a call-note proposal onto the screen's edit fields.
import { parsePrice } from './parse';

/** Brief §8.5: the six outcome buttons and the call outcome each one logs. */
export const OUTCOMES = [
  { key: 'confirmed', label: 'Confirmed', api: 'confirmed' },
  { key: 'price', label: 'Price changed', api: 'price_changed' },
  { key: 'sold', label: 'Already sold or rented', api: 'already_gone' },
  { key: 'no_answer', label: 'No answer', api: 'no_answer' },
  { key: 'unwilling', label: 'Not interested', api: 'unwilling' },
  { key: 'wrong', label: 'Wrong number', api: 'wrong_number' },
] as const;
export type OutcomeKey = (typeof OUTCOMES)[number]['key'];
/** A demand takes Confirmed, No answer and Wrong number (journeys contract). */
export const DEMAND_OUTCOMES = new Set<OutcomeKey>(['confirmed', 'no_answer', 'wrong']);
/** Already sold and Not interested end the entry: no next call date (brief §8.5). */
export const NO_NEXT_DATE = new Set<OutcomeKey>(['sold', 'unwilling']);

/** IST date `days` from `from` (YYYY-MM-DD). */
export function addDaysTo(from: string, days: number): string {
  const d = new Date(`${from}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}
/** Next working day: tomorrow, skipping Sunday (as journeys does for No answer). */
export function nextWorkingDay(from: string): string {
  const next = addDaysTo(from, 1);
  return new Date(`${next}T00:00:00Z`).getUTCDay() === 0 ? addDaysTo(next, 1) : next;
}
/** Default Next call date (S5-3): Confirmed and Price changed in 14 days; No answer and Wrong number the next working day. */
export function defaultNextCall(outcome: OutcomeKey, today: string): string {
  return outcome === 'confirmed' || outcome === 'price' ? addDaysTo(today, 14) : nextWorkingDay(today);
}

export const AREA_UNITS = [
  { key: 'sqft', label: 'sq ft', factor: 1 },
  { key: 'sqm', label: 'sq m', factor: 10.7639 },
  { key: 'sqyd', label: 'sq yd', factor: 9 },
  { key: 'acre', label: 'acre', factor: 43_560 },
  { key: 'gunta', label: 'gunta', factor: 1_089 },
] as const;
export function areaToSqft(value: number, unit: string | undefined): number {
  const f = AREA_UNITS.find((u) => u.key === unit)?.factor ?? 1;
  return Math.round(value * f);
}

/** 550,000,000 → "55 Cr"; 8,500,000 → "85 L"; smaller amounts in Indian digit grouping. */
export function formatInrShort(n: number): string {
  const trim = (x: number) => String(Number(x.toFixed(2)));
  if (n >= 1e7) return `${trim(n / 1e7)} Cr`;
  if (n >= 1e5) return `${trim(n / 1e5)} L`;
  return `₹${n.toLocaleString('en-IN')}`;
}

/** A typed value that counts as filled for the score (a price must read, a number must be positive). */
function counts(key: string, raw: string | undefined): boolean {
  const v = (raw ?? '').trim();
  if (!v) return false;
  if (key === 'price' || key === 'budget') return parsePrice(v) !== null;
  if (key === 'area' || key === 'config') return Number(v) > 0;
  return true;
}
/** Brief §14 / T37: the Complete score moves as core fields are typed, before saving (never above 10). */
export function liveScore(score: number, missing: readonly { key: string; core?: string }[], edits: Readonly<Record<string, string>>): number {
  return Math.min(10, score + missing.filter((m) => m.core && counts(m.key, edits[m.key])).length);
}

export interface NoteProposal {
  key: string;
  value: string | number | boolean;
  display: string;
  matched: string;
}
export interface Applied {
  /** What the screen shows for this proposal. */
  label: string;
  /** Edit fields it sets (key → value), and the keys to restore on Undo. */
  set: Record<string, string>;
}

const LABELS: Record<string, string> = {
  salePriceInr: 'Price',
  rentMonthlyInr: 'Rent per month',
  depositInr: 'Deposit',
  budgetInrMin: 'Budget (min)',
  budgetInrMax: 'Budget (max)',
  areaSqft: 'Area',
  bhk: 'Config',
  availableFrom: 'Available from',
  readyNow: 'Available from',
  moveInBy: 'Move in',
  parking: 'Parking',
  floor: 'Floor',
  totalFloors: 'Total floors',
  furnishing: 'Furnishing',
  negotiable: 'Negotiable',
  ownerBroker: 'Owner or broker',
};

/** Maps one proposal of POST /v1/notes/parse to the edit fields of the call screen; null when it has no home here. */
export function applyProposal(p: NoteProposal, ctx: { kind: 'offer' | 'demand'; dealType: string | null }): Applied | null {
  const label = LABELS[p.key] ?? p.key;
  const one = (key: string, value: string): Applied => ({ label, set: { [key]: value } });
  switch (p.key) {
    case 'salePriceInr':
      return ctx.kind === 'offer' && ctx.dealType !== 'Lease' ? one('price', String(p.value)) : null;
    case 'rentMonthlyInr':
      return ctx.kind === 'offer' && ctx.dealType === 'Lease' ? one('price', String(p.value)) : null;
    case 'depositInr':
      return ctx.kind === 'offer' ? one('deposit', String(p.value)) : null;
    case 'budgetInrMax':
      return ctx.kind === 'demand' ? one('budget', String(p.value)) : null;
    case 'budgetInrMin':
      return ctx.kind === 'demand' ? one('budgetMin', String(p.value)) : null;
    case 'areaSqft':
      return { label, set: { area: String(p.value), areaUnit: 'sqft' } };
    case 'bhk':
      return one('config', String(p.value));
    case 'availableFrom':
      return ctx.kind === 'offer' ? one('availableFrom', String(p.value)) : null;
    case 'moveInBy':
      return ctx.kind === 'demand' ? one('moveIn', String(p.value)) : null;
    case 'readyNow':
      return ctx.kind === 'offer' ? one('availableFrom', 'ready') : one('moveIn', 'ready');
    case 'parking':
    case 'floor':
    case 'totalFloors':
    case 'furnishing':
    case 'ownerBroker':
      return ctx.kind === 'offer' ? one(p.key, String(p.value)) : null;
    case 'negotiable':
      return ctx.kind === 'offer' ? one('negotiable', p.value === true ? 'Yes' : 'No') : null;
    default:
      return null;
  }
}
