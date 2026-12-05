// CR-014 step 5 (brief §8.2 to §8.5, T37, T38, T40): the call screen's pure helpers.
import { describe, expect, it } from 'vitest';
import { AREA_UNITS, DEMAND_OUTCOMES, NO_NEXT_DATE, OUTCOMES, applyProposal, areaToSqft, defaultNextCall, formatInrShort, liveScore, nextWorkingDay } from '../../src/ui/record/call-screen';

describe('outcomes (§8.5)', () => {
  it('six buttons, each with its own call outcome', () => {
    expect(OUTCOMES.map((o) => [o.label, o.api])).toEqual([
      ['Confirmed', 'confirmed'],
      ['Price changed', 'price_changed'],
      ['Already sold or rented', 'already_gone'],
      ['No answer', 'no_answer'],
      ['Not interested', 'unwilling'],
      ['Wrong number', 'wrong_number'],
    ]);
  });
  it('a demand takes Confirmed, No answer and Wrong number; sold and Not interested ask for no next call date', () => {
    expect([...DEMAND_OUTCOMES].sort()).toEqual(['confirmed', 'no_answer', 'wrong']);
    expect([...NO_NEXT_DATE].sort()).toEqual(['sold', 'unwilling']);
  });
  it('next call defaults: 14 days for Confirmed and Price changed, the next working day otherwise', () => {
    expect(defaultNextCall('confirmed', '2026-12-04')).toBe('2026-12-18');
    expect(defaultNextCall('price', '2026-12-04')).toBe('2026-12-18');
    expect(defaultNextCall('no_answer', '2026-12-04')).toBe('2026-12-05');
    expect(defaultNextCall('wrong', '2026-12-05')).toBe('2026-12-07'); // Sunday skipped
    expect(nextWorkingDay('2026-12-05')).toBe('2026-12-07');
  });
});

describe('area and price', () => {
  it('converts every unit to square feet', () => {
    expect(areaToSqft(110, 'sqm')).toBe(1184);
    expect(areaToSqft(2, 'acre')).toBe(87_120);
    expect(areaToSqft(500, 'sqyd')).toBe(4_500);
    expect(areaToSqft(2, 'gunta')).toBe(2_178);
    expect(areaToSqft(1_200, undefined)).toBe(1_200);
    expect(AREA_UNITS.map((u) => u.label)).toEqual(['sq ft', 'sq m', 'sq yd', 'acre', 'gunta']);
  });
  it('T37: 55cr is shown as 55 Cr', () => {
    expect(formatInrShort(550_000_000)).toBe('55 Cr');
    expect(formatInrShort(8_500_000)).toBe('85 L');
    expect(formatInrShort(95_000)).toBe('₹95,000');
  });
});

describe('T37: the Complete bar moves before saving', () => {
  const missing = [{ key: 'price', core: 'price' }, { key: 'contactName', core: 'nameContact' }, { key: 'area', core: 'area' }];
  it('a readable price adds one at once; an unreadable one adds nothing', () => {
    expect(liveScore(5, missing, {})).toBe(5);
    expect(liveScore(5, missing, { price: '55cr' })).toBe(6);
    expect(liveScore(5, missing, { price: 'a lot' })).toBe(5);
    expect(liveScore(5, missing, { price: '55cr', contactName: 'Sam', area: '1200' })).toBe(8);
  });
  it('never above 10', () => expect(liveScore(10, missing, { price: '1cr' })).toBe(10));
});

describe('T38: note proposals land on the screen fields', () => {
  const offer = { kind: 'offer' as const, dealType: 'Sale' };
  it('price, available from and parking', () => {
    expect(applyProposal({ key: 'salePriceInr', value: 32_000_000, display: '3.2 Cr', matched: 'owner wants 3.2 cr' }, offer)?.set).toEqual({ price: '32000000' });
    expect(applyProposal({ key: 'availableFrom', value: '2027-01-01', display: 'January 2027', matched: 'available from Jan' }, offer)?.set).toEqual({ availableFrom: '2027-01-01' });
    expect(applyProposal({ key: 'parking', value: 1, display: '1', matched: 'one parking' }, offer)?.set).toEqual({ parking: '1' });
  });
  it('a lease record takes rent, never a sale price; a demand takes a budget and move in', () => {
    expect(applyProposal({ key: 'salePriceInr', value: 1, display: '', matched: '' }, { kind: 'offer', dealType: 'Lease' })).toBeNull();
    expect(applyProposal({ key: 'rentMonthlyInr', value: 275_000, display: '', matched: '' }, { kind: 'offer', dealType: 'Lease' })?.set).toEqual({ price: '275000' });
    const d = { kind: 'demand' as const, dealType: 'Sale' };
    expect(applyProposal({ key: 'budgetInrMax', value: 80_000_000, display: '', matched: '' }, d)?.set).toEqual({ budget: '80000000' });
    expect(applyProposal({ key: 'readyNow', value: true, display: '', matched: '' }, d)?.set).toEqual({ moveIn: 'ready' });
    expect(applyProposal({ key: 'parking', value: 2, display: '', matched: '' }, d)).toBeNull();
  });
  it('area keeps its unit as sq ft; negotiable becomes Yes or No', () => {
    expect(applyProposal({ key: 'areaSqft', value: 1200, display: '', matched: '' }, offer)?.set).toEqual({ area: '1200', areaUnit: 'sqft' });
    expect(applyProposal({ key: 'negotiable', value: false, display: '', matched: '' }, offer)?.set).toEqual({ negotiable: 'No' });
  });
});
