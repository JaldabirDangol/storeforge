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
  discount: null,
};

const cart = (lines: CartLine[]): Cart => ({
  lines,
  itemCount: lines.reduce((n, l) => n + l.quantity, 0),
  subtotal: npr(lines.reduce((n, l) => n + (l.lineTotal?.amount ?? 0), 0)),
  discounts: [],
  freeShipping: false,
  total: npr(lines.reduce((n, l) => n + (l.lineTotal?.amount ?? 0), 0)),
  readyForCheckout: lines.length > 0 && lines.every((l) => l.status === 'ok'),
  expiresAt: null,
});

/** Answers each cart request with the next cart, or a 500 for `null`, and records the calls. */
function api(...replies: (Cart | null)[]) {
  const calls: string[] = [];
  vi.stubGlobal('fetch', (url: string, init: RequestInit) => {
    // Activity and suggestions are asked for on the side, at their own time.
    if (!url.startsWith('/api/v1/store/cart')) {
      return Promise.resolve(new Response('{}', { status: 500 }));
    }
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

  it('offers a removed line back', async () => {
    const calls = api(cart([line]), cart([]), cart([line]));
    show();
    await userEvent.click(await screen.findByRole('button', { name: 'Remove Dhaka Tee' }));
    const undo = await screen.findByRole('button', { name: 'Undo' });
    // The button that was pressed is gone, so the keyboard continues here.
    expect(document.activeElement).toBe(undo);
    await userEvent.click(undo);
    expect(await screen.findByRole('button', { name: 'Remove Dhaka Tee' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Undo' })).toBeNull();
    expect(calls[2]).toBe(
      `POST /api/v1/store/cart/items {"variantId":"${line.variantId}","quantity":2}`,
    );
  });

  it('keeps the line when removing it fails', async () => {
    api(cart([line]), null);
    show();
    const remove = await screen.findByRole('button', { name: 'Remove Dhaka Tee' });
    await userEvent.click(remove);
    expect((await screen.findByRole('alert')).textContent).toMatch(/Could not update/);
    expect(remove.closest('li')?.hasAttribute('data-leaving')).toBe(false);
    expect(screen.queryByRole('button', { name: 'Undo' })).toBeNull();
  });

  it('shows quick presses at once and sends only the last number after the first', async () => {
    const at = (quantity: number) => cart([{ ...line, quantity }]);
    const sent: number[] = [];
    const waiting: (() => void)[] = [];
    vi.stubGlobal('fetch', (url: string, init: RequestInit) => {
      if (!url.startsWith('/api/v1/store/cart')) {
        return Promise.resolve(new Response('{}', { status: 500 }));
      }
      if (init.method === 'GET') return Promise.resolve(new Response(JSON.stringify(at(2))));
      const { quantity } = JSON.parse(init.body as string) as { quantity: number };
      sent.push(quantity);
      return new Promise((resolve) =>
        waiting.push(() => resolve(new Response(JSON.stringify(at(quantity))))),
      );
    });
    show();
    // The bag of the test before may be on screen until this one has loaded.
    await screen.findByText('2');
    const more = await screen.findByRole('button', { name: 'One more Dhaka Tee' });
    for (let i = 0; i < 4; i++) await userEvent.click(more);
    expect(screen.getByText('6')).toBeTruthy();
    expect(sent).toEqual([3]);
    waiting.shift()!();
    await vi.waitFor(() => expect(sent).toEqual([3, 6]));
    waiting.shift()!();
    expect(await screen.findByText('6')).toBeTruthy();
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
