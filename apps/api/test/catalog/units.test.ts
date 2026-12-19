/** Unit tests for the catalog's pure helpers: slugs, If-Match, constraint mapping, LIKE escaping. */
import { describe, expect, it } from 'vitest';
import { likeContains } from '../../src/modules/catalog/keyset.js';
import {
  assertIfMatch,
  conflict,
  etagOf,
  mapConstraintError,
} from '../../src/modules/catalog/problems.js';
import { slugify } from '../../src/modules/catalog/slug.js';
import { ProblemException } from '../../src/platform/http/index.js';

describe('slugify', () => {
  it('lower-cases, folds accents and joins words with single hyphens', () => {
    expect(slugify('Pashmina Shawl')).toBe('pashmina-shawl');
    expect(slugify('  Crème   Brûlée!! ')).toBe('creme-brulee');
    expect(slugify('T-Shirt (Men) 2026')).toBe('t-shirt-men-2026');
    expect(slugify('A___B---C')).toBe('a-b-c');
  });

  it('cuts at 80 characters without a trailing hyphen', () => {
    const slug = slugify(`${'a'.repeat(79)} bbb`);
    expect(slug).toBe('a'.repeat(79));
    expect(slugify('word '.repeat(40)).length).toBeLessThanOrEqual(80);
    expect(slugify('word '.repeat(40)).endsWith('-')).toBe(false);
  });

  it('uses the fallback when nothing is left', () => {
    expect(slugify('नेपाली')).toBe('item');
    expect(slugify('***', 'product')).toBe('product');
    expect(slugify('')).toBe('item');
  });
});

describe('assertIfMatch', () => {
  it('passes without a header, with *, and with the current version', () => {
    expect(() => assertIfMatch(3, undefined)).not.toThrow();
    expect(() => assertIfMatch(3, '*')).not.toThrow();
    expect(() => assertIfMatch(3, etagOf(3))).not.toThrow();
    expect(() => assertIfMatch(3, 'W/"3"')).not.toThrow();
    expect(() => assertIfMatch(3, '"1", "3"')).not.toThrow();
  });

  it('is a 412 for any other value', () => {
    for (const header of ['"2"', '3', '""', 'W/"4"', 'garbage', '"3x"']) {
      try {
        assertIfMatch(3, header);
        expect.unreachable(header);
      } catch (err) {
        expect((err as ProblemException).problem).toMatchObject({
          status: 412,
          code: 'PRECONDITION_FAILED',
        });
      }
    }
  });
});

describe('mapConstraintError', () => {
  const taken = conflict('SLUG_TAKEN', 'taken');

  it('maps a unique violation by constraint name, also behind a wrapper error', () => {
    const pg = Object.assign(new Error('dup'), { code: '23505', constraint: 'product_slug_key' });
    expect(() => mapConstraintError(pg, { product_slug_key: taken })).toThrow(taken);
    const wrapped = Object.assign(new Error('Failed query'), { cause: pg });
    expect(() => mapConstraintError(wrapped, { product_slug_key: taken })).toThrow(taken);
  });

  it('rethrows anything else untouched', () => {
    const other = Object.assign(new Error('dup'), { code: '23505', constraint: 'other_key' });
    expect(() => mapConstraintError(other, { product_slug_key: taken })).toThrow(other);
    const fk = Object.assign(new Error('fk'), { code: '23503', constraint: 'product_slug_key' });
    expect(() => mapConstraintError(fk, { product_slug_key: taken })).toThrow(fk);
    expect(() => mapConstraintError(new Error('boom'), {})).toThrow('boom');
  });
});

describe('likeContains', () => {
  it('escapes LIKE wildcards in user text', () => {
    expect(likeContains('50%_off\\')).toBe('%50\\%\\_off\\\\%');
    expect(likeContains('plain')).toBe('%plain%');
  });
});
