// CR-014 step 2 row enrichment (developer brief §13.2, §15.1, §15.5, §15.7, §15.8, §16.1): side source, tags, flags,
// Other opportunities, localities and blank prices filled from the text. Runs after a row is normalised. Pure.
import { LOCALITY_VARIANTS } from './localities.js';
import { isBrokerAdvert, splitUnits } from './split-units.js';
import { parseAreaText, parsePriceText } from './price.js';

export { LOCALITY_VARIANTS };

export const MMR_CITIES = ['mumbai', 'thane', 'navi mumbai', 'kalyan', 'dombivli', 'bhiwandi', 'mira road', 'mira bhayandar', 'bhayandar', 'vasai', 'virar', 'vasai virar', 'panvel', 'ulhasnagar', 'ambernath', 'badlapur', 'kharghar'];


/** "Andheri (W)", "Andheri-West", "andheri w." → "Andheri West"; unknown spellings are kept, title-cased. */
export function cleanLocality(raw: string): string {
  const key = raw
    .toLowerCase()
    .replace(/[().,]/g, ' ')
    .replace(/-/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/\bwest\b$/, 'west')
    .replace(/\b(w|west)$/, (m) => (m === 'west' ? 'west' : 'w'));
  const hit = LOCALITY_VARIANTS[key] ?? LOCALITY_VARIANTS[key.replace(/ west$/, ' w').replace(/ east$/, ' e')];
  if (hit) return hit;
  return raw.trim().replace(/\s+/g, ' ');
}

const DEMAND_WORDS = /\b(wanted|required|looking for|want to buy|want to rent|needed|requirement|urgently required)\b/i;
const SUPPLY_WORDS = /\b(for sale|for rent|on rent|for lease|on lease|available|avl|outright|leave\s*(&|and)\s*licen[cs]e|sole mandate|exclusive mandate)\b/i;

/** Brief §15.1 steps 3 to 6 (no side column in the file). */
export function sideByRule(text: string | null, dealTypes: readonly string[], acquisition: boolean): 'Supply' | 'Demand' | null {
  if (acquisition) return 'Demand';
  if (text && DEMAND_WORDS.test(text)) return 'Demand';
  if (text && SUPPLY_WORDS.test(text)) return 'Supply';
  if (dealTypes.some((d) => d === 'Sale' || d === 'Lease')) return 'Supply';
  return null;
}

const TAG_WORDS: [RegExp, string][] = [
  [/\bauction\b/i, 'Auction'],
  [/\btenanted\b/i, 'Tenanted'],
  [/\bunder\s*construction\b/i, 'Under construction'],
  [/\bsea\s*view\b/i, 'Sea view'],
  [/\bvastu\b/i, 'Vastu'],
  [/\bparking\b/i, 'Parking'],
];

export interface EnrichInput {
  strict: boolean;
  /** The file had a side column with a value the extractor did not default. */
  fileSide: boolean;
  fileSideDefaulted: boolean;
  get: (name: string) => string | null;
}

/** A 5 to 9 digit number right after a contact word: too short for an Indian phone (10 digits, or 11 with a 0). */
const SHORT_PHONE = /\b(?:broker|call|contact|ph|phone|mob|mobile|cell|tel|whatsapp|wa)\b[\s:.-]*(?<!\d)\d{5,9}(?!\d)/i;

/** Adds sideSource, tags, flags, otherOpportunity, localities, parkingCount; fills blank prices/areas from the text. */
export function enrichRow(f: Record<string, unknown>, input: EnrichInput): void {
  const text = [input.get('raw_text'), input.get('free_text'), input.get('features')].filter(Boolean).join(' ') || null;
  const dealTypes = (f['dealTypes'] as string[] | undefined) ?? [];
  const tags = new Set<string>();
  const flags = new Set<string>();

  // Side (§15.1)
  if (input.fileSide && !input.fileSideDefaulted && f['side']) f['sideSource'] = 'File';
  else if (!input.strict && f['side'] === null && f['recordScope'] === 'Property') {
    const s = sideByRule(text, dealTypes, /acquisition/i.test(input.get('deal_type') ?? ''));
    f['side'] = s;
    f['sideSource'] = s ? 'Rule' : null;
  } else if (!input.strict && f['side']) f['sideSource'] = 'Rule';
  else f['sideSource'] = null;

  // Prices and areas from the text when the numbers are blank (§15.8)
  const priceText = input.get('price_text');
  const rent = dealTypes.includes('Lease') && !dealTypes.includes('Sale');
  if (priceText) {
    const p = parsePriceText(priceText, { rent });
    if (p.negotiable && f['priceNegotiable'] == null) f['priceNegotiable'] = true;
    if (p.starting) tags.add('Starting price');
    if (p.truncated) flags.add('price_truncated');
    if (p.uncertain) flags.add('price_uncertain');
    const saleBlank = f['salePriceInrMin'] == null && f['salePriceInrMax'] == null;
    const rentBlank = f['rentMonthlyInrMin'] == null && f['rentMonthlyInrMax'] == null;
    if (p.ratePsf !== null && f['saleRateInr'] == null && !rent) {
      f['saleRateInr'] = p.ratePsf;
      f['saleRateUnit'] = f['saleRateUnit'] ?? 'per_sqft';
    } else if (p.min !== null) {
      if (rent && rentBlank) [f['rentMonthlyInrMin'], f['rentMonthlyInrMax']] = [p.min, p.max];
      else if (!rent && saleBlank && !p.monthly) [f['salePriceInrMin'], f['salePriceInrMax']] = [p.min, p.max];
    }
  }
  if (f['areaSqftMin'] == null && f['areaSqftMax'] == null && input.get('area_text')) {
    const a = parseAreaText(input.get('area_text'));
    if (a.min !== null) [f['areaSqftMin'], f['areaSqftMax']] = [a.min, a.max];
    if (a.basis && f['areaBasis'] == null) f['areaBasis'] = a.basis;
  }

  // Tags (§15.7, §16.1)
  for (const [re, tag] of TAG_WORDS) if (text && re.test(text)) tags.add(tag);
  if (/^(true|yes|1)$/i.test(input.get('mandate') ?? '')) tags.add('Mandate');
  if (f['saleMode'] === 'Auction') tags.add('Auction');
  if (f['tenancyStatus'] === 'Tenanted') tags.add('Tenanted');

  // Flags (§7.3 column 14, §16.1)
  const conf = Number(input.get('extraction_confidence'));
  if (input.get('extraction_confidence') && Number.isFinite(conf) && conf < 0.8) flags.add('low_confidence');
  const phones = (f['phones'] as string[] | undefined) ?? [];
  if ((input.get('phones') ?? '').trim() && phones.length === 0) flags.add('phone_incomplete');
  // A short number next to a contact word in the ad ("broker 9191741") is kept as text, never used to link (§15.3, T17).
  if (text && SHORT_PHONE.test(text)) flags.add('phone_incomplete');
  // The extractor's notes may be the only place a cut-off or uncertain price is mentioned (§15.8, T22).
  const notes = input.get('extractor_notes') ?? '';
  const priceBlank = f['salePriceInrMin'] == null && f['salePriceInrMax'] == null && f['rentMonthlyInrMin'] == null && f['rentMonthlyInrMax'] == null;
  if (/price/i.test(notes) && /truncat|cut[\s-]*off|incomplete/i.test(notes) && priceBlank) flags.add('price_truncated');
  if (/price/i.test(notes) && /uncertain|unclear|approx/i.test(notes)) flags.add('price_uncertain');

  // Localities (§15.5): every one, cleaned; "Mumbai" alone is Unclear.
  const rawLoc = (f['locality'] as string | null) ?? null;
  if (rawLoc) {
    const parts = rawLoc.split(/\s*\/\s*|\s*;\s*/).map((x) => x.trim()).filter(Boolean);
    const cleaned = parts.map(cleanLocality).filter((x, i, a) => a.indexOf(x) === i);
    if (cleaned.length === 1 && /^mumbai$/i.test(cleaned[0]!)) {
      f['locality'] = 'Unclear';
      f['localities'] = [];
      flags.add('location_unclear');
    } else {
      f['locality'] = cleaned[0] ?? rawLoc;
      f['localities'] = cleaned;
    }
  }

  // Other opportunities (§13.2): JV, Equity, Partnership, e-auction, or a business type or sector.
  const dt = (input.get('deal_type') ?? '').toLowerCase();
  f['otherOpportunity'] =
    /\b(jv|equity|partnership)\b/.test(dt) ||
    /e-?auction/i.test(text ?? '') ||
    !!(input.get('sector') ?? '').trim() ||
    (f['recordScope'] !== null && f['recordScope'] !== 'Property');
  if (/\b(sale|lease)\b/.test(dt) && /\b(jv|equity|partnership)\b/.test(dt)) flags.add('deal_conflict');

  // Splitting and broker adverts (CR-014 step 3, brief §15.2): only ads the file did not split already, supply only.
  const fileSplit = !!(input.get('parent_record_id') ?? '').trim() || !!f['splitIndex'];
  const hasPrice = !priceBlank || f['saleRateInr'] != null;
  const hasArea = f['areaSqftMin'] != null || f['areaSqftMax'] != null || f['landAreaSqft'] != null;
  if (!fileSplit && f['recordScope'] === 'Property' && f['side'] === 'Supply') {
    const split = splitUnits(text, { rent });
    if (split.kind === 'split') f['splits'] = split.units;
    else if (split.kind === 'several_units') flags.add('several_units');
  }
  const types = (f['propertyTypes'] as string[] | undefined) ?? [];
  if (!f['splits'] && isBrokerAdvert({ bhkMin: (f['bhkMin'] as number | null) ?? null, bhkMax: (f['bhkMax'] as number | null) ?? null, propertyTypes: types, hasPrice, hasArea }))
    tags.add('Broker advert');
  // P9: the extractor dropped a copy of this ad from another paper; keep that as a flag, create nothing for the copy.
  if (/suppress/i.test(notes) && /duplicate|dup\b|same ad/i.test(notes)) flags.add('suppressed_duplicate');

  const parking = Number(input.get('parking_count'));
  f['parkingCount'] = input.get('parking_count') && Number.isFinite(parking) ? Math.round(parking) : null;
  f['tags'] = [...tags];
  f['flags'] = [...flags];
}
