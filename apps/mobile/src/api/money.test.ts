// The same cases as packages/ui/src/lib/money.test.ts: the app and the web show the same text.
import { formatMoney } from './money';

const npr = (amount: number | bigint) => formatMoney({ amount, currency: 'NPR' });

describe('formatMoney', () => {
  it('formats zero', () => {
    expect(npr(0)).toBe('Rs 0');
  });

  it('uses lakh grouping for NPR', () => {
    expect(npr(12_500_000)).toBe('Rs 1,25,000');
    expect(npr(48_235_000)).toBe('Rs 4,82,350');
    expect(npr(320_000)).toBe('Rs 3,200');
    expect(npr(125_000)).toBe('Rs 1,250');
    expect(npr(99_900)).toBe('Rs 999');
  });

  it('shows paisa only when present', () => {
    expect(npr(125_050)).toBe('Rs 1,250.50');
    expect(npr(1)).toBe('Rs 0.01');
    expect(npr(99)).toBe('Rs 0.99');
    expect(npr(100)).toBe('Rs 1');
  });

  it('formats large numbers in crore without losing precision', () => {
    expect(npr(1_000_000_000)).toBe('Rs 1,00,00,000');
    expect(npr(Number.MAX_SAFE_INTEGER)).toBe('Rs 9,00,71,99,25,47,409.91');
    expect(npr(123_456_789_012_345_678_901n)).toBe('Rs 12,34,56,78,90,12,34,56,789.01');
  });

  it('puts a true minus sign before negative amounts', () => {
    expect(npr(-320_000)).toBe('\u2212Rs 3,200');
    expect(npr(-50)).toBe('\u2212Rs 0.50');
  });

  it('can group the western way', () => {
    expect(formatMoney({ amount: 12_500_000, currency: 'NPR' }, 'western')).toBe('Rs 125,000');
  });

  it('formats other currencies with their own minor units', () => {
    expect(formatMoney({ amount: 123_456, currency: 'USD' }, 'western')).toBe('$1,234.56');
    expect(formatMoney({ amount: 100_000, currency: 'USD' }, 'western')).toBe('$1,000');
    expect(formatMoney({ amount: 1_500, currency: 'JPY' }, 'western')).toBe('¥1,500');
    expect(formatMoney({ amount: -250, currency: 'INR' })).toBe('\u2212₹2.50');
  });

  it('rejects fractional amounts and bad currency codes', () => {
    expect(() => npr(10.5)).toThrow(RangeError);
    expect(() => npr(Number.NaN)).toThrow(RangeError);
    expect(() => formatMoney({ amount: 1, currency: 'npr' })).toThrow(RangeError);
  });
});
