import { ToastProvider, TooltipProvider } from '@storeforge/ui';
import { render } from '@testing-library/react';
import { vi } from 'vitest';
import { TestRouter } from '../../test/test-router';
import type { ApiResult, CatalogApi, Category, Product, ProductSummary, StaffMe } from './api';
import { CatalogApiProvider } from './catalog-context';

export const ok = <T,>(data: T, etag: string | null = null): ApiResult<T> => ({
  ok: true,
  data,
  etag,
});

export function fail(
  status: number,
  code: string,
  message = 'Failed',
  fields: Record<string, string> = {},
): ApiResult<never> {
  return { ok: false, status, code, message, fields };
}

export const ROLES = {
  manager: ['products:read', 'products:write'],
  staff: [],
  readOnly: ['products:read'],
} as const;

export function me(permissions: readonly string[]): StaffMe {
  return {
    role: 'manager',
    permissions: permissions as StaffMe['permissions'],
    business: { id: 'b1', name: 'Himal', slug: 'himal' },
  };
}

type Methods = { [K in keyof CatalogApi]: ReturnType<typeof vi.fn> };

/** A fake API: every method answers "not found" unless the test overrides it. */
export function fakeApi(
  overrides: Partial<CatalogApi> = {},
  permissions: readonly string[] = ROLES.manager,
) {
  const missing = vi.fn(async () => fail(404, 'NOT_FOUND', 'Not found'));
  const base = {
    me: vi.fn(async () => ok(me(permissions))),
    listProducts: vi.fn(async () => ok({ data: [], page: { nextCursor: null, hasMore: false } })),
    listCollections: vi.fn(async () => ok({ items: [] })),
    createCollection: missing,
    updateCollection: missing,
    deleteCollection: missing,
    listCategories: vi.fn(async () => ok({ data: [], page: { nextCursor: null, hasMore: false } })),
    getProduct: missing,
    createProduct: missing,
    updateProduct: missing,
    publishProduct: missing,
    unpublishProduct: missing,
    archiveProduct: missing,
    createVariant: missing,
    updateVariant: missing,
    deleteVariant: missing,
    createOption: missing,
    updateOption: missing,
    uploadImage: missing,
    reorderImages: missing,
    updateImage: missing,
    deleteImage: missing,
    createCategory: missing,
    updateCategory: missing,
    publishCategory: missing,
    unpublishCategory: missing,
    deleteCategory: missing,
  };
  return { ...base, ...overrides } as unknown as CatalogApi & Methods;
}

export function renderScreen(ui: React.ReactNode, api: CatalogApi, path = '/') {
  return render(
    <TestRouter
      path={path}
      ui={
        <TooltipProvider>
          <ToastProvider>
            <CatalogApiProvider api={api}>{ui}</CatalogApiProvider>
          </ToastProvider>
        </TooltipProvider>
      }
    />,
  );
}

export const summary = (over: Partial<ProductSummary> = {}): ProductSummary => ({
  id: '11111111-1111-4111-8111-111111111111',
  title: 'Hemp bag',
  slug: 'hemp-bag',
  status: 'draft',
  variantCount: 2,
  priceFrom: { amount: 125000, currency: 'NPR' },
  priceTo: { amount: 150000, currency: 'NPR' },
  version: 3,
  createdAt: '2026-12-01T10:00:00.000Z',
  updatedAt: '2026-12-02T10:00:00.000Z',
  ...over,
});

export const category = (over: Partial<Category> = {}): Category => ({
  id: '22222222-2222-4222-8222-222222222222',
  name: 'Clothing',
  slug: 'clothing',
  description: null,
  parentId: null,
  position: 0,
  published: true,
  createdAt: '2026-12-01T10:00:00.000Z',
  updatedAt: '2026-12-01T10:00:00.000Z',
  ...over,
});

export function product(over: Partial<Product> = {}): Product {
  const optionId = '33333333-3333-4333-8333-333333333333';
  const mId = '44444444-4444-4444-8444-444444444444';
  return {
    id: '11111111-1111-4111-8111-111111111111',
    title: 'Hemp bag',
    slug: 'hemp-bag',
    description: 'Strong and soft.',
    brand: null,
    status: 'draft',
    seoTitle: null,
    seoDescription: null,
    specifications: [],
    videoUrl: null,
    images: [],
    categoryIds: [],
    options: [
      {
        id: optionId,
        name: 'Size',
        position: 0,
        values: [
          { id: mId, value: 'S', position: 0 },
          { id: '55555555-5555-4555-8555-555555555555', value: 'M', position: 1 },
        ],
      },
    ],
    variants: [
      {
        id: '66666666-6666-4666-8666-666666666666',
        sku: 'BAG-S',
        price: { amount: 125000, currency: 'NPR' },
        compareAtPrice: null,
        costPrice: null,
        position: 0,
        optionValues: [{ optionId, option: 'Size', valueId: mId, value: 'S' }],
        createdAt: '2026-12-01T10:00:00.000Z',
        updatedAt: '2026-12-01T10:00:00.000Z',
      },
      {
        id: '77777777-7777-4777-8777-777777777777',
        sku: null,
        price: { amount: 150000, currency: 'NPR' },
        compareAtPrice: null,
        costPrice: null,
        position: 1,
        optionValues: [
          {
            optionId,
            option: 'Size',
            valueId: '55555555-5555-4555-8555-555555555555',
            value: 'M',
          },
        ],
        createdAt: '2026-12-01T10:00:00.000Z',
        updatedAt: '2026-12-01T10:00:00.000Z',
      },
    ],
    version: 3,
    publishedAt: null,
    archivedAt: null,
    createdAt: '2026-12-01T10:00:00.000Z',
    updatedAt: '2026-12-02T10:00:00.000Z',
    ...over,
  };
}
