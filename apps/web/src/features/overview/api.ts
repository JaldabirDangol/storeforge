/** Browser-side client for the overview's key figures, through the typed api-client. */
import { createApiClient, type ApiClient, type components } from '@storeforge/api-client';
import { toResult, type ApiResult } from '../catalog/api';

export type SalesOverview = components['schemas']['SalesOverview'];
export type RefundsOwed = components['schemas']['RefundsOwed'];
export type SalesPeriod = components['schemas']['SalesPeriod'];

/** What the overview uses. Tests pass a fake with the same shape. */
export interface OverviewApi {
  sales(): Promise<ApiResult<SalesOverview>>;
  refundsOwed(): Promise<ApiResult<RefundsOwed>>;
}

export function createOverviewApi(client: ApiClient): OverviewApi {
  return {
    sales: () => toResult(() => client.GET('/api/v1/admin/overview/sales')),
    refundsOwed: () => toResult(() => client.GET('/api/v1/admin/overview/refunds-owed')),
  };
}

let browserApi: OverviewApi | undefined;

export function browserOverviewApi(): OverviewApi {
  browserApi ??= createOverviewApi(
    createApiClient({
      baseUrl: globalThis.window?.location.origin ?? '',
      fetch: (request) => globalThis.fetch(request),
    }),
  );
  return browserApi;
}
