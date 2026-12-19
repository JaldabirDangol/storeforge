/**
 * Behind Caddy a compressed response carries `ETag: "3-zstd"`, and the dashboard sends that back
 * as `If-Match`. It has to match version 3, and a stale version still has to be refused.
 */
import { describe, expect, it } from 'vitest';
import { assertIfMatch as product } from '../../src/modules/catalog/problems.js';
import { assertIfMatch as setting } from '../../src/modules/settings/problems.js';

describe('If-Match behind a compressing proxy', () => {
  it.each(['"3"', '"3-gzip"', '"3-zstd"', 'W/"3"', '"1", "3-br"', '*'])('accepts %s', (tag) => {
    expect(() => product(3, tag)).not.toThrow();
    expect(() => setting(3, tag, 'settings')).not.toThrow();
  });

  it.each(['"2"', '"2-gzip"', '"33"', '"3-evil"'])('refuses %s', (tag) => {
    expect(() => product(3, tag)).toThrow();
    expect(() => setting(3, tag, 'settings')).toThrow();
  });
});
