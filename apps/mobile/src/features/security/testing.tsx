/**
 * Test helpers for the native features (push, security, offline): the api mocked at the fetch
 * level and the app's providers. Used by the *.test.tsx files next to this one; not imported by
 * the app.
 */
import AsyncStorage from '@react-native-async-storage/async-storage';
import { cleanup, render } from '@testing-library/react-native';
import type { QueryClient } from '@tanstack/react-query';
import * as SecureStore from 'expo-secure-store';
import type { ReactNode } from 'react';
import { testQueryClient } from '../../../test/render';
import { guestWishlist } from '@/state/guest-wishlist';
import { AppProviders } from '@/state/providers';
import { tokens } from '@/state/token-store';

export const customer = {
  id: '9b2f3c1e-7a4d-4e5f-8a6b-1c2d3e4f5a6b',
  email: 'sita@example.com',
  name: 'Sita',
  phone: null,
  signInPhone: null,
  smsOrderUpdates: false,
  createdAt: '2026-12-01T00:00:00.000Z',
};

export const cart = {
  lines: [],
  itemCount: 3,
  subtotal: { amount: 360_000, currency: 'NPR' },
  readyForCheckout: true,
  expiresAt: null,
};

export interface Call {
  method: string;
  path: string;
  headers: Headers;
  body: unknown;
}

export const calls: Call[] = [];

export function json(body: unknown, status = 200, headers: Record<string, string> = {}) {
  return new Response(body === null ? null : JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json', ...headers },
  });
}

type Route = (call: Call) => Response | Promise<Response> | undefined;

/** Replaces fetch with the store api's answers; `extra` answers first. */
export function mockApi(extra?: Route) {
  calls.length = 0;
  globalThis.fetch = jest.fn(async (input: RequestInfo | URL) => {
    const request = input as Request;
    const path = new URL(request.url).pathname;
    const text = request.method === 'GET' ? '' : await request.text();
    const call: Call = {
      method: request.method,
      path,
      headers: request.headers,
      body: text ? JSON.parse(text) : null,
    };
    calls.push(call);
    const answer = extra?.(call);
    if (answer) return answer;
    if (path === '/api/v1/store/storefront') return json({ name: 'Himal', theme: null });
    if (path === '/api/v1/store/cart') return json(cart);
    if (path === '/api/v1/store/me') return json(customer);
    if (path === '/api/v1/store/me/wishlist') return json({ slugs: [] });
    if (path === '/api/v1/store/me/push-tokens') return new Response(null, { status: 204 });
    if (path === '/api/v1/store/auth/logout') return new Response(null, { status: 204 });
    return json({ title: 'Not found', status: 404, code: 'NOT_FOUND', requestId: 'x' }, 404);
  }) as typeof fetch;
}

export async function resetState() {
  // The in-memory keychain of test/setup.ts outlives a test.
  (SecureStore as unknown as { __store: Map<string, string> }).__store.clear();
  tokens.resetForTests();
  guestWishlist.resetForTests();
  await AsyncStorage.clear();
}

let client: QueryClient | null = null;

const metrics = {
  frame: { x: 0, y: 0, width: 390, height: 844 },
  insets: { top: 47, left: 0, right: 0, bottom: 34 },
};

/** Renders the app's providers (real session, query client, theme, toasts) around `ui`. */
export async function renderApp(ui: ReactNode) {
  client = testQueryClient();
  return render(
    <AppProviders queryClient={client} initialMetrics={metrics}>
      {ui}
    </AppProviders>,
  );
}

/** Unmount, then drop the cache: queries with a long gcTime keep a timer otherwise. */
export async function teardown() {
  await cleanup();
  client?.clear();
  client = null;
}

export const callsTo = (path: string, method?: string) =>
  calls.filter((c) => c.path === path && (!method || c.method === method));
