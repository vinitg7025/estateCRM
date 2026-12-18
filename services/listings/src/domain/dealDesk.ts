// Deal Desk (CR-021): who may be shared and the masked card the website shows. Pure: no I/O.
// The mandate is built from an explicit field allow-list. No contact, owner, building, unit, address or internal id
// field exists in its type, so nothing private can be copied into it by accident (a test checks the key names).
import { resolvedSegment } from './labels.js';
import { formatInr, listingText } from './projection.js';
import type { OfferFacts } from './types.js';

export type DealDeskSegment = 'Residential' | 'Commercial' | 'Land & Plots' | 'Industrial';
export type DealDeskDealType = 'Sale' | 'Lease' | 'Sale|Lease';

/** A reason an offer cannot be on the Deal Desk, with the words staff see (same style as the List button). */
export const DEAL_DESK_REASONS = {
  voided: 'Not relevant: cannot be shared',
  merged: 'Merged: cannot be shared',
  source_unwilling: 'Owner not willing to work with us',
  retired: 'Inactive: cannot be shared',
  closed: 'Closed: cannot be shared',
  paused: 'Paused on the life curve',
  outside_launch_area: 'Outside the launch area',
  side_unconfirmed: 'Confirm the side to share',
  out_of_scope: 'Move it to the Mumbai scope to share',
  privacy_blocked: 'Contact detail found in text',
  not_found: 'Offer not found',
  not_yours: 'Only the owner, a Manager or an Admin can share this',
} as const;
export type DealDeskReason = keyof typeof DEAL_DESK_REASONS;

/** The eligibility rules (CR-021 D4, relaxed by CR-022 and CR-024): state and scope only, never missing information. */
export function dealDeskReasons(o: OfferFacts): DealDeskReason[] {
  const out: DealDeskReason[] = [];
  if (o.voidedReason) out.push('voided');
  if (o.mergedIntoId) out.push('merged');
  if (o.sourceUnwilling || o.retiredReason === 'unwilling') out.push('source_unwilling');
  else if (o.commercialStatus === 'Inactive') out.push('retired');
  if (o.commercialStatus === 'Closed') out.push('closed');
  // CR-022: an Expired offer may still be shared; the Deal Desk is a lead tool, so staleness does not block.
  if (o.lifeStage === 'Paused') out.push('paused');
  if (o.outsideLaunchArea) out.push('outside_launch_area');
  if (!o.sideConfirmed) out.push('side_unconfirmed');
  if (!o.inScope) out.push('out_of_scope');
  // CR-024: missing price, locality or property type never blocks a share; the card shows what exists.
  return out;
}

/** The reasons above in the order staff should fix them: the first one is the one shown. */
export const firstDealDeskReason = (reasons: readonly DealDeskReason[]): string =>
  reasons.length ? DEAL_DESK_REASONS[reasons[0] as DealDeskReason] : '';

// ---- classification (the CRM's controlled vocabulary decides, not keywords) --------------------------------------------

const INDUSTRIAL_TYPES = /warehouse|factory|industrial|logistics|cold storage|shed|godown/i;

/** Falls back to Residential (the website page's own default) when the property type is not known (CR-024). */
export function dealDeskSegment(o: OfferFacts): DealDeskSegment {
  const seg = resolvedSegment(o.segment, o.propertyTypes);
  if (seg === 'Land') return 'Land & Plots';
  if (seg === 'Industrial') return 'Industrial';
  if (seg === 'Commercial') return o.propertyTypes.some((t) => INDUSTRIAL_TYPES.test(t)) ? 'Industrial' : 'Commercial';
  return 'Residential';
}

export function dealDeskDealType(o: OfferFacts): DealDeskDealType {
  const sale = o.dealType !== 'Lease';
  const hasSalePrice = o.salePriceInrMin !== null || o.salePriceInrMax !== null;
  const hasRent = o.rentMonthlyInrMin !== null || o.rentMonthlyInrMax !== null;
  if (sale && hasRent && !hasSalePrice) return 'Lease';
  if (sale && hasRent) return 'Sale|Lease';
  if (!sale && hasSalePrice && hasRent) return 'Sale|Lease';
  if (!sale && hasSalePrice) return 'Sale';
  return sale ? 'Sale' : 'Lease';
}

/** Sale while the deal type says Lease only when no rent exists is already handled above; pre-leased = a tenanted sale. */
export const isPreLeased = (o: OfferFacts) => o.dealType !== 'Lease' && o.tenancyStatus === 'Tenanted';

// ---- the card --------------------------------------------------------------------------------------------------------

export interface DealDeskMandate {
  ref: string;
  segment: DealDeskSegment;
  dealType: DealDeskDealType;
  propertyTypes: string[];
  title: string;
  location: { locality: string | null; city: string | null; line: string };
  summary: string;
  price: { label: 'INDICATIVE TICKET' | 'ASKING LEASE'; amountInr: number; display: string } | null;
  yieldPct: number | null;
  preLeased: boolean;
  area: {
    label: 'CARPET AREA' | 'BUILT-UP AREA' | 'SALEABLE AREA' | 'PLOT AREA' | 'BUILT / PLOT AREA' | 'PLOT ACREAGE';
    display: string;
    sqftMin: number | null;
    sqftMax: number | null;
  } | null;
  floor: string | null;
  parking: string | null;
  status: string | null;
  institutional: boolean;
  sharedAt: string;
  updatedAt: string;
}

/** Every key a mandate can carry, top level and nested. A test fails when one reads as private (CR-021 section D). */
export const MANDATE_KEYS = [
  'ref', 'segment', 'dealType', 'propertyTypes', 'title', 'location', 'summary', 'price', 'yieldPct', 'preLeased',
  'area', 'floor', 'parking', 'status', 'institutional', 'sharedAt', 'updatedAt',
  'locality', 'city', 'line', 'label', 'amountInr', 'display', 'sqftMin', 'sqftMax',
] as const;

const INDIAN = new Intl.NumberFormat('en-IN');
const SQFT_PER_ACRE = 43_560;
const CR = 1_00_00_000;
const LAKH = 1_00_000;
const trim = (n: number) => String(Number(n.toFixed(2)));
const PLACEHOLDER = /^(on request|n\/a|na|---|-|unknown|tbd)$/i;
const clean = (v: string | null | undefined): string | null => {
  const t = (v ?? '').trim();
  return t && !PLACEHOLDER.test(t) ? t : null;
};

function bhkText(o: OfferFacts): string | null {
  const lo = o.bhkMin ?? o.bhkMax;
  const hi = o.bhkMax ?? o.bhkMin;
  if (lo === null || hi === null) return null;
  const one = (n: number) => (n === 0.5 ? '1 RK' : `${Number.isInteger(n) ? n : n.toFixed(1)} BHK`);
  if (lo === hi) return one(lo);
  return `${lo === 0.5 ? '1 RK' : lo}–${one(hi)}`;
}

/** `{BHK} {furnishing} {property type}`, never the locality; "Off-Market Mandate" when nothing is known. */
export function dealDeskTitle(o: OfferFacts): string {
  const parts = [bhkText(o), clean(o.furnishing), clean(o.propertyTypes[0])].filter((x): x is string => !!x);
  return parts.length ? parts.join(' ') : 'Off-Market Mandate';
}

export function dealDeskLocation(o: OfferFacts): DealDeskMandate['location'] {
  const locality = clean(o.locality) ?? clean(o.micromarket);
  const city = clean(o.city);
  const cityInLocality = locality && city && locality.toLowerCase().includes(city.toLowerCase());
  const line = locality
    ? city && !cityInLocality
      ? `${locality}, ${city}`
      : locality
    : (city ?? 'Mumbai & MMR');
  return { locality, city: cityInLocality ? null : city, line };
}

function priceOf(o: OfferFacts, dealType: DealDeskDealType): DealDeskMandate['price'] {
  const sale = o.salePriceInrMin ?? o.salePriceInrMax;
  const rent = o.rentMonthlyInrMin ?? o.rentMonthlyInrMax;
  if (dealType !== 'Lease' && sale !== null && sale > 0)
    return { label: 'INDICATIVE TICKET', amountInr: sale, display: formatInr(sale) };
  if (rent !== null && rent > 0) return { label: 'ASKING LEASE', amountInr: rent, display: `${formatInr(rent)}/mo` };
  return null;
}

function areaOf(o: OfferFacts, segment: DealDeskSegment): DealDeskMandate['area'] {
  if (segment === 'Land & Plots') {
    const sqft = o.landAreaSqft ?? o.areaSqftMax ?? o.areaSqftMin;
    if (sqft === null || sqft <= 0) return null;
    const acres = sqft / SQFT_PER_ACRE;
    // Whole acres and parts of an acre read as acreage; small plots stay in sq.ft
    if (acres >= 0.25)
      return { label: 'PLOT ACREAGE', display: `${trim(acres)} ${trim(acres) === '1' ? 'Acre' : 'Acres'}`, sqftMin: sqft, sqftMax: sqft };
    return { label: 'PLOT AREA', display: `${INDIAN.format(Math.round(sqft))} sq.ft`, sqftMin: sqft, sqftMax: sqft };
  }
  const lo = o.areaSqftMin ?? o.areaSqftMax;
  const hi = o.areaSqftMax ?? o.areaSqftMin;
  if (lo === null || hi === null || lo <= 0) return null;
  const f = (n: number) => INDIAN.format(Math.round(n));
  const display = lo === hi ? `${f(lo)} sq.ft` : `${f(lo)} – ${f(hi)} sq.ft`;
  const label =
    segment === 'Industrial'
      ? 'BUILT / PLOT AREA'
      : o.areaBasis === 'Builtup'
        ? 'BUILT-UP AREA'
        : o.areaBasis === 'Saleable'
          ? 'SALEABLE AREA'
          : 'CARPET AREA';
  return { label, display, sqftMin: lo, sqftMax: hi };
}

/** Institutional tier: yield, a ticket of at least 10 Cr (or rent of at least 10 L a month), or pre-leased. */
export function isInstitutional(o: OfferFacts, price: DealDeskMandate['price']): boolean {
  if (o.yieldPct !== null && o.yieldPct > 0) return true;
  if (isPreLeased(o)) return true;
  if (!price) return false;
  return price.label === 'INDICATIVE TICKET' ? price.amountInr >= CR : price.amountInr >= 10 * LAKH;
}

/**
 * The masked card. `summary` is generated from allow-listed fields only (never staff-typed text); the caller scans it
 * for private details before anything is stored.
 */
export function dealDeskMandate(input: {
  offer: OfferFacts;
  publicId: string;
  sharedAt: Date;
  updatedAt: Date;
}): DealDeskMandate {
  const o = input.offer;
  const segment = dealDeskSegment(o);
  const dealType = dealDeskDealType(o);
  const price = priceOf(o, dealType);
  const parking = o.parking !== null && o.parking > 0 ? (o.parking === 1 ? '1 space' : `${o.parking} spaces`) : null;
  return {
    ref: input.publicId,
    segment,
    dealType,
    propertyTypes: [...o.propertyTypes],
    title: dealDeskTitle(o),
    location: dealDeskLocation(o),
    summary: dealDeskSummary(o),
    price,
    yieldPct: o.yieldPct !== null && o.yieldPct > 0 ? Number(trim(o.yieldPct)) : null,
    preLeased: isPreLeased(o),
    area: areaOf(o, segment),
    floor: o.floorBand ? `${o.floorBand} floor` : null,
    parking,
    status: clean(o.possessionStatus),
    institutional: isInstitutional(o, price),
    sharedAt: input.sharedAt.toISOString(),
    updatedAt: input.updatedAt.toISOString(),
  };
}

/** The Anonymous listing text: no floor, amenities or possession detail, so it carries nothing the card hides. */
export const dealDeskSummary = (o: OfferFacts): string => listingText(o, 'Anonymous', true);
