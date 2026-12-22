/**
 * Test helpers for the account and post-purchase screens: the API mocked at the fetch level and
 * the app's providers around a screen. Used only by *.test.tsx files next to the features.
 */
import type { QueryClient } from '@tanstack/react-query';
import { render } from '@testing-library/react-native';
import type { ReactElement } from 'react';
import { testQueryClient } from '../../../../test/render';
import { AppProviders } from '@/state/providers';

export interface Call {
  method: string;
  path: string;
  query: URLSearchParams;
  headers: Headers;
  body: unknown;
}

export type Handler = (call: Call) => Response | undefined | Promise<Response | undefined>;

export function json(body: unknown, status = 200, headers: Record<string, string> = {}): Response {
  return new Response(body === null ? null : JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json', ...headers },
  });
}

export const noContent = () => new Response(null, { status: 204 });

export function problem(
  status: number,
  code: string,
  extra: Record<string, unknown> = {},
  headers: Record<string, string> = {},
): Response {
  return new Response(
    JSON.stringify({
      type: 'about:blank',
      title: code,
      status,
      code,
      requestId: 'req-1',
      ...extra,
    }),
    { status, headers: { 'Content-Type': 'application/problem+json', ...headers } },
  );
}

export const customer = {
  id: '9b2f3c1e-7a4d-4e5f-8a6b-1c2d3e4f5a6b',
  email: 'sita@example.com',
  name: 'Sita Sharma',
  phone: null,
  signInPhone: null,
  smsOrderUpdates: false,
  createdAt: '2026-12-01T00:00:00.000Z',
};

export const emptyCart = {
  lines: [],
  itemCount: 0,
  subtotal: { amount: 0, currency: 'NPR' },
  readyForCheckout: false,
  expiresAt: null,
};

/** Answers the calls every screen makes on start, so a test lists only what it is about. */
const defaults: Handler = ({ method, path }) => {
  if (path === '/api/v1/store/storefront') {
    return json({
      name: 'Himal Store',
      theme: null,
      pages: [],
      contact: { email: null, phone: null },
    });
  }
  if (path === '/api/v1/store/cart') return json(emptyCart);
  if (path === '/api/v1/store/me') return json(customer);
  if (path === '/api/v1/store/me/wishlist' && method === 'GET') return json({ slugs: [] });
  if (path === '/api/v1/store/auth/methods') return json({ email: true, phone: true });
  if (path === '/api/v1/store/auth/logout') return noContent();
  return undefined;
};

function parseBody(text: string): unknown {
  if (!text) return null;
  try {
    return JSON.parse(text);
  } catch {
    return text;
  }
}

/** Installs a fetch that records each call and answers with `handler`, then the defaults. */
export function mockApi(handler: Handler): Call[] {
  const calls: Call[] = [];
  globalThis.fetch = (async (input: RequestInfo | URL) => {
    const request = input as Request;
    const url = new URL(request.url);
    const text = request.method === 'GET' ? '' : await request.text();
    const body = parseBody(text);
    const call: Call = {
      method: request.method,
      path: url.pathname,
      query: url.searchParams,
      headers: request.headers,
      body,
    };
    calls.push(call);
    const answer = (await handler(call)) ?? (await defaults(call));
    return answer ?? problem(404, 'NOT_FOUND');
  }) as typeof fetch;
  return calls;
}

export const metrics = {
  frame: { x: 0, y: 0, width: 390, height: 844 },
  insets: { top: 47, left: 0, right: 0, bottom: 34 },
};

/** Renders a screen inside the real app providers (session, query, theme, toasts). */
export async function renderScreen(ui: ReactElement): Promise<{ client: QueryClient }> {
  const client = testQueryClient();
  await render(
    <AppProviders queryClient={client} initialMetrics={metrics}>
      {ui}
    </AppProviders>,
  );
  return { client };
}

export const find = (calls: Call[], method: string, path: string) =>
  calls.filter((c) => c.method === method && c.path === path);
