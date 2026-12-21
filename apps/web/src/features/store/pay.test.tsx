import { cleanup, render, screen } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { PayButton, goToProvider, keepOrderToken, keptOrderToken } from './pay';

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  document.body.replaceChildren();
});

describe('paying online', () => {
  it('posts the signed fields to the provider as a form', () => {
    const submit = vi.spyOn(HTMLFormElement.prototype, 'submit').mockImplementation(() => {});
    const gone = goToProvider({
      type: 'form',
      url: 'https://rc-epay.esewa.com.np/api/epay/main/v2/form',
      fields: { total_amount: '100', signature: 'abc=' },
    });
    expect(gone).toBe(true);
    expect(submit).toHaveBeenCalledOnce();
    const form = document.querySelector('form')!;
    expect(form.method).toBe('post');
    expect(Object.fromEntries(new FormData(form))).toEqual({
      total_amount: '100',
      signature: 'abc=',
    });
  });

  it('goes nowhere that is not https', () => {
    expect(goToProvider({ type: 'redirect', url: 'javascript:alert(1)' })).toBe(false);
    expect(goToProvider({ type: 'paid' })).toBe(false);
  });

  it('keeps the order token for the way back', () => {
    keepOrderToken('o1', 'secret');
    expect(keptOrderToken('o1')).toBe('secret');
    expect(keptOrderToken('o2')).toBe('');
  });

  it('says why a payment could not be started', async () => {
    render(
      <PayButton
        method="khalti"
        pay={() => Promise.resolve({ ok: false, code: 'PAYMENT_PENDING', detail: null })}
        onPaid={() => {}}
      />,
    );
    await userEvent.click(screen.getByRole('button', { name: 'Pay with Khalti' }));
    expect(await screen.findByText(/Do not pay again/)).toBeTruthy();
  });
});
