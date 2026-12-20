import { useEffect } from 'react';
import { track } from './activity';
import type { ListingSearch } from './listing';

/** Brands and options the shopper narrows a list to; price and stock say little about taste. */
export function useFilterActivity({ brand, option }: ListingSearch): void {
  const chosen = JSON.stringify({ brands: brand ?? [], options: option ?? [] });
  useEffect(() => {
    const { brands, options } = JSON.parse(chosen) as { brands: string[]; options: string[] };
    if (brands.length + options.length > 0) track({ type: 'filter', brands, options });
  }, [chosen]);
}
