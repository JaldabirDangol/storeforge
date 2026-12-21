import type { ShopperOrderPage } from '@storeforge/contracts';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import {
  RouterProvider,
  createMemoryHistory,
  createRootRoute,
  createRouter,
} from '@tanstack/react-router';
import type { ReactNode } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { safeRedirect } from './account-client';
import { OrdersPage } from './orders-page';
import { SignInPage } from './sign-in-page';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

function renderAt(ui: ReactNode, path = '/') {
  const router = createRouter({
    routeTree: createRootRoute({ component: () => ui }),
    history: createMemoryHistory({ initialEntries: [path] }),
  });
  render(<RouterProvider router={router} />);
  return router;
}

const json = (body: unknown, status = 200, headers: Record<string, string> = {}) =>
  Promise.resolve(
    new Response(status === 204 ? null : JSON.stringify(body), {
      status,
      headers: { 'content-type': 'application/json', ...headers },
    }),
  );

const profile = {
  id: '11111111-1111-4111-8111-111111111111',
  email: 'sita@shop.test',
  name: null,
  phone: null,
  signInPhone: null,
  smsOrderUpdates: true,
  createdAt: '2026-12-19T09:00:00.000Z',
};

describe('safeRedirect', () => {
  it('keeps paths on this store and drops anything that could leave it', () => {
    expect(safeRedirect('/account/orders/abc')).toBe('/account/orders/abc');
    expect(safeRedirect('/checkout')).toBe('/checkout');
    for (const bad of [
      undefined,
      '',
      'https://evil.test',
      '//evil.test',
      '/\\evil.test',
      '/a\nb',
    ]) {
      expect(safeRedirect(bad)).toBe('/account');
    }
  });
});

describe('sign-in page', () => {
  it('asks for a code, then signs in and goes to the redirect', async () => {
    const calls: { url: string; body: unknown }[] = [];
    vi.stubGlobal('fetch', (url: string, init: RequestInit = {}) => {
      calls.push({ url, body: init.body ? JSON.parse(init.body as string) : null });
      if (url.endsWith('/auth/code')) return json({ status: 'if_valid_code_sent' }, 202);
      if (url.endsWith('/auth/verify')) return json({ customer: profile });
      return json({ items: [], itemCount: 0 });
    });
    const router = renderAt(<SignInPage redirect="/checkout" />, '/account/sign-in');

    await userEvent.type(await screen.findByLabelText(/Email/), 'Sita@Shop.test');
    await userEvent.click(screen.getByRole('button', { name: 'Email me a code' }));
    expect(await screen.findByText(/a 6-digit code is on its way/)).toBeTruthy();

    await userEvent.type(screen.getByLabelText(/Code/), '12a3456');
    await userEvent.click(screen.getByRole('button', { name: 'Sign in' }));

    await waitFor(() => expect(router.state.location.pathname).toBe('/checkout'));
    expect(calls.find((c) => c.url.endsWith('/auth/verify'))?.body).toEqual({
      email: 'Sita@Shop.test',
      code: '123456',
    });
  });

  it('offers a phone number where the store can text, and signs in with it', async () => {
    const calls: { url: string; body: unknown }[] = [];
    vi.stubGlobal('fetch', (url: string, init: RequestInit = {}) => {
      calls.push({ url, body: init.body ? JSON.parse(init.body as string) : null });
      if (url.endsWith('/auth/methods')) return json({ email: true, phone: true });
      if (url.endsWith('/auth/phone/code')) return json({ status: 'if_valid_code_sent' }, 202);
      if (url.endsWith('/auth/phone/verify')) return json({ customer: profile });
      return json({ items: [], itemCount: 0 });
    });
    const router = renderAt(<SignInPage redirect="/checkout" />, '/account/sign-in');

    await userEvent.click(await screen.findByRole('button', { name: 'Phone' }));
    await userEvent.type(screen.getByLabelText(/Mobile number/), '9841234567');
    await userEvent.click(screen.getByRole('button', { name: 'Text me a code' }));
    await userEvent.type(await screen.findByLabelText(/Code/), '123456');
    await userEvent.click(screen.getByRole('button', { name: 'Sign in' }));

    await waitFor(() => expect(router.state.location.pathname).toBe('/checkout'));
    expect(calls.find((c) => c.url.endsWith('/auth/phone/verify'))?.body).toEqual({
      phone: '9841234567',
      code: '123456',
    });
  });

  it('says so when the code is wrong, and can send a new one', async () => {
    let codes = 0;
    vi.stubGlobal('fetch', (url: string) => {
      if (url.endsWith('/auth/code')) {
        codes += 1;
        return json({ status: 'if_valid_code_sent' }, 202);
      }
      return json({ code: 'INVALID_OR_EXPIRED_CODE' }, 400);
    });
    renderAt(<SignInPage email="sita@shop.test" />);

    await userEvent.click(await screen.findByRole('button', { name: 'Email me a code' }));
    await userEvent.type(await screen.findByLabelText(/Code/), '000000');
    await userEvent.click(screen.getByRole('button', { name: 'Sign in' }));
    expect(await screen.findByText(/That code is wrong, already used or expired/)).toBeTruthy();

    await userEvent.click(screen.getByRole('button', { name: 'Send a new code' }));
    expect(await screen.findByText(/We sent a new code/)).toBeTruthy();
    expect(codes).toBe(2);
  });

  it('tells the shopper to wait when there were too many requests', async () => {
    vi.stubGlobal('fetch', () => json({ code: 'RATE_LIMITED' }, 429, { 'retry-after': '300' }));
    renderAt(<SignInPage email="sita@shop.test" />);
    await userEvent.click(await screen.findByRole('button', { name: 'Email me a code' }));
    expect(await screen.findByText(/Too many attempts.*5 minutes/)).toBeTruthy();
  });
});

const page = (numbers: number[], nextCursor: string | null): ShopperOrderPage => ({
  data: numbers.map((number) => ({
    id: `00000000-0000-4000-8000-${String(number).padStart(12, '0')}`,
    number,
    status: number === 1001 ? 'cancelled' : 'pending',
    createdAt: '2026-12-19T09:00:00.000Z',
    fulfillmentStatus: null,
    paymentMethod: 'cod',
    paymentStatus: 'pending',
    itemCount: number === 1002 ? 1 : 3,
    total: { amount: 150000, currency: 'NPR' },
  })),
  page: { nextCursor, hasMore: nextCursor !== null },
});

describe('account orders page', () => {
  it('lists the orders and loads more', async () => {
    const urls: string[] = [];
    vi.stubGlobal('fetch', (url: string) => {
      urls.push(url);
      return json(url.includes('cursor=') ? page([1001], null) : page([1003, 1002], 'next-1'));
    });
    renderAt(<OrdersPage />, '/account');

    expect(await screen.findByText('Order #1003')).toBeTruthy();
    expect(screen.getByText(/1 item$/)).toBeTruthy();
    await userEvent.click(screen.getByRole('button', { name: 'Show more orders' }));
    expect(await screen.findByText('Order #1001')).toBeTruthy();
    expect(screen.getByText('Cancelled')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Show more orders' })).toBeNull();
    expect(urls.at(-1)).toContain('/api/v1/store/me/orders?cursor=next-1');
  });

  it('shows an empty state', async () => {
    vi.stubGlobal('fetch', () => json(page([], null)));
    renderAt(<OrdersPage />, '/account');
    expect(await screen.findByText('No orders yet')).toBeTruthy();
  });

  it('sends a shopper without a session to sign in and back', async () => {
    vi.stubGlobal('fetch', () => json({ code: 'UNAUTHENTICATED' }, 401));
    const router = renderAt(<OrdersPage />, '/account');
    await waitFor(() => expect(router.state.location.pathname).toBe('/account/sign-in'));
    expect(router.state.location.search).toEqual({ redirect: '/account' });
  });
});
