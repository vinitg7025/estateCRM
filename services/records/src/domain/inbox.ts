// Inbox presentation rules (CR-014 step 1, brief §7.3): the Type and Config words and the review flag text. Pure.

const SEGMENT_WORD: Record<string, string> = { Residential: 'Resi', Commercial: 'Commercial', Industrial: 'Industrial', Land: 'Land' };
const COMMERCIAL_KIND: [RegExp, string][] = [
  [/office/i, 'Office'],
  [/shop|retail|showroom/i, 'Shop'],
  [/warehouse|godown/i, 'Warehouse'],
  [/gala/i, 'Gala'],
];

/** "Resi resale", "Office lease", "Land sale", "New project" … from the stored classification. */
export function typeLabel(segment: string | null, dealTypes: readonly string[], market: string | null, propertyTypes: readonly string[]): string {
  if (market === 'Primary') return 'New project';
  const deal = dealTypes.includes('Lease') ? 'lease' : dealTypes.includes('Sale') || dealTypes.includes('Pagdi') ? 'sale' : (dealTypes[0]?.toLowerCase() ?? '');
  const kind = propertyTypes.map((p) => COMMERCIAL_KIND.find(([re]) => re.test(p))?.[1]).find(Boolean);
  if (segment === 'Commercial' && kind) return `${kind} ${deal}`.trim();
  if (segment === 'Residential' && deal === 'sale') return 'Resi resale';
  const head = (segment && SEGMENT_WORD[segment]) ?? kind ?? segment ?? 'Property';
  return `${head} ${deal}`.trim();
}

const fmtBhk = (n: number) => (Number.isInteger(n) ? String(n) : n.toFixed(1));
const CONFIG_WORDS: [RegExp, string][] = [
  [/office/i, 'Office'],
  [/shop|retail|showroom/i, 'Shop'],
  [/gala/i, 'Gala'],
  [/warehouse|godown/i, 'Warehouse'],
  [/plot/i, 'Plot'],
  [/land/i, 'Land'],
];

/** "3BHK", "1 to 5 BHK", "Office", "Plot" … or null when nothing is stated. */
export function configLabel(bhkMin: number | null, bhkMax: number | null, propertyTypes: readonly string[]): string | null {
  if (bhkMin !== null && bhkMax !== null && bhkMax !== bhkMin) return `${fmtBhk(bhkMin)} to ${fmtBhk(bhkMax)} BHK`;
  const b = bhkMin ?? bhkMax;
  if (b !== null) return b < 1 ? '1RK' : `${fmtBhk(b)}BHK`;
  for (const p of propertyTypes) {
    const hit = CONFIG_WORDS.find(([re]) => re.test(p));
    if (hit) return hit[1];
  }
  return null;
}

const FLAG_TEXT: Record<string, string> = {
  side_defaulted: 'Side not confirmed',
  side_unclear: 'Side not clear from the ad',
  deal_type_missing: 'Deal type missing',
  property_type_missing: 'Property type missing',
  value_not_translatable: 'A value could not be read',
  low_confidence: 'Low extraction confidence',
  model_unavailable: 'Not classified yet',
};

const ROW_FLAG_TEXT: Record<string, string> = {
  low_confidence: 'Low extraction confidence',
  phone_incomplete: 'Phone incomplete',
  price_truncated: 'Price truncated',
  price_uncertain: 'Price uncertain',
  location_unclear: 'Location unclear',
  deal_conflict: 'Deal type and investment type disagree',
  // CR-014 step 3
  several_units: 'May hold several units',
  suppressed_duplicate: 'A copy in another paper was left out',
};

/** One-line flag reason for the Flag column (review first, then the row flags of CR-014 step 2), or null. */
export function flagText(
  needsReview: boolean,
  code: string | null,
  reason: string | null,
  outside: boolean,
  rowFlags: readonly string[] = [],
): string | null {
  const parts: string[] = [];
  if (needsReview) parts.push((code && FLAG_TEXT[code]) ?? reason ?? 'Needs a decision in Review');
  for (const f of rowFlags) if (ROW_FLAG_TEXT[f] && !parts.includes(ROW_FLAG_TEXT[f]!)) parts.push(ROW_FLAG_TEXT[f]!);
  if (!parts.length && outside) return 'Outside the Mumbai region';
  return parts.length ? parts.join('; ') : null;
}

/** Owner / Broker / Unknown tag from the person's party type. */
export function advertiserTag(partyType: string | null): 'Owner' | 'Broker' | 'Unknown' {
  if (partyType === 'Owner') return 'Owner';
  if (partyType === 'Broker' || partyType === 'Developer') return 'Broker';
  return 'Unknown';
}
