import type { ConfigContext, ExpoConfig } from 'expo/config';
import { redirectSystemPath } from '../../../app/+native-intent';
import { mapUrl } from '@/linking/map-url';

const STORE = 'https://shop.example.com';
const ORDER = '0b5c8d2e-1f6a-4c3b-9d7e-2a1b3c4d5e6f';

/** Every link the app must open, with the route it opens: app scheme and store web links. */
const links: [string, string][] = [
  ['storeforge://product/blue-kurta', '/product/blue-kurta'],
  ['storeforge://category/sarees', '/category/sarees'],
  [`storeforge://orders/${ORDER}`, `/orders/${ORDER}`],
  [`${STORE}/p/blue-kurta`, '/product/blue-kurta'],
  [`${STORE}/c/sarees`, '/category/sarees'],
  [`${STORE}/collections/festive`, '/category/festive?kind=collection'],
  [`${STORE}/orders/${ORDER}`, `/orders/${ORDER}`],
  [
    `${STORE}/orders/${ORDER}?payment=paid#tok_123-abc`,
    `/orders/${ORDER}?payment=paid&token=tok_123-abc`,
  ],
  [`${STORE}/orders/${ORDER}?payment=failed`, `/orders/${ORDER}?payment=failed`],
];

describe('incoming links (+native-intent)', () => {
  it.each(links)('cold start: %s opens %s', (url, route) => {
    expect(redirectSystemPath({ path: url, initial: true })).toBe(route);
  });

  it.each(links)('warm (app running): %s opens %s', (url, route) => {
    expect(redirectSystemPath({ path: url, initial: false })).toBe(route);
  });

  it('opens home for links the app has no screen for, or from other hosts', () => {
    for (const initial of [true, false]) {
      expect(redirectSystemPath({ path: `${STORE}/pages/returns`, initial })).toBe('/');
      expect(redirectSystemPath({ path: 'https://evil.example.com/p/x', initial })).toBe('/');
      expect(redirectSystemPath({ path: 'storeforge://admin', initial })).toBe('/');
      expect(redirectSystemPath({ path: '%%%', initial })).toBe('/');
    }
  });

  it('keeps an app path expo-router already resolved', () => {
    expect(redirectSystemPath({ path: '/product/blue-kurta', initial: false })).toBe(
      '/product/blue-kurta',
    );
    expect(mapUrl(`/orders/${ORDER}?payment=paid&token=t-1`, STORE)).toBe(
      `/orders/${ORDER}?payment=paid&token=t-1`,
    );
  });
});

describe('app links config (app.config.ts)', () => {
  function configWith(storeUrl: string | undefined): ExpoConfig {
    const saved = process.env.EXPO_PUBLIC_STORE_URL;
    if (storeUrl === undefined) delete process.env.EXPO_PUBLIC_STORE_URL;
    else process.env.EXPO_PUBLIC_STORE_URL = storeUrl;
    try {
      let build: ((context: ConfigContext) => ExpoConfig) | undefined;
      jest.isolateModules(() => {
        build = require('../../../app.config').default;
      });
      return build!({ config: {} } as ConfigContext);
    } finally {
      process.env.EXPO_PUBLIC_STORE_URL = saved;
    }
  }

  it('takes the associated domain and verified intent filters from EXPO_PUBLIC_STORE_URL', () => {
    const config = configWith('https://shop.himal.np');
    expect(config.scheme).toBe('storeforge');
    expect(config.ios?.associatedDomains).toEqual(['applinks:shop.himal.np']);
    const filter = config.android?.intentFilters?.[0];
    expect(filter?.autoVerify).toBe(true);
    expect(filter?.action).toBe('VIEW');
    expect(filter?.category).toEqual(expect.arrayContaining(['BROWSABLE', 'DEFAULT']));
    const prefixes = (Array.isArray(filter?.data) ? filter.data : []).map((d) => d.pathPrefix);
    expect(prefixes).toEqual(expect.arrayContaining(['/p/', '/c/', '/collections/', '/orders/']));
    for (const data of Array.isArray(filter?.data) ? filter.data : []) {
      expect(data).toMatchObject({ scheme: 'https', host: 'shop.himal.np' });
    }
  });

  it('adds no app links without an https store host', () => {
    for (const url of [undefined, 'http://shop.local:3000', 'not a url']) {
      const config = configWith(url);
      expect(config.ios?.associatedDomains).toBeUndefined();
      expect(config.android?.intentFilters).toBeUndefined();
    }
  });
});
