/**
 * Browser-side client for the catalog admin endpoints (`/api/v1/admin/...`).
 *
 * Every call goes through the typed `@storeforge/api-client`, which runs in the browser against
 * the dashboard's own origin: the session cookie travels with it and the API applies the same
 * session, tenant and permission checks as for any other request. The web app holds no catalog
 * rules; it only turns responses into one small result type the screens can render.
 */
import {
  createApiClient,
  type ApiClient,
  type components,
  type ProblemDetails,
} from '@storeforge/api-client';
import type { Permission, StaffRole } from '@storeforge/contracts';
import { problemMessage } from './messages';

type Schemas = components['schemas'];
export type Product = Schemas['Product'];
export type ProductSummary = Schemas['ProductSummary'];
export type ProductVariant = Schemas['ProductVariant'];
export type ProductOption = Schemas['ProductOption'];
export type ProductCreate = Schemas['ProductCreate'];
export type ProductUpdate = Schemas['ProductUpdate'];
export type VariantCreate = Schemas['VariantCreate'];
export type VariantUpdate = Schemas['VariantUpdate'];
export type OptionInput = Schemas['ProductOptionInput'];
export type OptionUpdate = Schemas['ProductOptionUpdate'];
export type Category = Schemas['Category'];
export type CategoryCreate = Schemas['CategoryCreate'];
export type CategoryUpdate = Schemas['CategoryUpdate'];
export type ProductStatus = Schemas['ProductStatus'];
export type Price = Schemas['Price'];
export type ProductImage = Schemas['ProductImage'];

export interface StaffMe {
  user?: { id: string };
  role: StaffRole | null;
  permissions: readonly Permission[];
  business: { id: string; name: string; slug: string; currency?: string | null } | null;
}

export interface Page<T> {
  data: T[];
  page: { nextCursor: string | null; hasMore: boolean };
}

export interface ApiFailure {
  ok: false;
  /** HTTP status; 0 when the API could not be reached at all. */
  status: number;
  /** Stable machine code from the problem details, e.g. SLUG_TAKEN, or NETWORK. */
  code: string;
  /** Plain-English sentence for the screen. */
  message: string;
  requestId?: string;
  /** Field-level problems keyed by dotted path (`variants[0].price.amount`). */
  fields: Record<string, string>;
}
export type ApiResult<T> = { ok: true; data: T; etag: string | null } | ApiFailure;

export type Collection = components['schemas']['Collection'];
export type CollectionCreate = components['schemas']['CollectionCreate'];
export type CollectionUpdate = components['schemas']['CollectionUpdate'];

export interface ProductListParams {
  q?: string | undefined;
  status?: ProductStatus | undefined;
  categoryId?: string | undefined;
  sort?: 'createdAt' | '-createdAt' | 'updatedAt' | '-updatedAt' | 'title' | '-title' | undefined;
  cursor?: string | undefined;
  limit?: number | undefined;
}

export interface CategoryListParams {
  q?: string | undefined;
  parentId?: string | undefined;
  published?: 'true' | 'false' | undefined;
  cursor?: string | undefined;
  limit?: number | undefined;
}

/** What the screens use. Tests pass a fake with the same shape. */
export interface CatalogApi {
  me(): Promise<ApiResult<StaffMe>>;
  listCollections(): Promise<ApiResult<{ items: Collection[] }>>;
  createCollection(body: CollectionCreate): Promise<ApiResult<Collection>>;
  updateCollection(id: string, body: CollectionUpdate): Promise<ApiResult<Collection>>;
  deleteCollection(id: string): Promise<ApiResult<null>>;
  listProducts(params: ProductListParams): Promise<ApiResult<Page<ProductSummary>>>;
  getProduct(id: string): Promise<ApiResult<Product>>;
  createProduct(body: ProductCreate): Promise<ApiResult<Product>>;
  updateProduct(id: string, body: ProductUpdate, etag: string): Promise<ApiResult<Product>>;
  publishProduct(id: string, etag: string): Promise<ApiResult<Product>>;
  unpublishProduct(id: string, etag: string): Promise<ApiResult<Product>>;
  archiveProduct(id: string, etag: string): Promise<ApiResult<null>>;
  createVariant(id: string, body: VariantCreate, etag: string): Promise<ApiResult<ProductVariant>>;
  updateVariant(
    id: string,
    variantId: string,
    body: VariantUpdate,
    etag: string,
  ): Promise<ApiResult<ProductVariant>>;
  deleteVariant(id: string, variantId: string, etag: string): Promise<ApiResult<null>>;
  createOption(id: string, body: OptionInput, etag: string): Promise<ApiResult<ProductOption>>;
  updateOption(
    id: string,
    optionId: string,
    body: OptionUpdate,
    etag: string,
  ): Promise<ApiResult<ProductOption>>;
  uploadImage(id: string, file: File, etag: string): Promise<ApiResult<ProductImage>>;
  reorderImages(
    id: string,
    imageIds: string[],
    etag: string,
  ): Promise<ApiResult<{ data: ProductImage[] }>>;
  updateImage(
    id: string,
    imageId: string,
    altText: string,
    etag: string,
  ): Promise<ApiResult<ProductImage>>;
  deleteImage(id: string, imageId: string, etag: string): Promise<ApiResult<null>>;
  listCategories(params: CategoryListParams): Promise<ApiResult<Page<Category>>>;
  createCategory(body: CategoryCreate): Promise<ApiResult<Category>>;
  updateCategory(id: string, body: CategoryUpdate): Promise<ApiResult<Category>>;
  publishCategory(id: string): Promise<ApiResult<Category>>;
  unpublishCategory(id: string): Promise<ApiResult<Category>>;
  deleteCategory(id: string): Promise<ApiResult<null>>;
}

interface RawResult<T> {
  data?: T | undefined;
  error?: unknown;
  response: Response;
}

function isProblem(value: unknown): value is ProblemDetails {
  return typeof value === 'object' && value !== null && 'status' in value && 'code' in value;
}

/** Turns an openapi-fetch result (or a thrown network error) into an ApiResult. */
export async function toResult<T>(run: () => Promise<RawResult<T>>): Promise<ApiResult<T>> {
  let raw: RawResult<T>;
  try {
    raw = await run();
  } catch {
    return {
      ok: false,
      status: 0,
      code: 'NETWORK',
      message: problemMessage('NETWORK', 0),
      fields: {},
    };
  }
  const { response } = raw;
  if (response.ok) {
    return { ok: true, data: raw.data as T, etag: response.headers.get('etag') };
  }
  const problem = isProblem(raw.error) ? raw.error : undefined;
  const code = problem?.code ?? `HTTP_${response.status}`;
  const fields: Record<string, string> = {};
  for (const entry of problem?.errors ?? []) fields[entry.path] = entry.code;
  const requestId = problem?.requestId ?? response.headers.get('x-request-id') ?? undefined;
  return {
    ok: false,
    status: response.status,
    code,
    message: problemMessage(code, response.status),
    ...(requestId ? { requestId } : {}),
    fields,
  };
}

/** The `multipart/form-data` body of an image upload, for openapi-fetch's `bodySerializer`. */
export function fileForm(file: File): () => FormData {
  return () => {
    const form = new FormData();
    form.append('file', file);
    return form;
  };
}

/** `If-Match` wants the quoted ETag; a bare version number from a list row is quoted here. */
export function etagFromVersion(version: number): string {
  return `"${version}"`;
}

export function createCatalogApi(client: ApiClient): CatalogApi {
  const ifMatch = (etag: string) => ({ 'If-Match': etag });
  return {
    me: () => toResult(() => client.GET('/api/v1/admin/me')) as Promise<ApiResult<StaffMe>>,
    listProducts: (params) =>
      toResult(() => client.GET('/api/v1/admin/products', { params: { query: params } })),
    getProduct: (id) =>
      toResult(() => client.GET('/api/v1/admin/products/{id}', { params: { path: { id } } })),
    createProduct: (body) => toResult(() => client.POST('/api/v1/admin/products', { body })),
    updateProduct: (id, body, etag) =>
      toResult(() =>
        client.PATCH('/api/v1/admin/products/{id}', {
          params: { path: { id }, header: ifMatch(etag) },
          body,
        }),
      ),
    publishProduct: (id, etag) =>
      toResult(() =>
        client.POST('/api/v1/admin/products/{id}/publish', {
          params: { path: { id }, header: ifMatch(etag) },
        }),
      ),
    unpublishProduct: (id, etag) =>
      toResult(() =>
        client.POST('/api/v1/admin/products/{id}/unpublish', {
          params: { path: { id }, header: ifMatch(etag) },
        }),
      ),
    archiveProduct: async (id, etag) => {
      const result = await toResult(() =>
        client.DELETE('/api/v1/admin/products/{id}', {
          params: { path: { id }, header: ifMatch(etag) },
        }),
      );
      return result.ok ? { ok: true, data: null, etag: null } : result;
    },
    createVariant: (id, body, etag) =>
      toResult(() =>
        client.POST('/api/v1/admin/products/{id}/variants', {
          params: { path: { id }, header: ifMatch(etag) },
          body,
        }),
      ),
    updateVariant: (id, variantId, body, etag) =>
      toResult(() =>
        client.PATCH('/api/v1/admin/products/{id}/variants/{variantId}', {
          params: { path: { id, variantId }, header: ifMatch(etag) },
          body,
        }),
      ),
    deleteVariant: async (id, variantId, etag) => {
      const result = await toResult(() =>
        client.DELETE('/api/v1/admin/products/{id}/variants/{variantId}', {
          params: { path: { id, variantId }, header: ifMatch(etag) },
        }),
      );
      return result.ok ? { ok: true, data: null, etag: result.etag } : result;
    },
    createOption: (id, body, etag) =>
      toResult(() =>
        client.POST('/api/v1/admin/products/{id}/options', {
          params: { path: { id }, header: ifMatch(etag) },
          body,
        }),
      ),
    updateOption: (id, optionId, body, etag) =>
      toResult(() =>
        client.PATCH('/api/v1/admin/products/{id}/options/{optionId}', {
          params: { path: { id, optionId }, header: ifMatch(etag) },
          body,
        }),
      ),
    uploadImage: (id, file, etag) =>
      toResult(() =>
        client.POST('/api/v1/admin/products/{id}/images', {
          params: { path: { id }, header: ifMatch(etag) },
          body: { file: '' },
          bodySerializer: fileForm(file),
        }),
      ),
    reorderImages: (id, imageIds, etag) =>
      toResult(() =>
        client.PUT('/api/v1/admin/products/{id}/images/order', {
          params: { path: { id }, header: ifMatch(etag) },
          body: { imageIds },
        }),
      ),
    updateImage: (id, imageId, altText, etag) =>
      toResult(() =>
        client.PATCH('/api/v1/admin/products/{id}/images/{imageId}', {
          params: { path: { id, imageId }, header: ifMatch(etag) },
          body: { altText },
        }),
      ),
    deleteImage: async (id, imageId, etag) => {
      const result = await toResult(() =>
        client.DELETE('/api/v1/admin/products/{id}/images/{imageId}', {
          params: { path: { id, imageId }, header: ifMatch(etag) },
        }),
      );
      return result.ok ? { ok: true, data: null, etag: result.etag } : result;
    },
    listCollections: () => toResult(() => client.GET('/api/v1/admin/collections')),
    createCollection: (body) => toResult(() => client.POST('/api/v1/admin/collections', { body })),
    updateCollection: (id, body) =>
      toResult(() =>
        client.PATCH('/api/v1/admin/collections/{id}', { params: { path: { id } }, body }),
      ),
    deleteCollection: async (id) => {
      const result = await toResult(() =>
        client.DELETE('/api/v1/admin/collections/{id}', { params: { path: { id } } }),
      );
      return result.ok ? { ok: true, data: null, etag: null } : result;
    },
    listCategories: (params) =>
      toResult(() => client.GET('/api/v1/admin/categories', { params: { query: params } })),
    createCategory: (body) => toResult(() => client.POST('/api/v1/admin/categories', { body })),
    updateCategory: (id, body) =>
      toResult(() =>
        client.PATCH('/api/v1/admin/categories/{id}', { params: { path: { id } }, body }),
      ),
    publishCategory: (id) =>
      toResult(() =>
        client.POST('/api/v1/admin/categories/{id}/publish', { params: { path: { id } } }),
      ),
    unpublishCategory: (id) =>
      toResult(() =>
        client.POST('/api/v1/admin/categories/{id}/unpublish', { params: { path: { id } } }),
      ),
    deleteCategory: async (id) => {
      const result = await toResult(() =>
        client.DELETE('/api/v1/admin/categories/{id}', { params: { path: { id } } }),
      );
      return result.ok ? { ok: true, data: null, etag: null } : result;
    },
  };
}

let browserApi: CatalogApi | undefined;

/** The shared client for the browser, bound to the page's own origin. */
export function browserCatalogApi(): CatalogApi {
  browserApi ??= createCatalogApi(
    createApiClient({
      baseUrl: globalThis.window?.location.origin ?? '',
      // openapi-fetch captures `fetch` at creation; wrap so the test and browser globals both work.
      fetch: (request) => globalThis.fetch(request),
    }),
  );
  return browserApi;
}
