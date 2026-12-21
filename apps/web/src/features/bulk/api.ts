/** Browser client for low stock, CSV import, bulk changes and reports, through the api-client. */
import { createApiClient, type ApiClient, type components } from '@storeforge/api-client';
import { useMemo } from 'react';
import { toResult, type ApiResult, type Page, type StaffMe } from '../catalog/api';

type Schemas = components['schemas'];
export type LowStockList = Schemas['LowStockList'];
export type StockAlertSettings = Schemas['StockAlertSettings'];
export type ProductImportResult = Schemas['ProductImportResult'];
export type BulkVariantRow = Schemas['BulkVariantRow'];
export type BulkPriceUpdate = Schemas['BulkPriceUpdate'];
export type BulkPriceResult = Schemas['BulkPriceResult'];
export type BulkStockUpdate = Schemas['BulkStockUpdate'];
export type BulkStockResult = Schemas['BulkStockResult'];
export type SalesReport = Schemas['SalesReport'];

/** What the screens use. Tests pass a fake with the same shape. */
export interface BulkApi {
  me(): Promise<ApiResult<StaffMe>>;
  lowStock(): Promise<ApiResult<LowStockList>>;
  alertSettings(): Promise<ApiResult<StockAlertSettings>>;
  saveAlertSettings(body: StockAlertSettings): Promise<ApiResult<StockAlertSettings>>;
  importProducts(csv: string, dryRun: boolean): Promise<ApiResult<ProductImportResult>>;
  variants(query: { q?: string; cursor?: string }): Promise<ApiResult<Page<BulkVariantRow>>>;
  changePrices(body: BulkPriceUpdate): Promise<ApiResult<BulkPriceResult>>;
  changeStock(body: BulkStockUpdate): Promise<ApiResult<BulkStockResult>>;
  salesReport(query: { from?: string; to?: string }): Promise<ApiResult<SalesReport>>;
}

export function createBulkApi(client: ApiClient): BulkApi {
  return {
    me: () => toResult(() => client.GET('/api/v1/admin/me')) as Promise<ApiResult<StaffMe>>,
    lowStock: () => toResult(() => client.GET('/api/v1/admin/inventory/low-stock')),
    alertSettings: () => toResult(() => client.GET('/api/v1/admin/inventory/alert-settings')),
    saveAlertSettings: (body) =>
      toResult(() => client.PUT('/api/v1/admin/inventory/alert-settings', { body })),
    importProducts: (csv, dryRun) =>
      toResult(() => client.POST('/api/v1/admin/bulk/products/import', { body: { csv, dryRun } })),
    variants: (query) =>
      toResult(() => client.GET('/api/v1/admin/bulk/variants', { params: { query } })),
    changePrices: (body) => toResult(() => client.POST('/api/v1/admin/bulk/prices', { body })),
    changeStock: (body) => toResult(() => client.POST('/api/v1/admin/bulk/stock', { body })),
    salesReport: (query) =>
      toResult(() => client.GET('/api/v1/admin/reports/sales', { params: { query } })),
  };
}

let browserApi: BulkApi | undefined;

export function useBulkApi(injected?: BulkApi): BulkApi {
  return useMemo(() => {
    if (injected) return injected;
    browserApi ??= createBulkApi(
      createApiClient({
        baseUrl: globalThis.window?.location.origin ?? '',
        fetch: (request) => globalThis.fetch(request),
      }),
    );
    return browserApi;
  }, [injected]);
}
