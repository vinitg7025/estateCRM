// Price and area text (developer brief §15.8, CR-014 step 2). Pure: text in, numbers and markers out. When unsure the
// numbers stay null and a marker says why (truncated, uncertain); the caller keeps the original text.

export interface PriceText {
  min: number | null;
  max: number | null;
  /** Rate per sq ft (e.g. "@22,000 per sq.ft"). */
  ratePsf: number | null;
  monthly: boolean;
  negotiable: boolean;
  starting: boolean;
  truncated: boolean;
  uncertain: boolean;
}

const UNIT: [RegExp, number][] = [
  [/^(cr|crs|crore|crores)\.?$/, 1e7],
  [/^(l|lac|lacs|lakh|lakhs|lk)\.?$/, 1e5],
  [/^(k|thousand)\.?$/, 1e3],
];
const unitOf = (u: string | undefined) => (u ? (UNIT.find(([re]) => re.test(u.toLowerCase()))?.[1] ?? null) : null);

/** Every "number unit?" in order, e.g. "5to10cr 12to15 26to30cr" → [5,10cr,12,15,26,30cr]. */
function amounts(text: string): { n: number; unit: number | null }[] {
  const out: { n: number; unit: number | null }[] = [];
  const re = /(\d[\d,]*(?:\.\d+)?)\s*(crores?|crs?|lakhs?|lacs?|lac|lk|l|k|thousand)?(?![a-z])/gi;
  for (const m of text.matchAll(re)) {
    const n = Number(m[1]!.replace(/,/g, ''));
    if (Number.isFinite(n)) out.push({ n, unit: unitOf(m[2]) });
  }
  return out;
}

export function parsePriceText(raw: string | null | undefined, opts: { rent?: boolean } = {}): PriceText {
  const res: PriceText = { min: null, max: null, ratePsf: null, monthly: false, negotiable: false, starting: false, truncated: false, uncertain: false };
  if (!raw) return res;
  // "5to10cr" → "5 - 10cr" so each number stands alone.
  const t = raw.toLowerCase().replace(/(\d)\s*to\s*(\d)/g, '$1 - $2');
  res.negotiable = /\b(nego|negotiable|obo|or best offer)\b/.test(t);
  res.starting = /\b(starting|onwards|from)\b/.test(t);
  res.uncertain = /~|approx|around|appx/.test(t);
  res.monthly = !!opts.rent || /(per\s*month|\/\s*m(on)?th|p\.?m\.?\b|monthly|\brent\b)/.test(t);
  const rate = /(?:@|rs\.?|₹)?\s*(\d[\d,]*(?:\.\d+)?)\s*(k)?\s*(?:\/-)?\s*(?:per|\/)\s*sq\.?\s*(?:ft|feet)/.exec(t);
  if (rate) {
    res.ratePsf = Math.round(Number(rate[1]!.replace(/,/g, '')) * (rate[2] ? 1e3 : 1));
    return res;
  }
  const list = amounts(t);
  if (!list.length) return res;
  // A unit given once applies to every price in the list ("5to10cr 12to15 26to30cr").
  const listUnit = list.find((a) => a.unit !== null)?.unit ?? null;
  const values = list.map((a) => a.n * (a.unit ?? listUnit ?? 1));
  // "Rs 5" with no unit on a sale price: cut off, never a price.
  if (listUnit === null && values.every((v) => v < 1_000) && !res.monthly) {
    res.truncated = true;
    return res;
  }
  const first = values.slice(0, 2);
  res.min = Math.round(Math.min(...first));
  res.max = first.length > 1 && /\d\s*(-|–)\s*\d/.test(t) ? Math.round(Math.max(...first)) : null;
  if (res.max === res.min) res.max = null;
  return res;
}

const AREA_UNIT: [RegExp, { basis?: 'Carpet' | 'Builtup'; sqft: number }][] = [
  [/sq\.?\s*yd|sqyd|sq\.?\s*yards?/, { sqft: 9 }],
  [/acres?/, { sqft: 43_560 }],
  [/gunthas?|guntas?/, { sqft: 1_089 }],
  [/hectares?/, { sqft: 107_639 }],
];

/** "1,266 sq ft ca", "500 sq yd", "2 acres", "280 to 2000 sft" → square feet (+ basis when stated). */
export function parseAreaText(raw: string | null | undefined): { min: number | null; max: number | null; basis: 'Carpet' | 'Builtup' | null } {
  if (!raw) return { min: null, max: null, basis: null };
  const t = raw.toLowerCase();
  const basis = /\b(carpet|ca|cpt|c)\b/.test(t) ? 'Carpet' : /\b(built\s*up|bua|bu)\b/.test(t) ? 'Builtup' : null;
  const factor = AREA_UNIT.find(([re]) => re.test(t))?.[1].sqft ?? 1;
  const nums = [...t.matchAll(/(\d[\d,]*(?:\.\d+)?)/g)].map((m) => Number(m[1]!.replace(/,/g, ''))).filter((n) => n > 0);
  if (!nums.length) return { min: null, max: null, basis };
  const min = Math.round(nums[0]! * factor);
  const max = nums.length > 1 && /\d\s*(to|-|–)\s*\d/.test(t) ? Math.round(nums[1]! * factor) : null;
  return { min, max: max !== null && max !== min ? max : null, basis };
}
