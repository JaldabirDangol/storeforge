import type { Cart, CartLine } from '@storeforge/contracts';
import { cleanup, render, screen } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { TestRouter } from '../../test/test-router';
import { CartPage } from './cart-page';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const npr = (amount: number) => ({ amount, currency: 'NPR' });

const line: CartLine = {
  id: '11111111-1111-4111-8111-111111111111',
  variantId: '22222222-2222-4222-8222-222222222222',
  productTitle: 'Dhaka Tee',
  variantLabel: 'M / Red',
  productSlug: 'tee',
  image: null,
  quantity: 2,
  unitPrice: npr(50000),
  compareAtPrice: null,
  lineTotal: npr(100000),
  status: 'ok',
  availableQuantity: null,
};

const cart = (lines: CartLine[]): Cart => ({
  lines,
  itemCount: lines.reduce((n, l) => n + l.quantity, 0),
  subtotal: npr(lines.reduce((n, l) => n + (l.lineTotal?.amount ?? 0), 0)),
  readyForCheckout: lines.length > 0 && lines.every((l) => l.status === 'ok'),
  expiresAt: null,
});

/** Answers each request with the next cart, or a 500 for `null`, and records the calls. */
function api(...replies: (Cart | null)[]) {
  const calls: string[] = [];
  vi.stubGlobal('fetch', (url: string, init: RequestInit) => {
    calls.push(`${init.method} ${url} ${typeof init.body === 'string' ? init.body : ''}`.trim());
    const reply = replies.shift();
    return Promise.resolve(
      reply
        ? new Response(JSON.stringify(reply), { status: 200 })
        : new Response('{}', { status: 500 }),
    );
  });
  return calls;
}

const show = () => render(<TestRouter ui={<CartPage />} />);

describe('bag page', () => {
  it('lists the lines and changes a quantity', async () => {
    const calls = api(cart([line]), cart([{ ...line, quantity: 3, lineTotal: npr(150000) }]));
    show();
    await userEvent.click(await screen.findByRole('button', { name: 'One more Dhaka Tee' }));
    expect(await screen.findByText('3')).toBeTruthy();
    expect(calls).toEqual([
      'GET /api/v1/store/cart',
      `PATCH /api/v1/store/cart/items/${line.id} {"quantity":3}`,
    ]);
  });

  it('removes a line and shows the empty bag', async () => {
    const calls = api(cart([line]), cart([]));
    show();
    await userEvent.click(await screen.findByRole('button', { name: 'Remove Dhaka Tee' }));
    expect(await screen.findByText(/Your bag is empty/)).toBeTruthy();
    expect(calls[1]).toBe(`DELETE /api/v1/store/cart/items/${line.id}`);
  });

  it('offers only removal for a line that is gone', async () => {
    api(cart([{ ...line, status: 'unavailable', productSlug: null, lineTotal: null }]));
    show();
    expect(await screen.findByText(/No longer available/)).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'One more Dhaka Tee' })).toBeNull();
  });

  it('says so when an update fails and keeps the lines', async () => {
    api(cart([line]), null);
    show();
    await userEvent.click(await screen.findByRole('button', { name: 'One fewer Dhaka Tee' }));
    expect(await screen.findByText('Could not update your bag. Try again.')).toBeTruthy();
    expect(screen.getByText('Dhaka Tee')).toBeTruthy();
  });
});
