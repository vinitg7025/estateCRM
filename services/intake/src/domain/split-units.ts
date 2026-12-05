// Splitting one ad into several offers (CR-014 step 3, brief §15.2, S3-1). Only the clear cases: the ad text lists two
// or more units, each with its own price (number and unit), and the units differ by config, locality or area. A rate
// per sq ft over a range stays one offer. When configs are listed but only some carry a price, the record is kept
// whole with the flag "May hold several units". Sizes are never invented. Pure.
import { LOCALITY_VARIANTS } from './localities.js';
import { parseAreaText, parsePriceText } from './price.js';

export interface SplitUnit {
  bhk: number | null;
  locality: string | null;
  areaSqft: number | null;
  priceMin: number | null;
  priceMax: number | null;
}

export type SplitResult = { kind: 'split'; units: SplitUnit[] } | { kind: 'several_units' } | { kind: 'none' };

export const MAX_UNITS = 12;

const SEPARATORS = /\s*;\s*|\s+\/\s+|\n+|,\s+(?=\d|[a-z])|\s+(?:and|then|&)\s+/i;
const NUM = String.raw`\d[\d,]*(?:\.\d+)?`;
const PRICE_RE = new RegExp(String.raw`(?:rs\.?\s*|₹\s*)?(${NUM}(?:\s*(?:-|to)\s*${NUM})?)\s*(cr|crore|crores|crs|l|lac|lacs|lakh|lakhs|k)\b`, 'i');
const AREA_RE = new RegExp(String.raw`(${NUM}(?:\s*(?:-|to)\s*${NUM})?)\s*(sq\.?\s*ft|sqft|sft|sq\.?\s*yds?|sqyd|carpet|ca\b|cpt|built\s*up|bu\b|acres?|gunthas?)`, 'i');
const BHK = /(\d(?:\.\d)?)\s*(?:bhk|bed)/i;
const BHK_ALL = /(\d(?:\.\d)?)\s*(?:bhk|bed)/gi;
const RATE = /per\s*sq|\/\s*sq|psf/i;

let localityKeys: string[] | null = null;
function localityIn(segment: string): string | null {
  localityKeys ??= Object.keys(LOCALITY_VARIANTS).sort((a, b) => b.length - a.length);
  const s = ` ${segment.toLowerCase().replace(/[().,]/g, ' ').replace(/-/g, ' ').replace(/\s+/g, ' ')} `;
  for (const key of localityKeys) if (s.includes(` ${key} `)) return LOCALITY_VARIANTS[key] ?? null;
  return null;
}

function unitOfText(text: string): string | null {
  const t = text.toLowerCase();
  if (/\d\s*(?:cr|crore|crores|crs)\b/.test(t)) return 'cr';
  if (/\d\s*(?:l|lac|lacs|lakh|lakhs)\b/.test(t)) return 'lakh';
  return null;
}

export function splitUnits(text: string | null | undefined, opts: { rent: boolean }): SplitResult {
  if (!text || RATE.test(text)) return { kind: 'none' };
  const parts = text.split(SEPARATORS).map((p) => p.trim()).filter(Boolean);
  const priced = parts.filter((p) => PRICE_RE.test(p));
  const configs = new Set([...text.matchAll(BHK_ALL)].map((m) => m[1]));
  if (priced.length >= 2 && priced.length <= MAX_UNITS) {
    const units = priced.map((p): SplitUnit => {
      const pm = PRICE_RE.exec(p)!;
      const price = parsePriceText(pm[0], { rent: opts.rent });
      const am = AREA_RE.exec(p);
      const area = am ? parseAreaText(am[0]) : null;
      const bhk = BHK.exec(p);
      return { bhk: bhk ? Number(bhk[1]) : null, locality: localityIn(p), areaSqft: area?.min ?? null, priceMin: price.min, priceMax: price.max };
    });
    const key = (u: SplitUnit) => `${u.bhk}|${u.locality}|${u.areaSqft}`;
    const described = units.every((u) => u.priceMin !== null && (u.bhk !== null || u.locality !== null || u.areaSqft !== null));
    if (described && new Set(units.map(key)).size === units.length) return { kind: 'split', units };
  }
  return configs.size >= 2 && priced.length >= 1 && priced.length < configs.size ? { kind: 'several_units' } : { kind: 'none' };
}

/** §15.2: a generic broker ad (a config range or several types, with no price and no area) stays one record. */
export function isBrokerAdvert(f: { bhkMin: number | null; bhkMax: number | null; propertyTypes: readonly string[]; hasPrice: boolean; hasArea: boolean }): boolean {
  if (f.hasPrice || f.hasArea) return false;
  const range = f.bhkMin !== null && f.bhkMax !== null && f.bhkMax - f.bhkMin >= 1;
  return range || f.propertyTypes.length >= 2;
}

/** T12: a price-list row with no unit ("12to15") takes the one unit its sibling rows of the same ad state ("5to10cr"). */
export function unitFromSiblings(own: string | null, siblings: readonly (string | null)[]): string | null {
  if (!own || unitOfText(own) !== null || !/\d/.test(own)) return null;
  const units = new Set(siblings.map((s) => (s ? unitOfText(s) : null)).filter((u): u is string => u !== null));
  return units.size === 1 ? `${own} ${[...units][0]}` : null;
}
