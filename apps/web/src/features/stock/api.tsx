/** Browser client for `/api/v1/admin/inventory`, in the same result shape as the catalog's. */
import { createApiClient, type ApiClient, type components } from '@storeforge/api-client';
import { createContext, useContext, useMemo, type ReactNode } from 'react';
import { toResult, type ApiResult, type Page, type StaffMe } from '../catalog/api';

type Schemas = components['schemas'];
export type StockItem = Schemas['StockItem'];
export type StockMovement = Schemas['StockMovement'];
export type StockAdjust = Schemas['StockAdjust'];
export type StockAdjustResult = Schemas['StockAdjustResult'];

export interface StockListParams {
  q?: string | undefined;
  productId?: string | undefined;
  cursor?: string | undefined;
  limit?: number | undefined;
}

export interface StockApi {
  me(): Promise<ApiResult<StaffMe>>;
  list(params: StockListParams): Promise<ApiResult<Page<StockItem>>>;
  adjust(variantId: string, body: StockAdjust): Promise<ApiResult<StockAdjustResult>>;
  movements(variantId: string, cursor?: string): Promise<ApiResult<Page<StockMovement>>>;
}

export function createStockApi(client: ApiClient): StockApi {
  return {
    me: () => toResult(() => client.GET('/api/v1/admin/me')) as Promise<ApiResult<StaffMe>>,
    list: (query) => toResult(() => client.GET('/api/v1/admin/inventory', { params: { query } })),
    adjust: (variantId, body) =>
      toResult(() =>
        client.POST('/api/v1/admin/inventory/variants/{variantId}/adjustments', {
          params: { path: { variantId } },
          body,
        }),
      ),
    movements: (variantId, cursor) =>
      toResult(() =>
        client.GET('/api/v1/admin/inventory/variants/{variantId}/movements', {
          params: { path: { variantId }, query: cursor ? { cursor } : {} },
        }),
      ),
  };
}

const StockApiContext = createContext<StockApi | null>(null);

/** Lets tests hand the screen a fake API. */
export function StockApiProvider({ api, children }: { api: StockApi; children: ReactNode }) {
  return <StockApiContext.Provider value={api}>{children}</StockApiContext.Provider>;
}

export function useStockApi(): StockApi {
  const injected = useContext(StockApiContext);
  return useMemo(
    () =>
      injected ??
      createStockApi(
        createApiClient({
          baseUrl: globalThis.window?.location.origin ?? '',
          fetch: (request) => globalThis.fetch(request),
        }),
      ),
    [injected],
  );
}
