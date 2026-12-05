// CR-014 step 3 (brief §14): completeness score, bands, marks and ready to match. Pure domain.
import { describe, expect, it } from 'vitest';
import { bandOf, coreMarks, demandFields, demandMatchGap, scoreOf, SUPPLY_CORE, supplyFields, supplyMatchGap } from '../src/domain/completeness.js';

const supply = {
  locality: 'Khar West', micromarketId: null, dealType: 'Sale', segment: 'Residential', bhkMin: 2, bhkMax: 2, propertyTypes: ['Apartment'],
  areaSqftMin: 800, areaSqftMax: null, landAreaSqft: null, salePriceMin: 30_000_000, salePriceMax: null, saleRate: null, rentMin: null, rentMax: null,
  partyType: null, contactName: null, possessionStatus: null, possessionDate: null, furnishing: null, photoCount: 0, unknownFields: [] as string[],
};
const demand = {
  segment: 'Residential', dealTypes: ['Sale'], localities: ['Bandra West'], micromarketIds: [], bhkMin: 3, bhkMax: 3, propertyTypes: [],
  budgetMin: null, budgetMax: 50_000_000, rentMin: null, rentMax: null, areaSqftMin: null, areaSqftMax: null, moveInFrom: null, moveInBy: null,
  moveInText: null, buyerType: null, decisionMaker: null, financing: null, personName: 'A', hasContact: true, unknownFields: [] as string[],
};

describe('completeness score', () => {
  it('T43: a supply with locality, deal type, config, area and price scores 5 of 10, amber', () => {
    const s = scoreOf(supplyFields(supply));
    expect(s).toBe(5);
    expect(bandOf(s)).toBe('Getting there');
  });

  it('a field marked Unknown counts as filled but never makes a record matchable', () => {
    const marked = { ...supply, salePriceMin: null, unknownFields: ['price', 'photos'] };
    const f = supplyFields(marked);
    expect(scoreOf(f)).toBe(6);
    expect(supplyMatchGap(f, marked)).toBe('Add price to match');
  });

  it('furnishing does not apply to land; rent counts as the price', () => {
    const land = { ...supply, segment: 'Land', salePriceMin: null, rentMin: 90_000 };
    const f = supplyFields(land);
    expect(f.furnishing).toBe(true);
    expect(f.price).toBe(true);
  });

  it('bands: 0 to 4 Needs a call, 5 to 7 Getting there, 8 to 10 Complete', () => {
    expect([4, 5, 7, 8, 10].map(bandOf)).toEqual(['Needs a call', 'Getting there', 'Getting there', 'Complete', 'Complete']);
  });

  it('demand: name and contact, budget and localities; a demand without budget is not matched', () => {
    expect(scoreOf(demandFields(demand))).toBe(5);
    const noBudget = { ...demand, budgetMax: null };
    expect(demandMatchGap(demandFields(noBudget), noBudget)).toBe('Add budget to match');
    expect(demandMatchGap(demandFields(demand), demand)).toBeNull();
  });

  it('keeps only known core keys in the marks', () => {
    expect(coreMarks(['price', 'price', 'nonsense', 3], SUPPLY_CORE)).toEqual(['price']);
  });
});
