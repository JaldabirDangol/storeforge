/** Browser client for online payments, refunds and the provider settings. */
import { createApiClient, type ApiClient, type components } from '@storeforge/api-client';
import { toResult, type ApiResult, type Page } from '../catalog/api';

type Schemas = components['schemas'];
export type Attempt = Schemas['AdminPaymentAttempt'];
export type OrderPaymentsData = Schemas['AdminOrderPayments'];
export type ProviderSettings = Schemas['PaymentSettings'];
export type OnlineMethod = Attempt['provider'];

export interface PaymentsApi {
  list(query: { status?: Attempt['status']; cursor?: string }): Promise<ApiResult<Page<Attempt>>>;
  check(attemptId: string): Promise<ApiResult<Attempt>>;
  resolve(attemptId: string, note: string): Promise<ApiResult<Attempt>>;
  ofOrder(orderId: string): Promise<ApiResult<OrderPaymentsData>>;
  refund(orderId: string, amount: number, key: string): Promise<ApiResult<OrderPaymentsData>>;
  send(
    orderId: string,
    refundId: string,
    mobile: string,
    key: string,
  ): Promise<ApiResult<OrderPaymentsData>>;
  settings(): Promise<ApiResult<ProviderSettings>>;
  saveSettings(enabled: OnlineMethod[]): Promise<ApiResult<ProviderSettings>>;
}

export function createPaymentsApi(client: ApiClient): PaymentsApi {
  return {
    list: (query) => toResult(() => client.GET('/api/v1/admin/payments', { params: { query } })),
    check: (attemptId) =>
      toResult(() =>
        client.POST('/api/v1/admin/payments/{attemptId}/check', {
          params: { path: { attemptId } },
        }),
      ),
    resolve: (attemptId, note) =>
      toResult(() =>
        client.POST('/api/v1/admin/payments/{attemptId}/resolve', {
          params: { path: { attemptId } },
          body: { note },
        }),
      ),
    ofOrder: (id) =>
      toResult(() =>
        client.GET('/api/v1/admin/orders/{id}/payments', { params: { path: { id } } }),
      ),
    refund: (id, amount, key) =>
      toResult(() =>
        client.POST('/api/v1/admin/orders/{id}/refunds', {
          params: { path: { id }, header: { 'Idempotency-Key': key } },
          body: { amount },
        }),
      ),
    send: (id, refundId, mobile, key) =>
      toResult(() =>
        client.POST('/api/v1/admin/orders/{id}/refunds/{refundId}/send', {
          params: { path: { id, refundId }, header: { 'Idempotency-Key': key } },
          body: mobile ? { mobile } : {},
        }),
      ),
    settings: () => toResult(() => client.GET('/api/v1/admin/settings/payments')),
    saveSettings: (enabled) =>
      toResult(() => client.PUT('/api/v1/admin/settings/payments', { body: { enabled } })),
  };
}

let browser: PaymentsApi | undefined;

export function browserPaymentsApi(): PaymentsApi {
  browser ??= createPaymentsApi(
    createApiClient({
      baseUrl: globalThis.window?.location.origin ?? '',
      fetch: (request) => globalThis.fetch(request),
    }),
  );
  return browser;
}
