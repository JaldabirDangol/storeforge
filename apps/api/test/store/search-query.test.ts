import { describe, expect, it } from 'vitest';
import { parseShopperQuery } from '../../src/modules/storefront/search-query.js';

describe('price phrases in a search', () => {
  it.each([
    ['smartphone under r30k', 'smartphone', undefined, 3_000_000],
    ['smartphone under Rs. 30,000', 'smartphone', undefined, 3_000_000],
    ['under 30k smartphone', 'smartphone', undefined, 3_000_000],
    ['shawl below रु 1500', 'shawl', undefined, 150_000],
    ['sofa above 1.5 lakh', 'sofa', 15_000_000, undefined],
    ['shoes between 2000 and 5k', 'shoes', 200_000, 500_000],
    ['bag over 500 under 900', 'bag', 50_000, 90_000],
    ['under rs 50', '', undefined, 5_000],
  ])('%s', (query, text, minPrice, maxPrice) => {
    const parsed = parseShopperQuery(query);
    expect([parsed.text, parsed.minPrice, parsed.maxPrice]).toEqual([text, minPrice, maxPrice]);
  });

  it.each(['toys under 5', 'iphone 15', 'thunder 500', 'under armour', 'case for 30kg'])(
    'leaves "%s" as words',
    (query) => {
      expect(parseShopperQuery(query)).toEqual({ text: query });
    },
  );
});
