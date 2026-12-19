/** Browser-side client for `/api/v1/admin/customers`, through the typed api-client. */
import { createApiClient, type ApiClient, type components } from '@storeforge/api-client';
import { toResult, type ApiResult, type Page, type StaffMe } from '../catalog/api';

export type CustomerSummary = components['schemas']['CustomerSummary'];
export type CustomerDetail = components['schemas']['CustomerDetail'];
export type CustomerOrder = components['schemas']['CustomerOrder'];

/** What the screens use. Tests pass a fake with the same shape. */
export interface CustomersApi {
  me(): Promise<ApiResult<StaffMe>>;
  list(q?: string, cursor?: string): Promise<ApiResult<Page<CustomerSummary>>>;
  get(id: string): Promise<ApiResult<CustomerDetail>>;
  orders(id: string, cursor?: string): Promise<ApiResult<Page<CustomerOrder>>>;
}

export function createCustomersApi(client: ApiClient): CustomersApi {
  return {
    me: () => toResult(() => client.GET('/api/v1/admin/me')) as Promise<ApiResult<StaffMe>>,
    list: (q, cursor) =>
      toResult(() =>
        client.GET('/api/v1/admin/customers', {
          params: { query: { ...(q ? { q } : {}), ...(cursor ? { cursor } : {}) } },
        }),
      ),
    get: (id) =>
      toResult(() => client.GET('/api/v1/admin/customers/{id}', { params: { path: { id } } })),
    orders: (id, cursor) =>
      toResult(() =>
        client.GET('/api/v1/admin/customers/{id}/orders', {
          params: { path: { id }, query: cursor ? { cursor } : {} },
        }),
      ),
  };
}

let browserApi: CustomersApi | undefined;

export function browserCustomersApi(): CustomersApi {
  browserApi ??= createCustomersApi(
    createApiClient({
      baseUrl: globalThis.window?.location.origin ?? '',
      fetch: (request) => globalThis.fetch(request),
    }),
  );
  return browserApi;
}
