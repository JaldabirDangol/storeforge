/* global jest */
/**
 * Test helpers for the purchase screens (bag, checkout, payment, confirmation): the API mocked at
 * the fetch level, fixtures shaped like the API's answers, and a render inside the app's
 * providers. Not imported by app code.
 */
import { cleanup, render } from '@testing-library/react-native';
import type { QueryClient } from '@tanstack/react-query';
import * as SecureStore from 'expo-secure-store';
import type { ReactElement } from 'react';
import type { Cart, CartLine, CheckoutQuote, StoreOrder } from '@/api';
import { AppProviders } from '@/state/providers';
import { tokens } from '@/state/token-store';
import { guestWishlist } from '@/state/guest-wishlist';
import { testQueryClient } from '../../../test/render';

export interface Call {
  method: string;
  path: string;
  query: URLSearchParams;
  headers: Headers;
  body: unknown;
}

export type Handler = (call: Call) => Response | undefined | Promise<Response | undefined>;

export function json(body: unknown, status = 200, headers: Record<string, string> = {}) {
  return new Response(body === null ? null : JSON.stringify(body), {
    status,
    headers: {
      'Content-Type': status >= 400 ? 'application/problem+json' : 'application/json',
      ...headers,
    },
  });
}

export function problem(status: number, code: string, extra: Record<string, unknown> = {}) {
  return json({ title: code, status, code, requestId: 'req-1', ...extra }, status);
}

export const NPR = (amount: number) => ({ amount, currency: 'NPR' });

export function line(overrides: Partial<CartLine> = {}): CartLine {
  return {
    id: '0d8c7d0e-0000-4000-8000-000000000001',
    variantId: '0d8c7d0e-0000-4000-8000-0000000000a1',
    productTitle: 'Blue cotton kurta',
    variantLabel: 'M / Blue',
    productSlug: 'blue-kurta',
    image: { url: '/api/v1/store/media/k/w320.webp', altText: null, width: 320, height: 400 },
    quantity: 2,
    unitPrice: NPR(120_000),
    compareAtPrice: null,
    lineTotal: NPR(240_000),
    discount: null,
    status: 'ok',
    availableQuantity: null,
    ...overrides,
  };
}

export function cartOf(lines: CartLine[], overrides: Partial<Cart> = {}): Cart {
  const subtotal = lines.reduce((n, l) => n + (l.lineTotal?.amount ?? 0), 0);
  return {
    lines,
    itemCount: lines.reduce((n, l) => n + l.quantity, 0),
    subtotal: NPR(subtotal),
    discounts: [],
    freeShipping: false,
    total: NPR(subtotal),
    readyForCheckout: lines.length > 0 && lines.every((l) => l.status === 'ok'),
    expiresAt: lines.length > 0 ? '2027-01-20T00:00:00.000Z' : null,
    ...overrides,
  };
}

export function quoteOf(overrides: Partial<CheckoutQuote> = {}): CheckoutQuote {
  return {
    lines: [line()],
    readyForCheckout: true,
    subtotal: NPR(240_000),
    deliveryOptions: [],
    delivery: null,
    discount: null,
    discountError: null,
    discounts: [],
    freeShipping: false,
    total: NPR(240_000),
    paymentMethods: ['cod', 'khalti'],
    bankTransferInstructions: null,
    accountEmail: null,
    signedIn: false,
    ...overrides,
  };
}

export function orderOf(overrides: Partial<StoreOrder> = {}): StoreOrder {
  return {
    id: '7a1b2c3d-0000-4000-8000-0000000000f1',
    number: 1042,
    status: 'pending',
    createdAt: '2026-12-21T08:00:00.000Z',
    email: 'sita@example.com',
    name: 'Sita Sharma',
    phone: '9812345678',
    province: 'Bagmati',
    district: 'Kathmandu',
    municipality: 'Kathmandu Metropolitan City',
    street: 'Ward 4, Baluwatar',
    landmark: null,
    lines: [
      {
        productTitle: 'Blue cotton kurta',
        variantLabel: 'M / Blue',
        unitPrice: NPR(120_000),
        quantity: 2,
        lineTotal: NPR(240_000),
      },
    ],
    subtotal: NPR(240_000),
    discount: null,
    discounts: [],
    delivery: { zoneName: 'Kathmandu valley', rateName: 'Standard', price: NPR(15_000) },
    total: NPR(255_000),
    fulfillment: null,
    payment: { method: 'cod', status: 'pending', instructions: null, canPayOnline: false },
    ...overrides,
  };
}

/** Installs a fetch mock; handlers are tried in order, then storefront/cart defaults, then 404. */
export function mockApi(...handlers: Handler[]) {
  const calls: Call[] = [];
  globalThis.fetch = jest.fn(async (input: RequestInfo | URL) => {
    const request = input as Request;
    const url = new URL(request.url);
    const text = request.method === 'GET' ? '' : await request.text();
    const call: Call = {
      method: request.method,
      path: url.pathname,
      query: url.searchParams,
      headers: request.headers,
      body: text ? (JSON.parse(text) as unknown) : null,
    };
    calls.push(call);
    for (const handler of handlers) {
      const response = await handler(call);
      if (response) return response;
    }
    if (call.path === '/api/v1/store/storefront') {
      return json({ name: 'Himal', theme: null, contact: { phone: null, email: null } });
    }
    return problem(404, 'NOT_FOUND');
  }) as typeof fetch;
  return calls;
}

let client: QueryClient | null = null;

export function resetPurchaseTest() {
  // The secure-store fake keeps values between tests: a session saved by one would sign in the next.
  (SecureStore as unknown as { __store: Map<string, string> }).__store.clear();
  tokens.resetForTests();
  guestWishlist.resetForTests();
}

export async function renderInApp(ui: ReactElement) {
  client = testQueryClient();
  const result = await render(
    <AppProviders
      queryClient={client}
      initialMetrics={{
        frame: { x: 0, y: 0, width: 390, height: 844 },
        insets: { top: 47, left: 0, right: 0, bottom: 34 },
      }}
    >
      {ui}
    </AppProviders>,
  );
  return { ...result, client };
}

/** Unmount, then drop the cache (long gcTime timers keep Jest alive otherwise). */
export async function cleanupApp() {
  await cleanup();
  client?.clear();
  client = null;
}
