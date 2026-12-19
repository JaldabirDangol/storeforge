import type { CheckoutQuote } from '@storeforge/contracts';
import { cleanup, render, screen } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { TestRouter } from '../../test/test-router';
import { CheckoutPage } from './checkout-page';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const npr = (amount: number) => ({ amount, currency: 'NPR' });

const quote: CheckoutQuote = {
  lines: [],
  readyForCheckout: true,
  subtotal: npr(100000),
  deliveryOptions: [
    {
      rateId: '11111111-1111-4111-8111-111111111111',
      zoneName: 'Valley',
      rateName: 'Standard',
      price: npr(10000),
    },
  ],
  delivery: npr(10000),
  discount: null,
  discountError: null,
  total: npr(110000),
  paymentMethods: ['cod'],
  bankTransferInstructions: null,
  accountEmail: 'sita@shop.test',
};

describe('checkout page', () => {
  it('retries an unchanged order with the same idempotency key', async () => {
    const keys: string[] = [];
    vi.stubGlobal('fetch', (url: string, init: RequestInit) => {
      if (url.endsWith('/quote')) return Promise.resolve(new Response(JSON.stringify(quote)));
      keys.push((init.headers as Record<string, string>)['idempotency-key']!);
      return Promise.reject(new TypeError('offline'));
    });
    render(<TestRouter ui={<CheckoutPage />} />);

    await userEvent.type(await screen.findByLabelText(/Full name/), 'Sita');
    await userEvent.type(screen.getByLabelText(/Phone/), '9800000000');
    await userEvent.selectOptions(screen.getByLabelText(/Province/), 'Bagmati');
    await userEvent.type(screen.getByLabelText(/District/), 'Kathmandu');
    await userEvent.type(screen.getByLabelText(/Municipality/), 'Kathmandu');
    await userEvent.type(screen.getByLabelText(/Street/), 'Ward 4');
    const submit = screen.getByRole('button', { name: 'Place order' });
    await userEvent.click(submit);
    expect(await screen.findByText(/No connection/)).toBeTruthy();
    await userEvent.click(submit);

    expect(keys).toHaveLength(2);
    expect(keys[0]).toBe(keys[1]);
  });
});
