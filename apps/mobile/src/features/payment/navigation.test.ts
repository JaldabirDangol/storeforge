import { decideNavigation } from './navigation';

const STORE = 'https://shop.example.com';
const ORDER = '7a1b2c3d-0000-4000-8000-0000000000f1';

describe('decideNavigation', () => {
  it('ends the payment on the store order page with the payment state', () => {
    expect(decideNavigation(`${STORE}/orders/${ORDER}?payment=paid`, STORE, ORDER)).toEqual({
      kind: 'return',
      orderId: ORDER,
      payment: 'paid',
    });
    expect(decideNavigation(`${STORE}/orders/${ORDER}?payment=failed`, STORE, ORDER)).toMatchObject(
      { kind: 'return', payment: 'failed' },
    );
  });

  it('lets the store return address load: it is what verifies the payment', () => {
    expect(
      decideNavigation(`${STORE}/api/v1/store/payments/abc/return?pidx=1`, STORE, ORDER),
    ).toEqual({ kind: 'allow' });
  });

  it('allows the provider pages over https and nothing over http', () => {
    expect(decideNavigation('https://pay.khalti.com/?pidx=1', STORE, ORDER).kind).toBe('allow');
    expect(decideNavigation('about:blank', STORE, ORDER).kind).toBe('allow');
    expect(decideNavigation('http://pay.khalti.com/', STORE, ORDER).kind).toBe('block');
    expect(decideNavigation('javascript:alert(1)', STORE, ORDER).kind).toBe('block');
    expect(decideNavigation('file:///etc/hosts', STORE, ORDER).kind).toBe('block');
    expect(decideNavigation('data:text/html,hi', STORE, ORDER).kind).toBe('block');
  });

  it('does not end on another order, or on a look-alike host', () => {
    expect(decideNavigation(`${STORE}/orders/other-order?payment=paid`, STORE, ORDER).kind).toBe(
      'block',
    );
    expect(
      decideNavigation(
        `https://shop.example.com.evil.test/orders/${ORDER}?payment=paid`,
        STORE,
        ORDER,
      ).kind,
    ).toBe('allow');
  });

  it('hands only the providers’ wallet apps to the system', () => {
    expect(decideNavigation('khalti://pay?pidx=1', STORE, ORDER)).toEqual({
      kind: 'external',
      url: 'khalti://pay?pidx=1',
    });
    expect(
      decideNavigation(
        'intent://pay#Intent;scheme=esewa;package=com.f1soft.esewa;end',
        STORE,
        ORDER,
      ).kind,
    ).toBe('external');
    expect(
      decideNavigation('intent://x#Intent;scheme=khalti;package=com.evil.app;end', STORE, ORDER)
        .kind,
    ).toBe('block');
    expect(decideNavigation('tel:+9771', STORE, ORDER).kind).toBe('block');
    expect(decideNavigation('market://details?id=x', STORE, ORDER).kind).toBe('block');
  });
});
