// Brief §8.3 field 5 and T37: Indian price entry saved in rupees.
import { describe, expect, it } from 'vitest';
import { parsePrice } from '../../src/ui/record/parse';
import { priceText } from '../../src/ui/inbox/format';

describe('parsePrice', () => {
  it.each([
    ['4.65cr', 46_500_000, false],
    ['4.65 crore', 46_500_000, false],
    ['55cr', 550_000_000, false],
    ['85L', 8_500_000, false],
    ['85 lakh', 8_500_000, false],
    ['99 lacs', 9_900_000, false],
    ['2.75L/mo', 275_000, true],
    ['95K', 95_000, false],
    ['6,85,00,000', 68_500_000, false],
    ['₹1.2 Cr', 12_000_000, false],
  ])('%s → %d', (t, inr, monthly) => expect(parsePrice(t)).toEqual({ inr, monthly }));
  it.each(['', 'abc', '5 apples', '-3cr'])('rejects %j', (t) => expect(parsePrice(t)).toBeNull());
  it('shows as Cr / L (T37: 55cr → 55 Cr)', () => {
    expect(priceText({ priceKind: 'sale', priceInrMin: 550_000_000, priceInrMax: null })).toBe('55 Cr');
    expect(priceText({ priceKind: 'rent', priceInrMin: 275_000, priceInrMax: null })).toBe('2.75 L per month');
  });
});
