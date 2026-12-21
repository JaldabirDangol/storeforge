/** Browser client for the search report and synonym endpoints. */
import { createApiClient, type ApiClient, type components } from '@storeforge/api-client';
import { createContext, useContext, useMemo } from 'react';
import { toResult, type ApiResult, type StaffMe } from '../catalog/api';

export type SearchReport = components['schemas']['SearchReport'];
export type SynonymList = components['schemas']['SynonymList'];
export type Synonym = components['schemas']['Synonym'];

export interface SearchApi {
  me(): Promise<ApiResult<StaffMe>>;
  report(days: number): Promise<ApiResult<SearchReport>>;
  synonyms(): Promise<ApiResult<SynonymList>>;
  addSynonym(terms: string[]): Promise<ApiResult<Synonym>>;
  removeSynonym(id: string): Promise<ApiResult<unknown>>;
}

export function createSearchApi(client: ApiClient): SearchApi {
  return {
    me: () => toResult(() => client.GET('/api/v1/admin/me')) as Promise<ApiResult<StaffMe>>,
    report: (days) =>
      toResult(() => client.GET('/api/v1/admin/search/report', { params: { query: { days } } })),
    synonyms: () => toResult(() => client.GET('/api/v1/admin/search/synonyms')),
    addSynonym: (terms) =>
      toResult(() => client.POST('/api/v1/admin/search/synonyms', { body: { terms } })),
    removeSynonym: (id) =>
      toResult(() =>
        client.DELETE('/api/v1/admin/search/synonyms/{id}', { params: { path: { id } } }),
      ),
  };
}

/** Lets tests hand the screen a fake API. */
export const SearchApiContext = createContext<SearchApi | null>(null);

export function useSearchApi(): SearchApi {
  const injected = useContext(SearchApiContext);
  return useMemo(
    () =>
      injected ??
      createSearchApi(
        createApiClient({
          baseUrl: globalThis.window?.location.origin ?? '',
          fetch: (request) => globalThis.fetch(request),
        }),
      ),
    [injected],
  );
}
