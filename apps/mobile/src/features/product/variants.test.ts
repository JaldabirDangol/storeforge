import { initialVariant, pickVariant, stockText, valueState, type StoreVariant } from './variants';

const v = (
  id: string,
  values: string[],
  inStock: boolean,
  left: number | null = null,
): StoreVariant => ({
  id,
  values,
  price: { amount: 100_000, currency: 'NPR' },
  compareAtPrice: null,
  inStock,
  left,
});

// Colour x Size. Red/M is sold out; Blue/M does not exist.
const variants = [
  v('red-s', ['Red', 'S'], true),
  v('red-m', ['Red', 'M'], false),
  v('blue-s', ['Blue', 'S'], true, 2),
  v('blue-l', ['Blue', 'L'], true),
];

describe('variants', () => {
  it('starts on the first variant in stock', () => {
    expect(initialVariant([v('a', ['x'], false), v('b', ['y'], true)])?.id).toBe('b');
    expect(initialVariant([v('a', ['x'], false)])?.id).toBe('a');
  });

  it('marks values by the variants that exist and are in stock', () => {
    const red = variants[0]!;
    expect(valueState(variants, red, 0, 'Blue')).toBe('available');
    expect(valueState(variants, red, 1, 'M')).toBe('soldOut');
    expect(valueState(variants, red, 1, 'L')).toBe('none');
    const blue = variants[2]!;
    expect(valueState(variants, blue, 1, 'M')).toBe('none');
    expect(valueState(variants, blue, 1, 'L')).toBe('available');
  });

  it('keeps the other choices when it can, and prefers a variant in stock', () => {
    expect(pickVariant(variants, variants[0]!, 0, 'Blue').id).toBe('blue-s');
    expect(pickVariant(variants, variants[2]!, 1, 'L').id).toBe('blue-l');
    // From Blue/L, Red keeps nothing; the one in stock wins over sold-out Red/M.
    expect(pickVariant(variants, variants[3]!, 0, 'Red').id).toBe('red-s');
  });

  it('says what the API said about stock', () => {
    expect(stockText(variants[0]!).text).toBe('In stock');
    expect(stockText(variants[1]!).text).toBe('Sold out');
    expect(stockText(variants[2]!).text).toBe('Only 2 left');
  });
});
