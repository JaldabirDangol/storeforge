import { describe, expect, it } from 'vitest';
import {
  HEADING_FONTS,
  HEADING_FONT_STACKS,
  LogoRef,
  ShippingZoneCreate,
  ShippingZoneUpdate,
  StoreSettingsUpdate,
  StoreThemeUpdate,
  isSafeStoreHref,
} from '../src/index.js';

describe('store hrefs', () => {
  it('accept same-host paths and https URLs only', () => {
    for (const ok of ['/pages/returns', 'https://example.com/a?b=1']) {
      expect(isSafeStoreHref(ok), ok).toBe(true);
    }
    for (const bad of [
      'http://example.com',
      '//evil.com',
      'javascript:alert(1)',
      'data:text/html,x',
      'https://user:pw@example.com',
      '/a b',
      '/a\\b',
      'returns',
      '',
    ]) {
      expect(isSafeStoreHref(bad), bad).toBe(false);
    }
  });
});

describe('StoreThemeUpdate', () => {
  it('validates the brand colour as #rrggbb and the font against the allowlist', () => {
    expect(StoreThemeUpdate.safeParse({ brandColor: '#7a2e1f' }).success).toBe(true);
    expect(StoreThemeUpdate.safeParse({ brandColor: null, headingFont: null }).success).toBe(true);
    for (const brandColor of ['red', '#fff', '#12345g', '7a2e1f', 'rgb(0,0,0)', '#7a2e1f;x']) {
      expect(StoreThemeUpdate.safeParse({ brandColor }).success, brandColor).toBe(false);
    }
    for (const headingFont of HEADING_FONTS) {
      expect(StoreThemeUpdate.safeParse({ headingFont }).success).toBe(true);
    }
    expect(StoreThemeUpdate.safeParse({ headingFont: 'comic-sans' }).success).toBe(false);
    expect(StoreThemeUpdate.safeParse({}).success).toBe(false);
  });

  it('has a font stack for every allowed face', () => {
    expect(Object.keys(HEADING_FONT_STACKS).sort()).toEqual([...HEADING_FONTS].sort());
  });
});

describe('LogoRef', () => {
  it('takes https URLs, store paths and media asset keys', () => {
    for (const ok of [
      'https://cdn.example.com/logo.svg',
      '/assets/logo.svg',
      'media/logo-1.webp',
    ]) {
      expect(LogoRef.safeParse(ok).success, ok).toBe(true);
    }
    for (const bad of [
      'http://example.com/logo.png',
      'javascript:alert(1)',
      'data:image/svg+xml,<svg/>',
      '//evil.com/x.png',
      'media/../secret',
      'other/logo.png',
      'logo.png',
      '',
    ]) {
      expect(LogoRef.safeParse(bad).success, bad).toBe(false);
    }
  });
});

describe('StoreSettingsUpdate', () => {
  it('needs a field, trims, and checks contact and link formats', () => {
    expect(StoreSettingsUpdate.safeParse({}).success).toBe(false);
    expect(StoreSettingsUpdate.parse({ storeName: '  Himal  ' })).toEqual({ storeName: 'Himal' });
    expect(StoreSettingsUpdate.safeParse({ contactPhone: '+977 98-1234567' }).success).toBe(true);
    expect(StoreSettingsUpdate.safeParse({ contactPhone: 'call me' }).success).toBe(false);
    expect(StoreSettingsUpdate.safeParse({ contactEmail: 'not an email' }).success).toBe(false);
    expect(StoreSettingsUpdate.safeParse({ storeName: '' }).success).toBe(false);
    expect(
      StoreSettingsUpdate.safeParse({ socialLinks: [{ label: 'x', href: 'javascript:1' }] })
        .success,
    ).toBe(false);
    expect(StoreSettingsUpdate.safeParse({ returnsUrl: '/pages/returns' }).success).toBe(true);
    expect(
      StoreSettingsUpdate.safeParse({ bankTransferInstructions: 'x'.repeat(2001) }).success,
    ).toBe(false);
    expect(StoreSettingsUpdate.safeParse({ bankTransferInstructions: null }).success).toBe(true);
  });
});

describe('shipping zones', () => {
  const rate = { name: 'Standard', amount: { amount: 15000, currency: 'NPR' } };
  it('take whole non-negative minor-unit rates and bounded lists', () => {
    expect(ShippingZoneCreate.safeParse({ name: 'Valley', rates: [rate] }).success).toBe(true);
    expect(
      ShippingZoneCreate.safeParse({
        name: 'Valley',
        rates: [{ ...rate, amount: { amount: -1, currency: 'NPR' } }],
      }).success,
    ).toBe(false);
    expect(
      ShippingZoneCreate.safeParse({ name: 'Valley', rates: Array(11).fill(rate) }).success,
    ).toBe(false);
    expect(ShippingZoneCreate.safeParse({ name: '' }).success).toBe(false);
    expect(ShippingZoneUpdate.safeParse({}).success).toBe(false);
    expect(ShippingZoneUpdate.safeParse({ rates: [] }).success).toBe(true);
  });
});
