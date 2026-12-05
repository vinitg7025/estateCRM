// CR-014 step 2: brief §15.1 side rules, §15.5 localities, §15.8 prices and areas, §13.2 Other opportunities.
import { describe, expect, it } from 'vitest';
import { cleanLocality, enrichRow, sideByRule } from '../../src/domain/enrich.js';
import { parseAreaText, parsePriceText } from '../../src/domain/price.js';

describe('parsePriceText (brief §15.8)', () => {
  it.each([
    ['6.85 Cr', 68_500_000, null],
    ['6.85 crore', 68_500_000, null],
    ['99 lacs', 9_900_000, null],
    ['99 L', 9_900_000, null],
    ['5to10cr', 50_000_000, 100_000_000],
    ['5to10cr 12to15 26to30cr', 50_000_000, 100_000_000],
  ])('%s → %d', (t, min, max) => expect(parsePriceText(t)).toMatchObject({ min, max }));
  it('T18/T19 Nego → Negotiable', () => {
    expect(parsePriceText('6.05 cr Nego')).toMatchObject({ min: 60_500_000, negotiable: true });
    expect(parsePriceText('35Lakh Nego')).toMatchObject({ min: 3_500_000, negotiable: true });
  });
  it('T20 95K OBO on a rent → 95,000 per month, Negotiable', () =>
    expect(parsePriceText('95K OBO', { rent: true })).toMatchObject({ min: 95_000, monthly: true, negotiable: true }));
  it('T21 starting @1.2 cr onwards → minimum + Starting price', () =>
    expect(parsePriceText('starting @1.2 cr onwards')).toMatchObject({ min: 12_000_000, starting: true }));
  it('T22 "Rs 5" cut off → blank, truncated', () => expect(parsePriceText('Rs 5')).toMatchObject({ min: null, truncated: true }));
  it('T23 @22,000 per sq.ft → rate', () => expect(parsePriceText('@22,000 per sq.ft')).toMatchObject({ ratePsf: 22_000, min: null }));
  it('~1.40 cr → number and uncertain', () => expect(parsePriceText('~1.40 cr')).toMatchObject({ min: 14_000_000, uncertain: true }));
  it('Rs. 2.75L rent → 275,000 per month', () => expect(parsePriceText('Rs. 2.75L', { rent: true })).toMatchObject({ min: 275_000, monthly: true }));
});

describe('parseAreaText', () => {
  it('units and basis', () => {
    expect(parseAreaText('1,266 sq ft ca')).toEqual({ min: 1266, max: null, basis: 'Carpet' });
    expect(parseAreaText('280 to 2000 sft')).toEqual({ min: 280, max: 2000, basis: null });
    expect(parseAreaText('500 sq yd')).toMatchObject({ min: 4500 });
    expect(parseAreaText('2 acres')).toMatchObject({ min: 87_120 });
    expect(parseAreaText('1 gunta')).toMatchObject({ min: 1089 });
  });
});

describe('side rules (brief §15.1, T6/T7)', () => {
  it('demand words win; supply words or a Sale/Lease deal → Supply; else Unsure', () => {
    expect(sideByRule('WANTED URGENTLY 2/3/4 BHK Duplex', [], false)).toBe('Demand');
    expect(sideByRule('LAND REQUIRED 1 to 2 Acres', ['Lease'], false)).toBe('Demand');
    expect(sideByRule('Marine Drive sea facing 3 BHK', ['Sale'], false)).toBe('Supply');
    expect(sideByRule('2 BHK on rent Khar', [], false)).toBe('Supply');
    expect(sideByRule('Call 98xxxx', [], false)).toBeNull();
    expect(sideByRule(null, [], true)).toBe('Demand');
  });
});

describe('localities (brief §15.5, T25)', () => {
  it.each([
    ['Andheri (W)', 'Andheri West'],
    ['Andheri-West', 'Andheri West'],
    ['Andheri W', 'Andheri West'],
    ['Bandra (West)', 'Bandra West'],
    ['Khar (W)', 'Khar West'],
    ['Parla East', 'Vile Parle East'],
    ['Some Nagar', 'Some Nagar'],
  ])('%s → %s', (a, b) => expect(cleanLocality(a)).toBe(b));
});

describe('enrichRow', () => {
  const row = (cols: Record<string, string>, f: Record<string, unknown> = {}) => {
    const fields: Record<string, unknown> = { side: null, recordScope: 'Property', dealTypes: [], locality: null, phones: [], ...f };
    enrichRow(fields, { strict: false, fileSide: false, fileSideDefaulted: false, get: (n) => cols[n] ?? null });
    return fields;
  };
  it('Mumbai alone → Unclear + flag; several localities kept, first primary', () => {
    expect(row({}, { locality: 'Mumbai' })).toMatchObject({ locality: 'Unclear', flags: ['location_unclear'] });
    expect(row({}, { locality: 'Bandra W / Khar W / Santacruz W' })).toMatchObject({ locality: 'Bandra West', localities: ['Bandra West', 'Khar West', 'Santacruz West'] });
  });
  it('JV, Equity and business rows are Other opportunities; low confidence flagged; tags from text', () => {
    expect(row({ deal_type: 'Sale|JV' })).toMatchObject({ otherOpportunity: true, flags: ['deal_conflict'] });
    expect(row({ extraction_confidence: '0.6', raw_text: 'Tenanted office, auction' })).toMatchObject({ otherOpportunity: false, flags: ['low_confidence'], tags: expect.arrayContaining(['Auction', 'Tenanted']) });
  });
  it('a strict row keeps the file side only when not defaulted', () => {
    const f: Record<string, unknown> = { side: 'Supply', recordScope: 'Property', dealTypes: ['Sale'], phones: [] };
    enrichRow(f, { strict: true, fileSide: true, fileSideDefaulted: true, get: () => null });
    expect(f['sideSource']).toBeNull();
    const g: Record<string, unknown> = { side: 'Demand', recordScope: 'Property', dealTypes: ['Sale'], phones: [] };
    enrichRow(g, { strict: true, fileSide: true, fileSideDefaulted: false, get: () => null });
    expect(g['sideSource']).toBe('File');
  });
  it('fills a blank sale price and negotiable from price_text', () =>
    expect(row({ price_text: '6.05 cr Nego' }, { dealTypes: ['Sale'], salePriceInrMin: null, salePriceInrMax: null })).toMatchObject({ salePriceInrMin: 60_500_000, priceNegotiable: true }));
});

describe('flags from ad text and extractor notes (T17, T22)', () => {
  it('flags a short phone and a truncated price mentioned only in the notes', async () => {
    const { enrichRow } = await import('../../src/domain/enrich.js');
    const get = (m: Record<string, string>) => (k: string) => m[k] ?? null;
    const f1: Record<string, unknown> = { phones: [], side: 'Supply', recordScope: 'Property', dealTypes: ['Sale'] };
    enrichRow(f1, { get: get({ raw_text: '2BHK for sale, call broker 9191741' }), strict: true, fileSide: true, fileSideDefaulted: false } as never);
    const f2: Record<string, unknown> = { phones: [], side: 'Supply', recordScope: 'Property', dealTypes: ['Sale'] };
    enrichRow(f2, { get: get({ raw_text: '3BHK Rs 5', extractor_notes: 'Price appears truncated in the scan' }), strict: true, fileSide: true, fileSideDefaulted: false } as never);

    expect(JSON.stringify(f1)).toContain('phone_incomplete');
    expect(JSON.stringify(f2)).toContain('price_truncated');
  });
});
