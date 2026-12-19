/**
 * The storefront page data (roadmap task 19), read from the public store API during the server
 * render and on client navigations. Like storefront.ts, the shopper's host travels as
 * X-Forwarded-Host and the API decides which store (if any) it is. Response shapes are the
 * contracts the API parses its own output with; only types are imported, so no schema code
 * reaches the browser.
 */
import type {
  StoreCategoryPage,
  StoreHome,
  StoreProduct,
  StoreSearchPage,
} from '@storeforge/contracts';
import { createServerFn } from '@tanstack/react-start';
import { getRequestHost } from '@tanstack/react-start/server';
import { categoryQuery, searchQuery, type ListingSearch } from '../features/store/listing';
import { apiBaseUrl, buildApiRequest } from './api';

export type PageResult<T> =
  { status: 'ok'; data: T } | { status: 'not-found' } | { status: 'unavailable' };

/** GETs `/api/v1/store{path}` for the store of `host`. Server only. */
export async function storeGet<T>(path: string, host: string | undefined): Promise<PageResult<T>> {
  const headers = new Headers();
  if (host) headers.set('x-forwarded-host', host);
  try {
    const res = await fetch(
      buildApiRequest(`/api/v1/store${path}`, { baseUrl: apiBaseUrl(), init: { headers } }),
    );
    // 422: a slug or filter the API refuses is a page that does not exist.
    if (res.status === 404 || res.status === 422) return { status: 'not-found' };
    if (!res.ok) return { status: 'unavailable' };
    return { status: 'ok', data: (await res.json()) as T };
  } catch (error) {
    console.error('store pages: API unreachable', { error: String(error) });
    return { status: 'unavailable' };
  }
}

const get = <T>(path: string) => storeGet<T>(path, getRequestHost());

export const getHome = createServerFn({ method: 'GET' }).handler(() => get<StoreHome>('/home'));

export const getCategoryPage = createServerFn({ method: 'GET' })
  .validator((input: { slug: string; search: ListingSearch }) => input)
  .handler(({ data }) =>
    get<StoreCategoryPage>(
      `/categories/${encodeURIComponent(data.slug)}?${categoryQuery(data.search)}`,
    ),
  );

export const getSearchPage = createServerFn({ method: 'GET' })
  .validator((input: ListingSearch) => input)
  .handler(({ data }) => get<StoreSearchPage>(`/search?${searchQuery(data)}`));

export const getProduct = createServerFn({ method: 'GET' })
  .validator((input: { slug: string }) => input)
  .handler(({ data }) => get<StoreProduct>(`/products/${encodeURIComponent(data.slug)}`));
