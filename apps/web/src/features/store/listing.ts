/**
 * The listing state kept in the URL of category and search pages, and its translation to API
 * queries. Prices are in rupees in the URL (what the shopper typed) and in paisa at the API.
 */
export const SORTS = [
  { value: '-publishedAt', label: 'Newest' },
  { value: 'recommended', label: 'Recommended for you' },
  { value: 'price', label: 'Price: low to high' },
  { value: '-price', label: 'Price: high to low' },
  { value: '-rating', label: 'Top rated' },
  { value: 'title', label: 'Name' },
] as const;
export type SortValue = (typeof SORTS)[number]['value'];

export interface ListingSearch {
  q?: string | undefined;
  sort?: SortValue | undefined;
  min?: number | undefined;
  max?: number | undefined;
  inStock?: boolean | undefined;
  brand?: string[] | undefined;
  onSale?: boolean | undefined;
  /** Subcategory slugs. */
  category?: string[] | undefined;
  /** `Name:Value` entries. */
  option?: string[] | undefined;
  cursor?: string | undefined;
  /** Category pages are numbered; absent is the first. */
  page?: number | undefined;
}

const price = (v: unknown): number | undefined => {
  const n = typeof v === 'string' && v.trim() !== '' ? Number(v) : v;
  return typeof n === 'number' && Number.isFinite(n) && n >= 0 && n <= 1e12 ? n : undefined;
};

/** Reads URL search params leniently: anything unusable is dropped. */
export function parseListingSearch(raw: Record<string, unknown>): ListingSearch {
  const list = Array.isArray(raw.option) ? raw.option : raw.option ? [raw.option] : [];
  const option = list
    .filter((o): o is string => typeof o === 'string' && /^[^:]+:.+$/.test(o) && o.length <= 121)
    .slice(0, 20);
  const brands = Array.isArray(raw.brand) ? raw.brand : raw.brand ? [raw.brand] : [];
  const brand = brands
    .filter((b): b is string => typeof b === 'string' && b.length > 0 && b.length <= 60)
    .slice(0, 20);
  const slugs = Array.isArray(raw.category) ? raw.category : raw.category ? [raw.category] : [];
  const category = slugs
    .filter((c): c is string => typeof c === 'string' && /^[a-z0-9-]{1,100}$/.test(c))
    .slice(0, 20);
  const q = typeof raw.q === 'number' ? String(raw.q) : raw.q;
  const out: ListingSearch = {
    q: typeof q === 'string' && q.trim() ? q.trim().slice(0, 100) : undefined,
    // The default order is left out of the URL: newest on a category, best match in a search.
    sort: SORTS.find((s) => s.value === raw.sort && (q || s.value !== '-publishedAt'))?.value,
    min: price(raw.min),
    max: price(raw.max),
    inStock: raw.inStock === true || raw.inStock === 'true' || raw.inStock === 1 ? true : undefined,
    option: option.length > 0 ? option : undefined,
    brand: brand.length > 0 ? brand : undefined,
    onSale: raw.onSale === true || raw.onSale === 'true' || raw.onSale === 1 ? true : undefined,
    category: category.length > 0 ? category : undefined,
    page:
      Number.isInteger(Number(raw.page)) && Number(raw.page) > 1 && Number(raw.page) <= 1000
        ? Number(raw.page)
        : undefined,
    cursor:
      typeof raw.cursor === 'string' && /^[A-Za-z0-9_-]{1,512}$/.test(raw.cursor)
        ? raw.cursor
        : undefined,
  };
  return Object.fromEntries(Object.entries(out).filter(([, v]) => v !== undefined));
}

function base(s: ListingSearch): URLSearchParams {
  const p = new URLSearchParams();
  if (s.sort) p.set('sort', s.sort);
  if (s.cursor) p.set('cursor', s.cursor);
  return p;
}

export function searchQuery(s: ListingSearch): string {
  const p = new URLSearchParams(categoryQuery(s));
  if (s.q) p.set('q', s.q);
  return p.toString();
}

export function categoryQuery(s: ListingSearch): string {
  const p = base(s);
  if (s.page) p.set('page', String(s.page));
  if (s.min !== undefined) p.set('minPrice', String(Math.round(s.min * 100)));
  if (s.max !== undefined) p.set('maxPrice', String(Math.round(s.max * 100)));
  if (s.inStock) p.set('inStock', 'true');
  if (s.onSale) p.set('onSale', 'true');
  for (const c of s.category ?? []) p.append('category', c);
  for (const b of s.brand ?? []) p.append('brand', b);
  for (const o of s.option ?? []) p.append('option', o);
  return p.toString();
}

export const filterCount = (s: ListingSearch): number =>
  (s.option?.length ?? 0) +
  (s.brand?.length ?? 0) +
  (s.inStock ? 1 : 0) +
  (s.onSale ? 1 : 0) +
  (s.category?.length ?? 0) +
  (s.min !== undefined || s.max !== undefined ? 1 : 0);
