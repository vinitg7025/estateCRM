// CR-014 step 3 (brief §15.3 P4 to P6): repost verdicts. Pure domain.
import { describe, expect, it } from 'vitest';
import { repostVerdict, textSimilarity } from '../src/domain/repost.js';

const base = { localityNorm: 'khar west', micromarketId: null, bhkMin: 2, bhkMax: 2, propertyTypes: ['Apartment'], areaSqft: 800, price: 30_000_000, projectNorm: 'sea breeze', rawText: '2BHK Khar West Sea Breeze 800 carpet 3 Cr call now' };

describe('repost rule', () => {
  it('P4: same place and config, area within 3% and price within 5% is a repost', () => {
    expect(repostVerdict({ ...base, areaSqft: 815, price: 31_000_000 }, base)).toBe('repost');
  });
  it('P6: the same broker with a different area or price is a different unit', () => {
    expect(repostVerdict({ ...base, areaSqft: 950 }, base)).toBe('different');
    expect(repostVerdict({ ...base, price: 40_000_000 }, base)).toBe('different');
    expect(repostVerdict({ ...base, bhkMin: 3, bhkMax: 3 }, base)).toBe('different');
    expect(repostVerdict({ ...base, localityNorm: 'bandra west' }, base)).toBe('different');
  });
  it('P5: with a number missing, the same project and a 90% similar text is a repost; otherwise Review', () => {
    expect(repostVerdict({ ...base, price: null }, base)).toBe('repost');
    expect(repostVerdict({ ...base, price: null, rawText: 'Spacious flat, owner wants quick deal' }, base)).toBe('possible_duplicate');
    expect(repostVerdict({ ...base, price: null, projectNorm: null }, base)).toBe('possible_duplicate');
  });
  it('text similarity ignores case and punctuation', () => {
    expect(textSimilarity('2BHK, Khar West!', '2bhk khar west')).toBe(1);
    expect(textSimilarity('a b c', null)).toBe(0);
  });
});
