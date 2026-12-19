import 'reflect-metadata';
import { Controller, Get, Query } from '@nestjs/common';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { PageQuery, ProblemDetails, pageOf, sortParam } from '@storeforge/contracts';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { z } from 'zod';
import { Public } from '../src/platform/auth/decorators.js';
import { ProblemException, buildPage, cursorCodec } from '../src/platform/http/index.js';
import { createTestApp } from './support/app.js';
import { testConfig } from './support/config.js';

const Item = z.object({ id: z.number().int(), name: z.string() });
type Item = z.infer<typeof Item>;
const ITEMS: Item[] = Array.from({ length: 7 }, (_, i) => ({ id: i + 1, name: `item-${7 - i}` }));

const ItemListQuery = PageQuery.extend({ sort: sortParam(['id', 'name'], 'id') });
const itemCursors = cursorCodec(
  'test.items',
  z.tuple([z.union([z.number(), z.string()]), z.number()]),
);

/** A list endpoint over an in-memory table, written the way a real one is. */
/** Test-only routes, public: they exercise the platform layer without a staff session. */
@Public()
@Controller('__test/items')
class ListTestController {
  @Get()
  list(@Query({ schema: ItemListQuery }) query: z.infer<typeof ItemListQuery>) {
    const { field, direction } = query.sort;
    const sign = direction === 'asc' ? 1 : -1;
    const compare = (a: Item, b: Item) =>
      sign * (a[field] < b[field] ? -1 : a[field] > b[field] ? 1 : 0) || a.id - b.id;
    const after = itemCursors.decode(query.cursor);
    const sorted = [...ITEMS].sort(compare);
    // Keyset: the rows strictly after the cursor's (sort value, id).
    const rows = (
      after === undefined
        ? sorted
        : sorted.filter((r) => compare(r, { id: after[1], name: String(after[0]) }) > 0)
    ).slice(0, query.limit + 1);
    return buildPage(
      rows,
      query.limit,
      (r) => [r[field], r.id] as [number | string, number],
      itemCursors,
    );
  }
}

let app: NestExpressApplication;
const http = () => request(app.getHttpServer());

beforeAll(async () => {
  app = await createTestApp(testConfig(), [ListTestController]);
});

afterAll(async () => {
  await app?.close();
});

describe('cursorCodec', () => {
  const codec = cursorCodec('admin.orders', z.tuple([z.iso.datetime(), z.uuid()]));
  const key: [string, string] = [
    '2026-12-19T10:00:00.000Z',
    '0193f9a0-0000-7000-8000-000000000001',
  ];

  it('round-trips a key through an opaque base64url cursor', () => {
    const cursor = codec.encode(key);
    expect(cursor).toMatch(/^[A-Za-z0-9_-]+$/);
    expect(codec.decode(cursor)).toEqual(key);
    expect(codec.decode(undefined)).toBeUndefined();
  });

  it('rejects malformed cursors, edited keys and cursors from another list with 422', () => {
    const other = cursorCodec('admin.products', z.tuple([z.iso.datetime(), z.uuid()]));
    const forge = (value: unknown) => Buffer.from(JSON.stringify(value)).toString('base64url');
    const bad = [
      'not base64!',
      'bm90IGpzb24',
      forge({ v: 1, s: 'admin.orders', k: ['yesterday', 'x'] }),
      forge({ v: 2, s: 'admin.orders', k: key }),
      forge({ v: 1, s: 'admin.orders', k: key, extra: 1 }),
      forge([1, 2]),
      other.encode(key),
    ];
    for (const cursor of bad) {
      let error: unknown;
      try {
        codec.decode(cursor);
      } catch (err) {
        error = err;
      }
      expect(error, cursor).toBeInstanceOf(ProblemException);
      expect((error as ProblemException).problem).toMatchObject({
        status: 422,
        code: 'INVALID_CURSOR',
      });
    }
  });

  it('refuses to encode a key that does not match its schema', () => {
    expect(() => codec.encode(['nope', 'nope'] as unknown as [string, string])).toThrow();
  });
});

describe('buildPage', () => {
  const codec = cursorCodec('t', z.number());
  it('drops the extra row and points the cursor at the last returned row', () => {
    const page = buildPage([1, 2, 3], 2, (n) => n, codec);
    expect(page.data).toEqual([1, 2]);
    expect(page.page.hasMore).toBe(true);
    expect(codec.decode(page.page.nextCursor!)).toBe(2);
  });

  it('ends the list with a null cursor', () => {
    expect(buildPage([1, 2], 2, (n) => n, codec)).toEqual({
      data: [1, 2],
      page: { nextCursor: null, hasMore: false },
    });
    expect(buildPage([], 2, (n) => n, codec).page).toEqual({ nextCursor: null, hasMore: false });
  });
});

describe('a list endpoint', () => {
  const ItemPage = pageOf(Item);

  it('walks every row exactly once, in order, then stops', async () => {
    const seen: number[] = [];
    let cursor: string | null = null;
    for (let i = 0; i < 10; i += 1) {
      const res: request.Response = await http()
        .get('/api/v1/__test/items')
        .query({ limit: 3, ...(cursor ? { cursor } : {}) })
        .expect(200);
      const page = ItemPage.parse(res.body);
      seen.push(...page.data.map((r) => r.id));
      cursor = page.page.nextCursor;
      if (!page.page.hasMore) break;
    }
    expect(seen).toEqual([1, 2, 3, 4, 5, 6, 7]);
    expect(cursor).toBeNull();
  });

  it('sorts by an allowlisted field, descending with a leading minus', async () => {
    const res = await http().get('/api/v1/__test/items?sort=-id&limit=2').expect(200);
    expect(res.body.data.map((r: Item) => r.id)).toEqual([7, 6]);
    const byName = await http().get('/api/v1/__test/items?sort=name&limit=2').expect(200);
    expect(byName.body.data.map((r: Item) => r.name)).toEqual(['item-1', 'item-2']);
  });

  it('SEC-INPUT-02 answers a sort field off the allowlist, a bad limit and a bad cursor with 422', async () => {
    for (const [query, code] of [
      ['sort=password', 'VALIDATION_FAILED'],
      ['sort=-tenantId', 'VALIDATION_FAILED'],
      ['limit=1000', 'VALIDATION_FAILED'],
      ['cursor=%27%20or%201%3D1--', 'INVALID_CURSOR'],
      ['cursor=eyJ2IjoxfQ', 'INVALID_CURSOR'],
    ] as const) {
      const res = await http().get(`/api/v1/__test/items?${query}`);
      expect(res.status, query).toBe(422);
      expect(ProblemDetails.parse(res.body).code, query).toBe(code);
    }
  });
});
