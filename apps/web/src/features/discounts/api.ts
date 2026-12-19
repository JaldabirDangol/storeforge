/** Browser-side client for `/api/v1/admin/discounts`, through the typed api-client. */
import { createApiClient, type ApiClient, type components } from '@storeforge/api-client';
import { toResult, type ApiResult, type Page, type StaffMe } from '../catalog/api';

export type Discount = components['schemas']['Discount'];
export type DiscountCreate = components['schemas']['DiscountCreate'];
export type DiscountUpdate = components['schemas']['DiscountUpdate'];

/** What the screen uses. Tests pass a fake with the same shape. */
export interface DiscountsApi {
  me(): Promise<ApiResult<StaffMe>>;
  list(cursor?: string): Promise<ApiResult<Page<Discount>>>;
  create(body: DiscountCreate): Promise<ApiResult<Discount>>;
  update(id: string, body: DiscountUpdate): Promise<ApiResult<Discount>>;
  remove(id: string): Promise<ApiResult<null>>;
}

/** Sentences for the codes only this screen can get; the rest come from the catalog's list. */
const MESSAGES: Record<string, string> = {
  NO_ACTIVE_BUSINESS: 'Choose a business before managing discounts.',
  CODE_TAKEN: 'Another discount already uses this code.',
  DISCOUNT_IN_USE: 'Orders have used this code. Disable it instead of deleting it.',
  INVALID_DISCOUNT: 'Some fields need attention. Fix the highlighted fields and try again.',
};

async function result<T>(run: Parameters<typeof toResult<T>>[0]): Promise<ApiResult<T>> {
  const r = await toResult(run);
  return r.ok ? r : { ...r, message: MESSAGES[r.code] ?? r.message };
}

export function createDiscountsApi(client: ApiClient): DiscountsApi {
  return {
    me: () => result(() => client.GET('/api/v1/admin/me')) as Promise<ApiResult<StaffMe>>,
    list: (cursor) =>
      result(() =>
        client.GET('/api/v1/admin/discounts', {
          params: { query: cursor ? { cursor } : {} },
        }),
      ),
    create: (body) => result(() => client.POST('/api/v1/admin/discounts', { body })),
    update: (id, body) =>
      result(() =>
        client.PATCH('/api/v1/admin/discounts/{id}', { params: { path: { id } }, body }),
      ),
    remove: async (id) => {
      const r = await result(() =>
        client.DELETE('/api/v1/admin/discounts/{id}', { params: { path: { id } } }),
      );
      return r.ok ? { ok: true, data: null, etag: null } : r;
    },
  };
}

let browserApi: DiscountsApi | undefined;

export function browserDiscountsApi(): DiscountsApi {
  browserApi ??= createDiscountsApi(
    createApiClient({
      baseUrl: globalThis.window?.location.origin ?? '',
      fetch: (request) => globalThis.fetch(request),
    }),
  );
  return browserApi;
}
