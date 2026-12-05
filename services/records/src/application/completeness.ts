// CR-014 step 3: the completeness score and ready-to-match gap of a record, from its fresh view (brief §14).
import { demandFields, demandMatchGap, scoreOf, supplyFields, supplyMatchGap } from '../domain/completeness.js';
import type { DemandView, OfferView } from './queries.js';

export interface Readiness {
  completeness: number;
  /** null when the record can be matched; otherwise e.g. "Add price to match" (§14.4). */
  matchGap: string | null;
}

export function offerReadiness(v: OfferView): Readiness {
  const o = v.offer;
  const p = v.property;
  const input = {
    locality: p.locality,
    micromarketId: p.micromarket_id,
    dealType: o.deal_type,
    segment: p.segment,
    bhkMin: p.bhk_min,
    bhkMax: p.bhk_max,
    propertyTypes: p.property_types,
    areaSqftMin: p.area_sqft_min,
    areaSqftMax: p.area_sqft_max,
    landAreaSqft: p.land_area_sqft,
    salePriceMin: o.sale_price_inr_min,
    salePriceMax: o.sale_price_inr_max,
    saleRate: o.sale_rate_inr,
    rentMin: o.rent_monthly_inr_min,
    rentMax: o.rent_monthly_inr_max,
    partyType: v.partyType,
    contactName: v.contactName,
    possessionStatus: o.possession_status,
    possessionDate: o.possession_date,
    furnishing: o.furnishing,
    photoCount: v.photoIds.length,
    unknownFields: o.unknown_fields ?? [],
  };
  const f = supplyFields(input);
  return { completeness: scoreOf(f), matchGap: supplyMatchGap(f, input) };
}

export function demandReadiness(v: DemandView): Readiness {
  const d = v.demand;
  const input = {
    segment: d.segment,
    dealTypes: d.deal_types,
    localities: d.localities,
    micromarketIds: d.micromarket_ids,
    bhkMin: d.bhk_min,
    bhkMax: d.bhk_max,
    propertyTypes: d.property_types,
    budgetMin: d.budget_inr_min,
    budgetMax: d.budget_inr_max,
    rentMin: d.rent_monthly_inr_min,
    rentMax: d.rent_monthly_inr_max,
    areaSqftMin: d.area_sqft_min,
    areaSqftMax: d.area_sqft_max,
    moveInFrom: d.move_in_from,
    moveInBy: d.move_in_by,
    moveInText: d.move_in_text,
    buyerType: d.buyer_type,
    decisionMaker: d.decision_maker,
    financing: d.financing,
    personName: v.personName,
    hasContact: v.hasContact,
    unknownFields: d.unknown_fields ?? [],
  };
  const f = demandFields(input);
  return { completeness: scoreOf(f), matchGap: demandMatchGap(f, input) };
}
