// "Why it fits" (CR-014 step 6, brief 10.3): one plain sentence per match, written from the two records' facts, e.g.
// "Same locality, 3BHK, price 6.85 Cr is within the 7 Cr budget". Pure.
import { configLabel } from './inbox.js';

/** 68,500,000 → "6.85 Cr"; 850,000 → "8.5 L"; smaller amounts in Indian digit grouping. */
export function inrWords(n: number): string {
  const trim = (x: number) => String(Number(x.toFixed(2)));
  if (n >= 1e7) return `${trim(n / 1e7)} Cr`;
  if (n >= 1e5) return `${trim(n / 1e5)} L`;
  return n.toLocaleString('en-IN');
}

/** The facts of a record that the sentence reads (structurally an Inbox row). */
export interface Side {
  localities: readonly string[];
  bhk_min: number | null;
  bhk_max: number | null;
  property_types: readonly string[];
  price_min: number | null;
  price_max: number | null;
  price_kind: 'sale' | 'rent' | 'budget' | 'budget_rent';
  area_sqft_min: number | null;
  area_sqft_max: number | null;
}

const norm = (s: string) => s.trim().toLowerCase();

/** The demand's budget cap, and the supply's asking amount (one offer, or the sum of a bundle). */
function amounts(d: Side, offers: readonly Side[]): { cap: number | null; ask: number | null } {
  const cap = d.price_max ?? d.price_min;
  const asks = offers.map((o) => o.price_min ?? o.price_max);
  return { cap, ask: asks.every((a) => a !== null) ? (asks as number[]).reduce((a, b) => a + b, 0) : null };
}

export function whyItFits(demand: Side, offers: readonly Side[]): string {
  const parts: string[] = [];
  const o = offers[0];
  if (!o) return 'Fits the wish on the fields compared';
  if (offers.length > 1) parts.push(`${offers.length} units together`);
  const wanted = demand.localities.map(norm);
  const offered = o.localities.map(norm);
  if (offered.length && wanted.some((w) => offered.includes(w))) parts.push('Same locality');
  else if (offered.length) parts.push(`Nearby: ${o.localities[0]}`);
  const dc = configLabel(demand.bhk_min, demand.bhk_max, demand.property_types);
  const oc = configLabel(o.bhk_min, o.bhk_max, o.property_types);
  if (oc) parts.push(dc && dc === oc ? oc : dc ? `${oc} (wanted ${dc})` : oc);
  const { cap, ask } = amounts(demand, offers);
  const unit = o.price_kind === 'rent' ? '/month' : '';
  if (ask !== null && cap !== null)
    parts.push(ask <= cap ? `price ${inrWords(ask)}${unit} is within the ${inrWords(cap)}${unit} budget` : `price ${inrWords(ask)}${unit} is above the ${inrWords(cap)}${unit} budget`);
  else if (ask !== null) parts.push(`price ${inrWords(ask)}${unit}`);
  const area = offers.reduce((s, x) => s + (x.area_sqft_min ?? x.area_sqft_max ?? 0), 0);
  if (offers.length > 1 && area > 0) parts.push(`${area.toLocaleString('en-IN')} sq ft combined`);
  const sentence = parts.join(', ');
  return sentence.length > 300 ? `${sentence.slice(0, 297)}...` : sentence;
}
