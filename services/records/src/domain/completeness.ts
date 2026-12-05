// Completeness score (CR-014 step 3, brief §14): ten core fields per side, one point each; a field marked
// "Unknown, owner will not say" counts as filled; fields 11 and up never count. Ready to match (§14.4) lists the
// first missing field so the record can say "Add price to match". Pure.

export const SUPPLY_CORE = ['locality', 'dealType', 'config', 'area', 'price', 'ownerBroker', 'contactName', 'availableFrom', 'furnishing', 'photos'] as const;
export const DEMAND_CORE = ['segmentDeal', 'localities', 'config', 'budget', 'area', 'moveIn', 'buyerType', 'decisionMaker', 'financing', 'nameContact'] as const;
export type SupplyField = (typeof SUPPLY_CORE)[number];
export type DemandField = (typeof DEMAND_CORE)[number];

export type Band = 'Needs a call' | 'Getting there' | 'Complete';
export function bandOf(score: number): Band {
  return score >= 8 ? 'Complete' : score >= 5 ? 'Getting there' : 'Needs a call';
}

const has = (...v: unknown[]) => v.some((x) => (Array.isArray(x) ? x.length > 0 : x !== null && x !== undefined && x !== ''));

export interface SupplyInput {
  locality: string | null;
  micromarketId: string | null;
  dealType: string | null;
  segment: string | null;
  bhkMin: number | null;
  bhkMax: number | null;
  propertyTypes: readonly string[];
  areaSqftMin: number | null;
  areaSqftMax: number | null;
  landAreaSqft: number | null;
  salePriceMin: number | null;
  salePriceMax: number | null;
  saleRate: number | null;
  rentMin: number | null;
  rentMax: number | null;
  partyType: string | null;
  contactName: string | null;
  possessionStatus: string | null;
  possessionDate: string | null;
  furnishing: string | null;
  photoCount: number;
  unknownFields: readonly string[];
}

/** Which core fields are filled (true) for a supply record. Furnishing does not apply to land, plots or a JV. */
export function supplyFields(i: SupplyInput): Record<SupplyField, boolean> {
  const unknown = new Set(i.unknownFields);
  const raw: Record<SupplyField, boolean> = {
    locality: has(i.locality, i.micromarketId),
    dealType: has(i.dealType),
    config: has(i.bhkMin, i.bhkMax, i.propertyTypes),
    area: has(i.areaSqftMin, i.areaSqftMax, i.landAreaSqft),
    price: has(i.salePriceMin, i.salePriceMax, i.saleRate, i.rentMin, i.rentMax),
    ownerBroker: has(i.partyType) && i.partyType !== 'Unknown',
    contactName: has(i.contactName),
    availableFrom: has(i.possessionStatus, i.possessionDate),
    furnishing: has(i.furnishing) || i.segment === 'Land' || i.dealType === 'JV',
    photos: i.photoCount > 0,
  };
  for (const k of SUPPLY_CORE) if (unknown.has(k)) raw[k] = true;
  return raw;
}

export interface DemandInput {
  segment: string | null;
  dealTypes: readonly string[];
  localities: readonly string[];
  micromarketIds: readonly string[];
  bhkMin: number | null;
  bhkMax: number | null;
  propertyTypes: readonly string[];
  budgetMin: number | null;
  budgetMax: number | null;
  rentMin: number | null;
  rentMax: number | null;
  areaSqftMin: number | null;
  areaSqftMax: number | null;
  moveInFrom: string | null;
  moveInBy: string | null;
  moveInText: string | null;
  buyerType: string | null;
  decisionMaker: string | null;
  financing: string | null;
  personName: string | null;
  hasContact: boolean;
  unknownFields: readonly string[];
}

export function demandFields(i: DemandInput): Record<DemandField, boolean> {
  const unknown = new Set(i.unknownFields);
  const raw: Record<DemandField, boolean> = {
    segmentDeal: has(i.segment) && i.dealTypes.length > 0,
    localities: has(i.localities, i.micromarketIds),
    config: has(i.bhkMin, i.bhkMax, i.propertyTypes),
    budget: has(i.budgetMin, i.budgetMax, i.rentMin, i.rentMax),
    area: has(i.areaSqftMin, i.areaSqftMax),
    moveIn: has(i.moveInFrom, i.moveInBy, i.moveInText),
    buyerType: has(i.buyerType),
    decisionMaker: has(i.decisionMaker),
    financing: has(i.financing),
    nameContact: has(i.personName) && i.hasContact,
  };
  for (const k of DEMAND_CORE) if (unknown.has(k)) raw[k] = true;
  return raw;
}

export const scoreOf = (fields: Record<string, boolean>): number => Object.values(fields).filter(Boolean).length;

const LABEL: Record<string, string> = {
  locality: 'locality',
  dealType: 'deal type',
  config: 'config',
  area: 'area',
  price: 'price',
  segmentDeal: 'segment and deal type',
  localities: 'locality',
  budget: 'budget',
};

/** §14.4: the first missing field that keeps the record out of matching, or null when it can be matched. */
export function supplyMatchGap(f: Record<SupplyField, boolean>, i: Pick<SupplyInput, 'unknownFields'>): string | null {
  // "Unknown, owner will not say" fills the score but never makes a record matchable.
  const real = (k: SupplyField) => f[k] && !i.unknownFields.includes(k);
  for (const k of ['locality', 'dealType'] as const) if (!real(k)) return `Add ${LABEL[k]} to match`;
  if (!real('config') && !real('area')) return 'Add config or area to match';
  if (!real('price')) return 'Add price to match';
  return null;
}

export function demandMatchGap(f: Record<DemandField, boolean>, i: Pick<DemandInput, 'unknownFields'>): string | null {
  const real = (k: DemandField) => f[k] && !i.unknownFields.includes(k);
  for (const k of ['segmentDeal', 'localities', 'budget'] as const) if (!real(k)) return `Add ${LABEL[k]} to match`;
  return null;
}

/** Keeps only known core field keys, once each (the "Unknown, owner will not say" marks a client sends). */
export function coreMarks(values: readonly unknown[], core: readonly string[]): string[] {
  return [...new Set(values.filter((v): v is string => typeof v === 'string' && core.includes(v)))];
}
