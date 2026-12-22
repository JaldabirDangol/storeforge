import { mapUrl, matchOrderReturn } from './map-url';

const STORE = 'https://shop.example.com';
const map = (url: string) => mapUrl(url, STORE);

describe('mapUrl: app scheme', () => {
  it('opens products, categories and orders', () => {
    expect(map('storeforge://product/blue-kurta')).toBe('/product/blue-kurta');
    expect(map('storeforge://category/sarees')).toBe('/category/sarees');
    expect(map('storeforge://orders/0b5c8d2e-1f6a-4c3b-9d7e-2a1b3c4d5e6f')).toBe(
      '/orders/0b5c8d2e-1f6a-4c3b-9d7e-2a1b3c4d5e6f',
    );
    expect(map('storeforge:///product/blue-kurta')).toBe('/product/blue-kurta');
    expect(map('storeforge://cart')).toBe('/cart');
    expect(map('storeforge://search?q=red%20shoes')).toBe('/search?q=red%20shoes');
  });

  it('refuses unknown routes and unsafe segments', () => {
    expect(map('storeforge://admin/users')).toBeNull();
    expect(map('storeforge://product')).toBeNull();
    expect(map('storeforge://product/a/b')).toBeNull();
    expect(map('storeforge://product/%2E%2E%2Fsecret')).toBeNull();
    expect(map('storeforge://product/<script>')).toBeNull();
  });

  it('accepts app paths', () => {
    expect(map('/product/blue-kurta')).toBe('/product/blue-kurta');
    expect(map('/orders/abc?payment=paid')).toBe('/orders/abc?payment=paid');
    expect(map('/nope')).toBeNull();
  });
});

describe('mapUrl: store web links', () => {
  it('maps the storefront paths to app routes', () => {
    expect(map(`${STORE}/`)).toBe('/');
    expect(map(`${STORE}/p/blue-kurta`)).toBe('/product/blue-kurta');
    expect(map(`${STORE}/products/blue-kurta`)).toBe('/product/blue-kurta');
    expect(map(`${STORE}/c/sarees`)).toBe('/category/sarees');
    expect(map(`${STORE}/collections/festive`)).toBe('/category/festive?kind=collection');
    expect(map(`${STORE}/search?q=pashmina`)).toBe('/search?q=pashmina');
    expect(map(`${STORE}/cart`)).toBe('/cart');
    expect(map(`${STORE}/wishlist`)).toBe('/wishlist');
    expect(map(`${STORE}/account`)).toBe('/account');
    expect(map(`${STORE}/account/orders/o-1`)).toBe('/orders/o-1');
    expect(map(`${STORE}/account/addresses`)).toBe('/addresses');
    expect(map(`${STORE}/account/profile`)).toBe('/account/profile');
    expect(map(`${STORE}/account/sign-in?email=a`)).toBe('/sign-in');
  });

  it('keeps the payment result and the guest order token', () => {
    expect(map(`${STORE}/orders/o-1?payment=paid`)).toBe('/orders/o-1?payment=paid');
    expect(map(`${STORE}/orders/o-1#tok_123-abc`)).toBe('/orders/o-1?token=tok_123-abc');
  });

  it('ignores other hosts and pages the app does not have', () => {
    expect(map('https://evil.example.com/p/blue-kurta')).toBeNull();
    expect(map('http://shop.example.com/p/blue-kurta')).toBeNull();
    expect(map(`${STORE}/pages/returns`)).toBeNull();
    expect(map(`${STORE}/compare?p=a&p=b`)).toBeNull();
    expect(map(`${STORE}/admin/orders`)).toBeNull();
    expect(map('not a url')).toBeNull();
    expect(map('')).toBeNull();
  });
});

describe('matchOrderReturn', () => {
  it('recognises the order page a payment returns to', () => {
    expect(matchOrderReturn(`${STORE}/orders/o-1?payment=paid`, STORE)).toEqual({
      orderId: 'o-1',
      payment: 'paid',
    });
    expect(matchOrderReturn(`${STORE}/api/v1/store/payments/a/return`, STORE)).toBeNull();
    expect(matchOrderReturn('https://pay.khalti.com/orders/o-1', STORE)).toBeNull();
  });
});
