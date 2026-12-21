import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import {
  HealthStatus,
  IDEMPOTENCY_KEY_PATTERN,
  MAX_PAGE_LIMIT,
  Money,
  PageQuery,
  ProblemDetails,
  Storefront,
  pageOf,
  sortParam,
  type Page,
} from '../src/index.js';
import { DEFAULT_APPEARANCE } from '../src/appearance.js';

describe('ProblemDetails', () => {
  it('accepts the example from the API conventions', () => {
    const parsed = ProblemDetails.parse({
      type: 'https://docs.example.com/errors/insufficient-stock',
      title: 'Not enough stock',
      status: 409,
      code: 'INSUFFICIENT_STOCK',
      detail: 'Only 2 left of Blue / M',
      errors: [{ path: 'items[0].quantity', code: 'too_big' }],
      requestId: '01JF0000000000000000000000',
    });
    expect(parsed.errors).toHaveLength(1);
  });

  it('rejects a success status and a lower-case code', () => {
    const base = { type: 'about:blank', title: 'x', requestId: 'r' };
    expect(ProblemDetails.safeParse({ ...base, status: 200, code: 'OK' }).success).toBe(false);
    expect(ProblemDetails.safeParse({ ...base, status: 400, code: 'bad' }).success).toBe(false);
  });
});

describe('Money', () => {
  it('accepts integer minor units with a 3-letter currency', () => {
    expect(Money.parse({ amount: 125000, currency: 'NPR' })).toEqual({
      amount: 125000,
      currency: 'NPR',
    });
  });

  it('rejects fractions and bad currency codes', () => {
    expect(Money.safeParse({ amount: 12.5, currency: 'NPR' }).success).toBe(false);
    expect(Money.safeParse({ amount: 1, currency: 'npr' }).success).toBe(false);
    expect(Money.safeParse({ amount: 1, currency: 'NPRS' }).success).toBe(false);
  });
});

describe('PageQuery', () => {
  it('defaults the limit and coerces strings from the query string', () => {
    expect(PageQuery.parse({})).toEqual({ limit: 25 });
    expect(PageQuery.parse({ limit: '50', cursor: 'abc' })).toEqual({ limit: 50, cursor: 'abc' });
  });

  it('caps the limit at 100', () => {
    expect(PageQuery.safeParse({ limit: String(MAX_PAGE_LIMIT) }).success).toBe(true);
    expect(PageQuery.safeParse({ limit: '101' }).success).toBe(false);
    expect(PageQuery.safeParse({ limit: '0' }).success).toBe(false);
  });
});

describe('pageOf', () => {
  it('builds a list response schema', () => {
    const MoneyPage = pageOf(Money);
    const body: Page<Money> = {
      data: [{ amount: 1, currency: 'USD' }],
      page: { nextCursor: null, hasMore: false },
    };
    expect(MoneyPage.parse(body)).toEqual(body);
    expect(
      MoneyPage.safeParse({ data: [{ amount: 1.5, currency: 'USD' }], page: body.page }).success,
    ).toBe(false);
  });
});

describe('HealthStatus', () => {
  it('accepts live and ready bodies', () => {
    expect(HealthStatus.parse({ status: 'ok' })).toEqual({ status: 'ok' });
    expect(HealthStatus.parse({ status: 'ok', checks: { database: 'ok' } }).checks).toEqual({
      database: 'ok',
    });
    expect(HealthStatus.safeParse({ status: 'down' }).success).toBe(false);
  });

  it('converts to JSON Schema for the OpenAPI document', () => {
    const schema = z.toJSONSchema(HealthStatus) as {
      $ref?: string;
      $defs?: Record<string, { properties?: Record<string, unknown> }>;
    };
    expect(schema.$ref).toBe('#/$defs/HealthStatus');
    expect(Object.keys(schema.$defs?.HealthStatus?.properties ?? {})).toEqual(['status', 'checks']);
  });
});

describe('sortParam', () => {
  const Sort = sortParam(['createdAt', 'total'], '-createdAt');

  it('parses field and -field into a direction, with a default', () => {
    expect(Sort.parse('total')).toEqual({ field: 'total', direction: 'asc' });
    expect(Sort.parse('-total')).toEqual({ field: 'total', direction: 'desc' });
    expect(Sort.parse(undefined)).toEqual({ field: 'createdAt', direction: 'desc' });
  });

  it('rejects fields off the allowlist and malformed values', () => {
    for (const bad of ['password', '-tenantId', '--total', 'total,createdAt', '', '+total']) {
      expect(Sort.safeParse(bad).success, bad).toBe(false);
    }
  });

  it('extends PageQuery for a list endpoint', () => {
    const Query = PageQuery.extend({ sort: Sort });
    expect(Query.parse({ limit: '10', sort: '-total' })).toEqual({
      limit: 10,
      sort: { field: 'total', direction: 'desc' },
    });
  });
});

describe('IDEMPOTENCY_KEY_PATTERN', () => {
  it('accepts UUIDs and visible ASCII up to 255 characters', () => {
    expect(IDEMPOTENCY_KEY_PATTERN.test('0193f9a0-0000-7000-8000-000000000001')).toBe(true);
    expect(IDEMPOTENCY_KEY_PATTERN.test('k'.repeat(255))).toBe(true);
  });

  it('rejects empty, too long, spaces, control and non-ASCII characters', () => {
    for (const bad of ['', 'k'.repeat(256), 'a b', 'a\nb', 'clé']) {
      expect(IDEMPOTENCY_KEY_PATTERN.test(bad), bad).toBe(false);
    }
  });
});

describe('Storefront', () => {
  const store = {
    name: 'Himal Sample Store',
    logoUrl: null,
    brandColor: null,
    headingFont: null,
    theme: null,
    promo: null,
    categories: [],
    footerLinks: [],
    appearance: DEFAULT_APPEARANCE,
    contact: { phone: '+977 0000000000', email: 'hello@example.com' },
    social: [],
    returnsUrl: null,
    pages: [],
    analytics: { gaMeasurementId: null, metaPixelId: null },
  };

  it('accepts a store with only the fields that have data', () => {
    expect(Storefront.parse(store)).toEqual(store);
  });

  it('drops undeclared fields from a response, so internals cannot leak', () => {
    const parsed = Storefront.parse({
      ...store,
      tenantId: 'x',
      contact: { ...store.contact, x: 1 },
    });
    expect(Object.keys(parsed).sort()).toEqual([
      'analytics',
      'appearance',
      'brandColor',
      'categories',
      'contact',
      'footerLinks',
      'headingFont',
      'logoUrl',
      'name',
      'pages',
      'promo',
      'returnsUrl',
      'social',
      'theme',
    ]);
    expect(parsed.contact).toEqual(store.contact);
  });

  it('rejects a colour that is not #rrggbb', () => {
    expect(Storefront.safeParse({ ...store, brandColor: 'red' }).success).toBe(false);
  });
});
