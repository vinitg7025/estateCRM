// CR-014 step 5 (brief §8.2 block 4, T38, S5-1): the call note reader. Pure rules, no model.
import { describe, expect, it } from 'vitest';
import { formatInr, nextMonthStart, parseCallNote } from '../../src/domain/call-note.js';

const TODAY = '2026-12-04';
const offer = (text: string, dealType: string | null = 'Sale') => parseCallNote(text, { subjectType: 'offer', dealType, today: TODAY });
const demand = (text: string) => parseCallNote(text, { subjectType: 'demand', dealType: 'Sale', today: TODAY });
const get = (fields: ReturnType<typeof offer>, key: string) => fields.find((f) => f.key === key)?.value;
const keys = (fields: ReturnType<typeof offer>) => fields.map((f) => f.key).sort();

describe('T38: the brief sentence', () => {
  it('fills price, available from and parking, and nothing else', () => {
    const r = offer('owner wants 3.2 cr, vacant, available from Jan, one parking');
    expect(get(r, 'salePriceInr')).toBe(32_000_000);
    expect(r.find((f) => f.key === 'salePriceInr')?.display).toBe('3.2 Cr');
    expect(get(r, 'availableFrom')).toBe('2027-01-01');
    expect(r.find((f) => f.key === 'availableFrom')?.display).toBe('January 2027');
    expect(get(r, 'parking')).toBe(1);
    expect(keys(r)).toEqual(['availableFrom', 'parking', 'salePriceInr']);
  });
});

describe('prices', () => {
  it.each([
    ['asking 85 lakh', 8_500_000],
    ['wants 4.65cr', 46_500_000],
    ['99 lacs final', 9_900_000],
    ['55cr', 550_000_000],
    ['price is 1.25 crore', 12_500_000],
  ])('sale: %s', (text, v) => expect(get(offer(text), 'salePriceInr')).toBe(v));

  it('a lease deal reads the amount as monthly rent, and a deposit on its own clause', () => {
    const r = offer('2.75L per month, deposit 10 lakh', 'Lease');
    expect(get(r, 'rentMonthlyInr')).toBe(275_000);
    expect(get(r, 'depositInr')).toBe(1_000_000);
    expect(get(r, 'salePriceInr')).toBeUndefined();
  });
  it('an explicit rent on a sale record is still rent', () => expect(get(offer('rent 95K per month'), 'rentMonthlyInr')).toBe(95_000));
  it('a demand: one amount is the maximum, two are min and max', () => {
    expect(get(demand('budget up to 8 cr'), 'budgetInrMax')).toBe(80_000_000);
    const r = demand('budget 5 to 6.5 cr');
    expect(get(r, 'budgetInrMin')).toBe(50_000_000);
    expect(get(r, 'budgetInrMax')).toBe(65_000_000);
  });
  it('a bare number without a unit is not a price', () => expect(offer('called him 3 times')).toEqual([]));
});

describe('timing', () => {
  it.each([
    ['available from Jan', '2027-01-01'],
    ['available from March 2027', '2027-03-01'],
    ['possession in december', '2026-12-01'],
    ['can shift by feb', '2027-02-01'],
    ['available from Aug', '2027-08-01'],
  ])('%s', (text, date) => expect(get(offer(text), 'availableFrom')).toBe(date));
  it.each(['ready to move', 'available immediately', 'available now', 'immediate possession'])('%s → ready now', (t) => expect(get(offer(t), 'readyNow')).toBe(true));
  it('a demand uses move in by', () => {
    const r = demand('wants to move in by April');
    expect(get(r, 'moveInBy')).toBe('2027-04-01');
    expect(get(r, 'availableFrom')).toBeUndefined();
  });
  it('nextMonthStart: this year for a later month, next year for an earlier one, an explicit year wins', () => {
    expect(nextMonthStart(11, null, TODAY)).toBe('2026-12-01');
    expect(nextMonthStart(0, null, TODAY)).toBe('2027-01-01');
    expect(nextMonthStart(5, 2028, TODAY)).toBe('2028-06-01');
  });
});

describe('the other fields', () => {
  it.each([
    ['two parking', 2],
    ['1 car parking', 1],
    ['parking for 3', 3],
    ['no parking', 0],
  ])('parking: %s', (t, n) => expect(get(offer(t), 'parking')).toBe(n));
  it('floor and total floors', () => {
    expect(get(offer('on the 12th floor'), 'floor')).toBe(12);
    const r = offer('floor 7 of 24 floors');
    expect(get(r, 'floor')).toBe(7);
    expect(get(r, 'totalFloors')).toBe(24);
  });
  it.each([
    ['fully furnished', 'Fully furnished'],
    ['semi furnished', 'Semi furnished'],
    ['unfurnished', 'Unfurnished'],
  ])('furnishing: %s', (t, v) => expect(get(offer(t), 'furnishing')).toBe(v));
  it('negotiable, and not negotiable', () => {
    expect(get(offer('slightly negotiable'), 'negotiable')).toBe(true);
    expect(get(offer('fixed price'), 'negotiable')).toBe(false);
  });
  it('area in sq ft, sq m and acres', () => {
    expect(get(offer('1200 sq ft carpet'), 'areaSqft')).toBe(1200);
    expect(get(offer('110 sqm'), 'areaSqft')).toBe(1184);
    expect(get(offer('2 acres land'), 'areaSqft')).toBe(87_120);
  });
  it('bhk', () => expect(get(offer('it is a 2.5 bhk'), 'bhk')).toBe(2.5));
  it('owner or broker only when said about the person', () => {
    expect(get(offer('he is a broker'), 'ownerBroker')).toBe('Broker');
    expect(get(offer('direct owner, no broker'), 'ownerBroker')).toBe('Owner');
    expect(get(offer('owner wants 3 cr'), 'ownerBroker')).toBeUndefined();
  });
});

describe('guards', () => {
  it('words it cannot place give no fields', () => expect(offer('call back after lunch, sounded busy')).toEqual([]));
  it('keeps the first value of a field', () => expect(get(offer('wants 3 cr, maybe 2.8 cr'), 'salePriceInr')).toBe(30_000_000));
  it('every proposal names the words it came from', () => {
    for (const f of offer('wants 3.2 cr, one parking, fully furnished, ready to move, 12th floor')) expect(f.matched.length).toBeGreaterThan(0);
  });
  it('formatInr', () => {
    expect(formatInr(32_000_000)).toBe('3.2 Cr');
    expect(formatInr(8_500_000)).toBe('85 L');
    expect(formatInr(95_000)).toBe('95,000');
  });
});
