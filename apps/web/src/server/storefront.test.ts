// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { parseStorefront, safeUrl } from './storefront';

describe('parseStorefront', () => {
  it('keeps well-formed settings', () => {
    const store = parseStorefront({
      name: 'Himal Thread Co.',
      brandColor: '#7A2E1F',
      logoUrl: 'https://cdn.example.com/l.png',
      promo: 'Cash on delivery across Nepal',
      categories: [{ name: 'Shawls', path: '/c/shawls' }],
      contact: { phone: '9800000000', email: 'hi@example.com' },
      social: [{ label: 'Facebook', url: 'https://facebook.com/x' }],
    });
    expect(store?.brandColor).toBe('#7A2E1F');
    expect(store?.categories).toEqual([{ label: 'Shawls', href: '/c/shawls' }]);
    expect(store?.social[0]?.href).toBe('https://facebook.com/x');
  });

  it('drops unsafe or malformed values instead of rendering them', () => {
    const store = parseStorefront({
      name: 'Shop',
      brandColor: 'red;}body{display:none',
      logoUrl: 'javascript:alert(1)',
      categories: [{ name: 'Bad', path: '//evil.example' }, 'nonsense'],
      social: [{ label: 'Plain http', url: 'http://example.com' }],
    });
    expect(store).toMatchObject({ brandColor: null, logoUrl: null, categories: [], social: [] });
  });

  it('needs a name', () => {
    expect(parseStorefront({})).toBeNull();
    expect(parseStorefront(null)).toBeNull();
  });

  it('accepts only https URLs and same-host paths', () => {
    expect(safeUrl('/pages/returns')).toBe('/pages/returns');
    expect(safeUrl('https://example.com/a')).toBe('https://example.com/a');
    expect(safeUrl('//example.com')).toBeNull();
    expect(safeUrl('data:text/html,x')).toBeNull();
  });
});
