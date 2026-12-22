import type { StoreOrder } from '@storeforge/contracts';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { TestRouter } from '../../test/test-router';
import { mergeWishlist, forgetWishlist, toggleWishlist } from '../store/wishlist-client';
import { DeleteAccount } from './delete-account';
import { deviceName } from './devices';
import { OrderActions } from './order-actions';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  localStorage.clear();
});

const reply = (body: unknown, status = 200) =>
  Promise.resolve(new Response(body === null ? null : JSON.stringify(body), { status }));

describe('wishlist on an account', () => {
  it('merges the browser list at sign-in, sends changes, and leaves at sign-out', async () => {
    const calls: [string, string, string | undefined][] = [];
    vi.stubGlobal('fetch', (url: string, init: RequestInit = {}) => {
      calls.push([init.method ?? 'GET', url, init.body as string | undefined]);
      return url.includes('/me/wishlist') && init.method === 'DELETE'
        ? reply(null, 204)
        : reply({ slugs: ['shoe', 'hat'] });
    });
    toggleWishlist('hat');
    await mergeWishlist();
    expect(calls.at(-1)).toEqual(['POST', '/api/v1/store/me/wishlist', '{"slugs":["hat"]}']);
    expect(localStorage.getItem('storeforge.wishlist')).toBe('["shoe","hat"]');

    toggleWishlist('shoe');
    await waitFor(() =>
      expect(calls.some(([m, u]) => m === 'DELETE' && u.endsWith('/me/wishlist/shoe'))).toBe(true),
    );
    forgetWishlist();
    expect(localStorage.getItem('storeforge.wishlist')).toBeNull();
  });
});

describe('order actions', () => {
  const order = { id: 'o1', number: 1001, status: 'pending', payment: { status: 'pending' } };

  it('cancels after confirming', async () => {
    const cancelled = { ...order, status: 'cancelled' };
    vi.stubGlobal('fetch', () => reply(cancelled));
    const onChanged = vi.fn();
    render(
      <TestRouter
        ui={<OrderActions order={order as unknown as StoreOrder} onChanged={onChanged} />}
      />,
    );
    await userEvent.click(await screen.findByRole('button', { name: 'Cancel order' }));
    expect(onChanged).not.toHaveBeenCalled();
    await userEvent.click(screen.getAllByRole('button', { name: 'Cancel order' }).at(-1)!);
    await waitFor(() => expect(onChanged).toHaveBeenCalledWith(cancelled));
  });

  it('says what a reorder left out', async () => {
    vi.stubGlobal('fetch', (url: string) =>
      reply(
        url.endsWith('/reorder')
          ? {
              cart: { lines: [], itemCount: 0 },
              missed: [{ productTitle: 'Mug', variantLabel: null, requested: 3, added: 1 }],
            }
          : { lines: [], itemCount: 0 },
      ),
    );
    render(
      <TestRouter
        ui={<OrderActions order={order as unknown as StoreOrder} onChanged={vi.fn()} />}
      />,
    );
    await userEvent.click(await screen.findByRole('button', { name: 'Order again' }));
    expect(await screen.findByText(/1 of 3 added/)).toBeTruthy();
  });
});

describe('deleting the account', () => {
  it('asks for a code first, and accepts the empty 202', async () => {
    const urls: string[] = [];
    vi.stubGlobal('fetch', (url: string) => {
      urls.push(url);
      return url.endsWith('/deletion/code')
        ? reply(null, 202)
        : reply({ code: 'INVALID_OR_EXPIRED_CODE' }, 400);
    });
    render(<TestRouter ui={<DeleteAccount />} />);
    await userEvent.click(await screen.findByRole('button', { name: /Email me a code/ }));
    await userEvent.type(await screen.findByLabelText(/Code/), '000000');
    await userEvent.click(screen.getByRole('button', { name: 'Delete my account' }));
    expect(await screen.findByText(/That code is wrong/)).toBeTruthy();
    // The storefront's activity beacon may post in between; only the deletion calls matter here.
    const deletionCalls = urls
      .map((u) => u.split('/store/')[1])
      .filter((p) => p?.startsWith('me/'));
    expect(deletionCalls).toEqual(['me/deletion/code', 'me/deletion']);
  });
});

describe('device names', () => {
  it('names the browser and system', () => {
    expect(deviceName('Mozilla/5.0 (Windows NT 10.0) Gecko/20100101 Firefox/130.0')).toBe(
      'Firefox on Windows',
    );
    expect(deviceName(null)).toBe('Unknown device');
  });
});
