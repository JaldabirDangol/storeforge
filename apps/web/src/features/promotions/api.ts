/** Browser-side client for `/api/v1/admin/promotions`, through the typed api-client. */
import { createApiClient, type ApiClient, type components } from '@storeforge/api-client';
import { toResult, type ApiResult, type Page, type StaffMe } from '../catalog/api';

export type Promotion = components['schemas']['Promotion'];
export type PromotionInput = components['schemas']['PromotionInput'];

export interface PromotionsApi {
  me(): Promise<ApiResult<StaffMe>>;
  list(cursor?: string): Promise<ApiResult<Page<Promotion>>>;
  create(body: PromotionInput): Promise<ApiResult<Promotion>>;
  update(id: string, body: PromotionInput): Promise<ApiResult<Promotion>>;
  remove(id: string): Promise<ApiResult<null>>;
}

const MESSAGES: Record<string, string> = {
  NO_ACTIVE_BUSINESS: 'Choose a business before managing offers.',
  PROMOTION_IN_USE: 'Orders have used this offer. Switch it off instead of deleting it.',
  INVALID_PROMOTION: 'Check the dates and amounts, then try again.',
  TOO_MANY_PROMOTIONS: 'Switch off or delete an offer before adding another.',
};

async function result<T>(run: Parameters<typeof toResult<T>>[0]): Promise<ApiResult<T>> {
  const r = await toResult(run);
  return r.ok ? r : { ...r, message: MESSAGES[r.code] ?? r.message };
}

export function createPromotionsApi(client: ApiClient): PromotionsApi {
  return {
    me: () => result(() => client.GET('/api/v1/admin/me')) as Promise<ApiResult<StaffMe>>,
    list: (cursor) =>
      result(() =>
        client.GET('/api/v1/admin/promotions', {
          params: { query: cursor ? { cursor } : {} },
        }),
      ),
    create: (body) => result(() => client.POST('/api/v1/admin/promotions', { body })),
    update: (id, body) =>
      result(() => client.PUT('/api/v1/admin/promotions/{id}', { params: { path: { id } }, body })),
    remove: async (id) => {
      const r = await result(() =>
        client.DELETE('/api/v1/admin/promotions/{id}', { params: { path: { id } } }),
      );
      return r.ok ? { ok: true, data: null, etag: null } : r;
    },
  };
}

let browserApi: PromotionsApi | undefined;

export function browserPromotionsApi(): PromotionsApi {
  browserApi ??= createPromotionsApi(
    createApiClient({
      baseUrl: globalThis.window?.location.origin ?? '',
      fetch: (request) => globalThis.fetch(request),
    }),
  );
  return browserApi;
}
