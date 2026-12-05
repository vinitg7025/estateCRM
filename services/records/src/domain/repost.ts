// Repost rule (CR-014 step 3, brief §15.3 P4 to P6): the same property seen again from the same phone. P4: locality,
// config, area within 3% and price within 5% all match → the same offer (a sighting; Last seen moves, Last confirmed
// does not). P5: with area or price missing on either side, the project name must match and the ad texts be at least
// 90% alike. Anything short of that is never merged here (P6): it is either a new record or, when locality and config
// match, a Possible duplicate for Review (P8). Pure.

export interface RepostThresholds {
  areaPct: number;
  pricePct: number;
  textSimilarity: number;
}
export const REPOST_DEFAULTS: RepostThresholds = { areaPct: 3, pricePct: 5, textSimilarity: 0.9 };

export interface RepostSide {
  localityNorm: string | null;
  micromarketId: string | null;
  bhkMin: number | null;
  bhkMax: number | null;
  propertyTypes: readonly string[];
  areaSqft: number | null;
  /** Asking price for the same deal type (sale price or monthly rent). */
  price: number | null;
  projectNorm: string | null;
  rawText: string | null;
}

export type RepostVerdict = 'repost' | 'possible_duplicate' | 'different';

const within = (a: number, b: number, pct: number) => Math.abs(a - b) / Math.max(a, b) <= pct / 100;

function samePlace(a: RepostSide, b: RepostSide): boolean {
  if (a.micromarketId && b.micromarketId) return a.micromarketId === b.micromarketId;
  return !!a.localityNorm && a.localityNorm === b.localityNorm;
}

function sameConfig(a: RepostSide, b: RepostSide): boolean {
  const ab = a.bhkMin ?? a.bhkMax;
  const bb = b.bhkMin ?? b.bhkMax;
  if (ab !== null || bb !== null) return ab === bb && (a.bhkMax ?? a.bhkMin) === (b.bhkMax ?? b.bhkMin);
  return a.propertyTypes.some((t) => b.propertyTypes.includes(t));
}

/** Word-bigram Dice similarity of two ad texts, 0 to 1 (case, spacing and punctuation ignored). */
export function textSimilarity(x: string | null, y: string | null): number {
  const grams = (s: string) => {
    const w = s.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim().split(' ').filter(Boolean);
    const out = new Map<string, number>();
    for (let i = 0; i < w.length - 1; i++) out.set(`${w[i]} ${w[i + 1]}`, (out.get(`${w[i]} ${w[i + 1]}`) ?? 0) + 1);
    if (w.length === 1) out.set(w[0]!, 1);
    return out;
  };
  if (!x || !y) return 0;
  const a = grams(x);
  const b = grams(y);
  let both = 0;
  let total = 0;
  for (const n of a.values()) total += n;
  for (const n of b.values()) total += n;
  for (const [k, n] of a) both += Math.min(n, b.get(k) ?? 0);
  return total === 0 ? 0 : (2 * both) / total;
}

/** The two sides already share the person's phone (the caller only compares records of that person). */
export function repostVerdict(row: RepostSide, existing: RepostSide, t: RepostThresholds = REPOST_DEFAULTS): RepostVerdict {
  if (!samePlace(row, existing) || !sameConfig(row, existing)) return 'different';
  const areas = row.areaSqft !== null && existing.areaSqft !== null;
  const prices = row.price !== null && existing.price !== null;
  if (areas && prices) {
    return within(row.areaSqft!, existing.areaSqft!, t.areaPct) && within(row.price!, existing.price!, t.pricePct)
      ? 'repost'
      : 'different'; // two units of one broker (P6)
  }
  // A number known on both sides that disagrees means a different unit.
  if (areas && !within(row.areaSqft!, existing.areaSqft!, t.areaPct)) return 'different';
  if (prices && !within(row.price!, existing.price!, t.pricePct)) return 'different';
  const sameProject = !!row.projectNorm && row.projectNorm === existing.projectNorm;
  if (sameProject && textSimilarity(row.rawText, existing.rawText) >= t.textSimilarity) return 'repost';
  return 'possible_duplicate';
}
