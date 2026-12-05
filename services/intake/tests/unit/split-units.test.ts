// CR-014 step 3 (brief §15.2): splitting one ad into units, sibling price units and broker adverts. Pure domain.
import { describe, expect, it } from 'vitest';
import { isBrokerAdvert, splitUnits, unitFromSiblings } from '../../src/domain/split-units.js';

describe('splitUnits', () => {
  it('T9 style: a list of configs with their own area and price becomes one unit each', () => {
    const r = splitUnits('Sea facing 3BHK 1405 carpet 6.30 Cr and 4BHK 1731 carpet 7.77 Cr', { rent: false });
    expect(r).toEqual({ kind: 'split', units: [
      { bhk: 3, locality: null, areaSqft: 1405, priceMin: 63_000_000, priceMax: null },
      { bhk: 4, locality: null, areaSqft: 1731, priceMin: 77_700_000, priceMax: null },
    ] });
  });
  it('T10 style: different localities with their own price', () => {
    const r = splitUnits('3BHK Bandra W 4.75 Cr, Khar W 4.75 Cr, Santacruz W 6 Cr', { rent: false });
    expect(r.kind).toBe('split');
    if (r.kind === 'split') expect(r.units.map((u) => [u.locality, u.priceMin])).toEqual([['Bandra West', 47_500_000], ['Khar West', 47_500_000], ['Santacruz West', 60_000_000]]);
  });
  it('T11 style: units with area and price at one place', () => {
    const r = splitUnits('Prabhadevi: 2300 carpet 20 Cr; 2700 carpet 27 Cr; 1850 carpet 20 Cr', { rent: false });
    expect(r.kind === 'split' && r.units.map((u) => u.areaSqft)).toEqual([2300, 2700, 1850]);
  });
  it('a rate per sq ft over a range stays one offer; a config list without prices is not split', () => {
    expect(splitUnits('280 to 2000 sq ft @ 22,000 per sq ft', { rent: false }).kind).toBe('none');
    expect(splitUnits('1 to 5 BHK flats and offices, Hiranandani Powai', { rent: false }).kind).toBe('none');
    expect(splitUnits('2BHK 1.2 Cr and 3BHK available, call', { rent: false }).kind).toBe('several_units');
  });
  it('the same unit twice is not two units', () => {
    expect(splitUnits('2BHK 1.2 Cr; 2BHK 1.2 Cr', { rent: false }).kind).toBe('none');
  });
});

describe('siblings and broker adverts', () => {
  it('T12: "12to15" takes Cr from its sibling rows', () => {
    expect(unitFromSiblings('12to15', ['5to10cr', '26to30cr'])).toBe('12to15 cr');
    expect(unitFromSiblings('12to15 cr', ['5to10cr'])).toBeNull();
    expect(unitFromSiblings('12to15', ['5 cr', '50 lakh'])).toBeNull();
  });
  it('T13: a config range with no price and no area is a broker advert', () => {
    expect(isBrokerAdvert({ bhkMin: 1, bhkMax: 5, propertyTypes: ['Apartment', 'Office'], hasPrice: false, hasArea: false })).toBe(true);
    expect(isBrokerAdvert({ bhkMin: 2, bhkMax: 2, propertyTypes: ['Apartment'], hasPrice: false, hasArea: false })).toBe(false);
    expect(isBrokerAdvert({ bhkMin: 1, bhkMax: 5, propertyTypes: [], hasPrice: true, hasArea: false })).toBe(false);
  });
});

describe('expandUnits (batch rows for records)', () => {
  it('turns a split ad into one row per unit under the ad as parent, and leaves other rows alone', async () => {
    const { expandUnits } = await import('../../src/adapters/http/internal.js');
    const row = { externalRef: 'ad1', contentHash: 'h', dealTypes: ['Sale'], bhkMin: null, rawText: 'x' } as never;
    const units = [
      { bhk: 3, locality: null, areaSqft: 1405, priceMin: 63_000_000, priceMax: null },
      { bhk: 4, locality: null, areaSqft: 1731, priceMin: 77_700_000, priceMax: null },
    ];
    const out = expandUnits(row, { normalised: { splits: units } } as never) as unknown as Record<string, unknown>[];
    expect(out.map((r) => [r['externalRef'], r['parentExternalRef'], r['splitIndex'], r['bhkMin'], r['salePriceInrMin']])).toEqual([
      ['ad1~u1', 'ad1', '1 of 2', 3, 63_000_000],
      ['ad1~u2', 'ad1', '2 of 2', 4, 77_700_000],
    ]);
    expect(out[0]!['rawText']).toBe('x');
    expect(expandUnits(row, { normalised: {} } as never)).toEqual([row]);
  });
});
