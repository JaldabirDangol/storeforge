/**
 * The state of a listing (category or search results): the order and the filters, and its
 * translation to the API's query. Mirrors apps/web/src/features/store/listing.ts, but keeps the
 * price filter in minor units (what the API takes), so nothing is converted twice. The app never
 * filters or sorts products itself: every change is a new request.
 */
import { formatMoney, type Price, type StoreCategoryPage } from '@/api';

export type CategorySort =
  '-publishedAt' | 'recommended' | 'price' | '-price' | '-rating' | 'title';
export type SearchSort = CategorySort | 'relevance';
export type SortValue = SearchSort;

export interface SortOption {
  value: SortValue;
  label: string;
  /** Only offered to a signed-in shopper: the order uses their activity. */
  personal?: boolean;
}

const COMMON: SortOption[] = [
  { value: 'recommended', label: 'Recommended for you', personal: true },
  { value: 'price', label: 'Price: low to high' },
  { value: '-price', label: 'Price: high to low' },
  { value: '-rating', label: 'Top rated' },
  { value: 'title', label: 'Name' },
];

/** Category orders; the first is the API's default. */
export const CATEGORY_SORTS: SortOption[] = [{ value: '-publishedAt', label: 'Newest' }, ...COMMON];
/** Search orders; best match first, as the API does by default. */
export const SEARCH_SORTS: SortOption[] = [
  { value: 'relevance', label: 'Best match' },
  { value: '-publishedAt', label: 'Newest' },
  ...COMMON,
];

export function sortsFor(kind: 'category' | 'search', signedIn: boolean): SortOption[] {
  const all = kind === 'search' ? SEARCH_SORTS : CATEGORY_SORTS;
  return all.filter((s) => signedIn || !s.personal);
}

export interface ListingFilters {
  /** Minor units, compared by the API with the product's cheapest price. */
  minPrice?: number | undefined;
  maxPrice?: number | undefined;
  inStock?: boolean | undefined;
  onSale?: boolean | undefined;
  /** Subcategory slugs. */
  category?: string[] | undefined;
  brand?: string[] | undefined;
  /** `Name:Value` entries, as the API takes them. */
  option?: string[] | undefined;
}

export interface ListingState {
  /** Undefined: the API's default order. */
  sort?: SortValue | undefined;
  filters: ListingFilters;
}

export type Facets = StoreCategoryPage['facets'];

export const EMPTY_LISTING: ListingState = { filters: {} };

export const optionKey = (name: string, value: string) => `${name}:${value}`;

/** Drops empty lists and unset values, so equal states have equal query keys. */
export function cleanFilters(filters: ListingFilters): ListingFilters {
  const out: ListingFilters = {};
  if (filters.minPrice !== undefined && Number.isSafeInteger(filters.minPrice)) {
    out.minPrice = filters.minPrice;
  }
  if (filters.maxPrice !== undefined && Number.isSafeInteger(filters.maxPrice)) {
    out.maxPrice = filters.maxPrice;
  }
  if (filters.inStock) out.inStock = true;
  if (filters.onSale) out.onSale = true;
  for (const key of ['category', 'brand', 'option'] as const) {
    const list = filters[key];
    if (list && list.length > 0) out[key] = [...new Set(list)].slice(0, 20);
  }
  return out;
}

/** The query parameters of `GET /store/categories/{slug}` and `GET /store/search`. */
export function listingQuery(state: ListingState) {
  const f = cleanFilters(state.filters);
  return {
    ...(state.sort ? { sort: state.sort } : {}),
    ...(f.minPrice !== undefined ? { minPrice: f.minPrice } : {}),
    ...(f.maxPrice !== undefined ? { maxPrice: f.maxPrice } : {}),
    ...(f.inStock ? { inStock: 'true' as const } : {}),
    ...(f.onSale ? { onSale: 'true' as const } : {}),
    ...(f.category ? { category: f.category } : {}),
    ...(f.brand ? { brand: f.brand } : {}),
    ...(f.option ? { option: f.option } : {}),
  };
}

/** How many filters are in use; a price range counts once. */
export function filterCount(filters: ListingFilters): number {
  const f = cleanFilters(filters);
  return (
    (f.category?.length ?? 0) +
    (f.brand?.length ?? 0) +
    (f.option?.length ?? 0) +
    (f.inStock ? 1 : 0) +
    (f.onSale ? 1 : 0) +
    (f.minPrice !== undefined || f.maxPrice !== undefined ? 1 : 0)
  );
}

export function toggleIn(list: readonly string[] | undefined, value: string): string[] {
  const current = list ?? [];
  return current.includes(value) ? current.filter((v) => v !== value) : [...current, value];
}

/** Currencies whose minor unit is not 1/100 (the same list as src/api/money.ts). */
const ZERO_DIGITS = new Set(['JPY', 'KRW', 'VND', 'CLP', 'ISK', 'UGX', 'XAF', 'XOF']);
const THREE_DIGITS = new Set(['BHD', 'IQD', 'JOD', 'KWD', 'LYD', 'OMR', 'TND']);

/** How many minor units make one major unit: the shopper types prices in rupees, not paisa. */
export function minorScale(currency: string): number {
  if (ZERO_DIGITS.has(currency)) return 1;
  if (THREE_DIGITS.has(currency)) return 1000;
  return 100;
}

/** A typed price ("1,250") in minor units, or undefined when it is not a usable number. */
export function parsePriceInput(text: string, currency: string): number | undefined {
  const cleaned = text.replace(/[,\s]/g, '');
  if (cleaned === '' || !/^\d+(\.\d+)?$/.test(cleaned)) return undefined;
  const minor = Math.round(Number(cleaned) * minorScale(currency));
  return Number.isSafeInteger(minor) ? minor : undefined;
}

/** Minor units back to what the shopper typed, for the field. */
export function priceInputText(minor: number | undefined, currency: string): string {
  if (minor === undefined) return '';
  const scale = minorScale(currency);
  const major = minor / scale;
  return Number.isInteger(major) ? String(major) : major.toFixed(scale === 1000 ? 3 : 2);
}

export interface AppliedFilter {
  key: string;
  label: string;
  /** The filters without this one. */
  without: ListingFilters;
}

/** Every filter in use, named for a chip, with the filters that remain when it is taken off. */
export function appliedFilters(
  filters: ListingFilters,
  facets: Facets | undefined,
  currency: string | undefined,
): AppliedFilter[] {
  const f = cleanFilters(filters);
  const out: AppliedFilter[] = [];
  if (f.inStock)
    out.push({ key: 'inStock', label: 'In stock', without: { ...f, inStock: undefined } });
  if (f.onSale) out.push({ key: 'onSale', label: 'On sale', without: { ...f, onSale: undefined } });
  for (const slug of f.category ?? []) {
    out.push({
      key: `category:${slug}`,
      label: facets?.categories.find((c) => c.slug === slug)?.name ?? slug,
      without: { ...f, category: f.category?.filter((c) => c !== slug) },
    });
  }
  for (const brand of f.brand ?? []) {
    out.push({
      key: `brand:${brand}`,
      label: brand,
      without: { ...f, brand: f.brand?.filter((b) => b !== brand) },
    });
  }
  for (const option of f.option ?? []) {
    out.push({
      key: `option:${option}`,
      label: option.replace(':', ': '),
      without: { ...f, option: f.option?.filter((o) => o !== option) },
    });
  }
  if (f.minPrice !== undefined || f.maxPrice !== undefined) {
    const money = (amount: number) =>
      currency ? formatMoney({ amount, currency }) : String(amount);
    const label =
      f.minPrice === undefined
        ? `Up to ${money(f.maxPrice!)}`
        : f.maxPrice === undefined
          ? `From ${money(f.minPrice)}`
          : `${money(f.minPrice)} – ${money(f.maxPrice)}`;
    out.push({
      key: 'price',
      label,
      without: { ...f, minPrice: undefined, maxPrice: undefined },
    });
  }
  return out.map((a) => ({ ...a, without: cleanFilters(a.without) }));
}

/** Sizes from small to large, numbers by value, anything else as it came (as on the web). */
const SIZES = ['XXS', 'XS', 'S', 'M', 'L', 'XL', 'XXL', '3XL'];
export function sortOptionValues(name: string, values: readonly string[]): string[] {
  if (!/size/i.test(name)) return [...values];
  const rank = (v: string) => {
    const letter = SIZES.indexOf(v.toUpperCase());
    if (letter >= 0) return letter;
    const n = Number.parseFloat(v);
    return Number.isNaN(n) ? Number.MAX_SAFE_INTEGER : SIZES.length + n;
  };
  return [...values].sort((a, b) => rank(a) - rank(b));
}

/** The currency of a listing: the API's price facet, else the first product's price. */
export function listingCurrency(
  facets: Facets | undefined,
  first: { priceFrom: Price } | undefined,
): string | undefined {
  return facets?.price?.min.currency ?? first?.priceFrom.currency;
}
