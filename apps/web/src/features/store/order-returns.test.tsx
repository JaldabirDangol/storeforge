import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { OrderReturns } from './order-returns';

const LINE = '0198a000-0000-7000-8000-000000000001';
const open = {
  blocked: null,
  windowEndsAt: '2026-12-28T00:00:00.000Z',
  items: [
    {
      orderLineId: LINE,
      productTitle: 'Tee',
      variantLabel: null,
      returnable: true,
      maxQuantity: 1,
    },
  ],
  returns: [],
};

const reply = (body: unknown) => new Response(JSON.stringify(body), { status: 200 });

afterEach(() => vi.unstubAllGlobals());

describe('returns on a shopper’s order', () => {
  it('sends the chosen item and reason with the order link token', async () => {
    const calls: [string, RequestInit][] = [];
    vi.stubGlobal('fetch', (url: string, init: RequestInit) => {
      calls.push([url, init]);
      const done = {
        ...open,
        blocked: 'pending',
        returns: [
          {
            id: 'r1',
            status: 'requested',
            reason: 'damaged',
            details: null,
            decisionNote: null,
            createdAt: '2026-12-21T00:00:00.000Z',
            items: [{ productTitle: 'Tee', variantLabel: null, quantity: 1 }],
            photoCount: 0,
            refund: null,
          },
        ],
      };
      return Promise.resolve(reply(init.method === 'POST' ? done : open));
    });
    const user = userEvent.setup();
    render(<OrderReturns orderId="o1" token="secret" />);

    await user.click(await screen.findByRole('button', { name: 'Return items' }));
    await user.click(screen.getByRole('checkbox', { name: 'Tee' }));
    await user.selectOptions(screen.getByRole('combobox', { name: /Why/ }), 'damaged');
    await user.click(screen.getByRole('button', { name: 'Send request' }));

    expect(await screen.findByText('Waiting for the store')).toBeTruthy();
    const [url, init] = calls[1]!;
    expect(url).toBe('/api/v1/store/orders/o1/returns');
    expect(init.headers).toMatchObject({ 'x-order-token': 'secret' });
    expect(JSON.parse(init.body as string)).toEqual({
      reason: 'damaged',
      items: [{ orderLineId: LINE, quantity: 1 }],
    });
  });

  it('shows nothing when the store takes no returns', async () => {
    const fetch = vi.fn(() => Promise.resolve(reply({ ...open, blocked: 'disabled' })));
    vi.stubGlobal('fetch', fetch);
    const view = render(<OrderReturns orderId="o1" />);
    await vi.waitFor(() => expect(fetch).toHaveBeenCalled());
    expect(view.container.textContent).toBe('');
  });
});
