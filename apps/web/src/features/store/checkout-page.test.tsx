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
  discounts: [],
  freeShipping: false,
  total: npr(110000),
  paymentMethods: ['cod'],
  bankTransferInstructions: null,
  accountEmail: 'sita@shop.test',
  signedIn: true,
};

describe('checkout page', () => {
  it('retries an unchanged order with the same idempotency key', async () => {
    const keys: string[] = [];
    vi.stubGlobal('fetch', (url: string, init: RequestInit) => {
      if (url.endsWith('/quote')) return Promise.resolve(new Response(JSON.stringify(quote)));
      if (url.endsWith('/me/addresses')) return Promise.resolve(new Response('{"data":[]}'));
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

describe('checkout with saved addresses', () => {
  it('fills in the default address, and another can be chosen', async () => {
    const address = {
      name: 'Sita Sharma',
      phone: '9800000000',
      province: 'Bagmati',
      district: 'Kathmandu',
      municipality: 'Kathmandu',
      landmark: null,
    };
    const data = [
      { ...address, id: 'a', street: 'Home lane', isDefault: true },
      { ...address, id: 'b', street: 'Office road', isDefault: false },
    ];
    vi.stubGlobal('fetch', (url: string) =>
      Promise.resolve(
        new Response(JSON.stringify(url.endsWith('/me/addresses') ? { data } : quote)),
      ),
    );
    render(<TestRouter ui={<CheckoutPage />} />);

    const street = () => screen.getByLabelText<HTMLInputElement>(/Street/).value;
    const picker = await screen.findByLabelText(/Saved addresses/);
    expect(street()).toBe('Home lane');
    await userEvent.selectOptions(picker, 'b');
    expect(street()).toBe('Office road');
    await userEvent.selectOptions(picker, '');
    expect(street()).toBe('');
    expect(screen.getByLabelText(/Save this address/)).toBeTruthy();
  });
});
