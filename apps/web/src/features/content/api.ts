/** Browser client for the text pages endpoints. */
import { createApiClient, type ApiClient, type components } from '@storeforge/api-client';
import { createContext, useContext, useMemo } from 'react';
import { toResult, type ApiResult, type StaffMe } from '../catalog/api';

export type AdminStorePage = components['schemas']['AdminStorePage'];
export type StorePageUpdate = components['schemas']['StorePageUpdate'];
export type StorePageSlug = AdminStorePage['slug'];

export interface PagesApi {
  me(): Promise<ApiResult<StaffMe>>;
  getPage(slug: StorePageSlug): Promise<ApiResult<AdminStorePage>>;
  savePage(
    slug: StorePageSlug,
    body: StorePageUpdate,
    etag: string,
  ): Promise<ApiResult<AdminStorePage>>;
}

export function createPagesApi(client: ApiClient): PagesApi {
  return {
    me: () => toResult(() => client.GET('/api/v1/admin/me')) as Promise<ApiResult<StaffMe>>,
    getPage: (slug) =>
      toResult(() => client.GET('/api/v1/admin/pages/{slug}', { params: { path: { slug } } })),
    savePage: (slug, body, etag) =>
      toResult(() =>
        client.PUT('/api/v1/admin/pages/{slug}', {
          params: { path: { slug }, header: { 'If-Match': etag } },
          body,
        }),
      ),
  };
}

/** Lets tests hand the screen a fake API. */
export const PagesApiContext = createContext<PagesApi | null>(null);

export function usePagesApi(): PagesApi {
  const injected = useContext(PagesApiContext);
  return useMemo(
    () =>
      injected ??
      createPagesApi(
        createApiClient({
          baseUrl: globalThis.window?.location.origin ?? '',
          fetch: (request) => globalThis.fetch(request),
        }),
      ),
    [injected],
  );
}
