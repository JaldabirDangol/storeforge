/** Browser-side client for `/api/v1/admin/orders`, through the typed api-client. */
import { createApiClient, type ApiClient, type components } from '@storeforge/api-client';
import { toResult, type ApiResult, type Page, type StaffMe } from '../catalog/api';

export type AdminOrder = components['schemas']['AdminOrder'];
export type AdminOrderSummary = components['schemas']['AdminOrderSummary'];
export type Shipment = components['schemas']['ShipmentDetails'];
export type OrderInvoice = components['schemas']['OrderInvoice'];

export interface OrderListParams {
  q?: string;
  fulfillment?: 'to_ship' | 'out_for_delivery' | 'delivered';
  status?: AdminOrder['status'];
  paymentMethod?: AdminOrder['payment']['method'];
  paymentStatus?: AdminOrder['payment']['status'];
  from?: string;
  to?: string;
  cursor?: string;
}

export type OrderAction =
  | { type: 'confirm' | 'deliver' | 'cancel' }
  | { type: 'ship' | 'tracking'; shipment: Shipment }
  | { type: 'pay'; reference?: string }
  | { type: 'refund'; reference?: string }
  /** Refuses further orders from this order's phone number and email. */
  | { type: 'block'; phone: string; email: string }
  | { type: 'note'; note: string };

export type BulkOrderAction = 'confirm' | 'ship' | 'deliver' | 'cancel';
export type BulkOrderResult = components['schemas']['BulkOrderResult'];

/** What the screens use. Tests pass a fake with the same shape. */
export interface OrdersApi {
  me(): Promise<ApiResult<StaffMe>>;
  list(params: OrderListParams): Promise<ApiResult<Page<AdminOrderSummary>>>;
  get(id: string): Promise<ApiResult<AdminOrder>>;
  act(id: string, action: OrderAction): Promise<ApiResult<AdminOrder>>;
  bulk(orderIds: string[], action: BulkOrderAction): Promise<ApiResult<BulkOrderResult>>;
}

/** What the printable invoice page uses. Tests pass a fake with the same shape. */
export interface InvoiceApi {
  invoice(id: string): Promise<ApiResult<OrderInvoice>>;
}

/** Sentences for the codes only these screens can get; the rest come from the catalog's list. */
const MESSAGES: Record<string, string> = {
  NO_ACTIVE_BUSINESS: 'Choose a business before managing orders.',
  INVALID_ORDER_STATE: 'The order changed in the meantime. Check its current state.',
  REFERENCE_REQUIRED: 'Enter the reference number of the bank transfer.',
};

async function result<T>(run: Parameters<typeof toResult<T>>[0]): Promise<ApiResult<T>> {
  const r = await toResult(run);
  return r.ok ? r : { ...r, message: MESSAGES[r.code] ?? r.message };
}

export function createOrdersApi(client: ApiClient): OrdersApi {
  return {
    me: () => result(() => client.GET('/api/v1/admin/me')) as Promise<ApiResult<StaffMe>>,
    list: (query) => result(() => client.GET('/api/v1/admin/orders', { params: { query } })),
    get: (id) =>
      result(() => client.GET('/api/v1/admin/orders/{id}', { params: { path: { id } } })),
    bulk: (orderIds, action) =>
      action === 'cancel'
        ? result(() => client.POST('/api/v1/admin/bulk/orders/cancel', { body: { orderIds } }))
        : result(() =>
            client.POST('/api/v1/admin/bulk/orders/status', { body: { orderIds, action } }),
          ),
    act: (id, action) => {
      const params = { path: { id } };
      switch (action.type) {
        case 'confirm':
          return result(() => client.POST('/api/v1/admin/orders/{id}/confirm', { params }));
        case 'deliver':
          return result(() => client.POST('/api/v1/admin/orders/{id}/deliver', { params }));
        case 'cancel':
          return result(() =>
            client.POST('/api/v1/admin/orders/{id}/cancel', { params, body: {} }),
          );
        case 'ship':
          return result(() =>
            client.POST('/api/v1/admin/orders/{id}/ship', { params, body: action.shipment }),
          );
        case 'tracking':
          return result(() =>
            client.PATCH('/api/v1/admin/orders/{id}/fulfillment', {
              params,
              body: action.shipment,
            }),
          );
        case 'pay':
          return result(() =>
            client.POST('/api/v1/admin/orders/{id}/payment/confirm', {
              params,
              body: action.reference ? { reference: action.reference } : {},
            }),
          );
        case 'refund':
          return result(() =>
            client.POST('/api/v1/admin/orders/{id}/refund/paid', {
              params,
              body: action.reference ? { reference: action.reference } : {},
            }),
          );
        case 'block':
          return (async () => {
            for (const body of [
              { kind: 'phone', value: action.phone },
              { kind: 'email', value: action.email },
            ] as const) {
              const blocked = await result(() =>
                client.POST('/api/v1/admin/blocked-contacts', { body }),
              );
              if (!blocked.ok) return blocked;
            }
            return result(() => client.GET('/api/v1/admin/orders/{id}', { params }));
          })();
        case 'note':
          return result(() =>
            client.POST('/api/v1/admin/orders/{id}/notes', {
              params,
              body: { note: action.note },
            }),
          );
      }
    },
  };
}

export function createInvoiceApi(client: ApiClient): InvoiceApi {
  return {
    invoice: (id) =>
      result(() => client.GET('/api/v1/admin/orders/{id}/invoice', { params: { path: { id } } })),
  };
}

let browserApi: OrdersApi | undefined;
let browserInvoice: InvoiceApi | undefined;

export function browserInvoiceApi(): InvoiceApi {
  browserInvoice ??= createInvoiceApi(
    createApiClient({
      baseUrl: globalThis.window?.location.origin ?? '',
      fetch: (request) => globalThis.fetch(request),
    }),
  );
  return browserInvoice;
}

export function browserOrdersApi(): OrdersApi {
  browserApi ??= createOrdersApi(
    createApiClient({
      baseUrl: globalThis.window?.location.origin ?? '',
      fetch: (request) => globalThis.fetch(request),
    }),
  );
  return browserApi;
}
