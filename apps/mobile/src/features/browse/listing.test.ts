import {
  appliedFilters,
  filterCount,
  listingQuery,
  parsePriceInput,
  priceInputText,
  sortOptionValues,
  sortsFor,
} from './listing';

describe('listing state', () => {
  it('builds the API query from the filters, leaving out what is not set', () => {
    expect(listingQuery({ filters: {} })).toEqual({});
    expect(
      listingQuery({
        sort: '-price',
        filters: {
          minPrice: 50_000,
          inStock: true,
          brand: ['Himal', 'Himal'],
          option: ['Size:M'],
          category: [],
        },
      }),
    ).toEqual({
      sort: '-price',
      minPrice: 50_000,
      inStock: 'true',
      brand: ['Himal'],
      option: ['Size:M'],
    });
  });

  it('counts a price range once', () => {
    expect(filterCount({ minPrice: 100, maxPrice: 200, onSale: true, option: ['A:b'] })).toBe(3);
    expect(filterCount({})).toBe(0);
  });

  it('turns typed prices into minor units and back', () => {
    expect(parsePriceInput('1,250', 'NPR')).toBe(125_000);
    expect(parsePriceInput('12.5', 'NPR')).toBe(1250);
    expect(parsePriceInput('abc', 'NPR')).toBeUndefined();
    expect(parsePriceInput('', 'NPR')).toBeUndefined();
    expect(parsePriceInput('500', 'JPY')).toBe(500);
    expect(priceInputText(125_000, 'NPR')).toBe('1250');
    expect(priceInputText(undefined, 'NPR')).toBe('');
  });

  it('names the filters in use and what remains without each', () => {
    const chips = appliedFilters(
      { inStock: true, option: ['Size:M'], minPrice: 50_000 },
      undefined,
      'NPR',
    );
    expect(chips.map((c) => c.label)).toEqual(['In stock', 'Size: M', 'From Rs 500']);
    expect(chips[1]!.without).toEqual({ inStock: true, minPrice: 50_000 });
  });

  it('offers "Recommended for you" only to a signed-in shopper, and best match in search', () => {
    expect(sortsFor('category', false).map((s) => s.value)).not.toContain('recommended');
    expect(sortsFor('category', true).map((s) => s.value)).toContain('recommended');
    expect(sortsFor('search', false)[0]!.value).toBe('relevance');
  });

  it('orders sizes from small to large', () => {
    expect(sortOptionValues('Size', ['XL', 'S', 'M'])).toEqual(['S', 'M', 'XL']);
    expect(sortOptionValues('Colour', ['Red', 'Blue'])).toEqual(['Red', 'Blue']);
  });
});
