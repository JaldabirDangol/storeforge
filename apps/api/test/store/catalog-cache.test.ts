/**
 * Storefront listings and filters are cached until the store's catalog revision moves
 * (migration 0028). Every kind of catalog change must show on the next read, in that store only.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { AuthTestEnv } from '../support/auth.js';
import { api, createTeam, must, npr, simpleProduct, type Team } from '../support/catalog.js';

const env = new AuthTestEnv();
const hostA = 'cache-a.test.example';
const hostB = 'cache-b.test.example';
let a: Team;
let b: Team;
let categoryId: string;
let productId: string;
let variantId: string;

/* eslint-disable @typescript-eslint/no-explicit-any */
const admin = async (method: string, path: string, data?: object, status = 200): Promise<any> =>
  must(await api(env, a.owner, method as 'POST', path, data), status).body;

const shawls = async (query = '', host = hostA): Promise<any> =>
  must(
    await env.call('GET', `/api/v1/store/categories/shawls${query}`, { host, origin: null }),
    200,
  ).body;

const revision = async (team: Team) =>
  Number(
    (
      await env.sql(`select revision from app.catalog_revision where tenant_id = $1`, [
        team.owner.businessId,
      ])
    )[0]?.revision ?? 0,
  );

beforeAll(async () => {
  await env.start('multi');
  a = await createTeam(env, 'cacha');
  b = await createTeam(env, 'cachb');
  await env.sql(
    `insert into app.tenant_domain (tenant_id, host, verified_at) values ($1, $2, now()), ($3, $4, now())`,
    [a.owner.businessId, hostA, b.owner.businessId, hostB],
  );
  categoryId = (await admin('POST', '/categories', { name: 'Shawls', published: true }, 201)).id;
  must(await api(env, b.owner, 'POST', '/categories', { name: 'Shawls', published: true }), 201);
  const made = await admin(
    'POST',
    '/products',
    simpleProduct({
      title: 'Wool Shawl',
      categoryIds: [categoryId],
      variants: [{ price: npr(500) }],
    }),
    201,
  );
  productId = made.id;
  variantId = made.variants[0].id;
}, 240_000);

afterAll(async () => {
  await env.stop();
});

describe('cached listings', () => {
  it('show publishing, price, title, category and unpublishing changes at once', async () => {
    expect((await shawls()).total).toBe(0);
    await admin('POST', `/products/${productId}/publish`);
    expect((await shawls()).data[0].priceFrom.amount).toBe(500);
    expect((await shawls()).facets.price.min.amount).toBe(500);

    await admin('PATCH', `/products/${productId}/variants/${variantId}`, { price: npr(900) });
    expect((await shawls()).data[0].priceFrom.amount).toBe(900);
    expect((await shawls()).facets.price.min.amount).toBe(900);

    await admin('PATCH', `/products/${productId}`, { title: 'Warm Shawl' });
    expect((await shawls()).data[0].title).toBe('Warm Shawl');

    await admin('PATCH', `/products/${productId}`, { categoryIds: [] });
    expect((await shawls()).total).toBe(0);
    await admin('PATCH', `/products/${productId}`, { categoryIds: [categoryId] });
    expect((await shawls()).total).toBe(1);

    await admin('POST', `/products/${productId}/unpublish`);
    expect(await shawls()).toMatchObject({ total: 0, data: [], facets: { price: null } });
  });

  it('read stock live', async () => {
    await admin('POST', `/products/${productId}/publish`);
    expect((await shawls()).data[0].inStock).toBe(false);
    const before = await revision(a);
    await admin(
      'POST',
      `/inventory/variants/${variantId}/adjustments`,
      { delta: 2, reason: 'received' },
      201,
    );
    expect(await revision(a)).toBe(before);
    expect((await shawls()).data[0].inStock).toBe(true);
    expect((await shawls('?inStock=true')).total).toBe(1);
  });

  it('are kept and versioned per store', async () => {
    const before = await revision(b);
    expect((await shawls('', hostB)).total).toBe(0);
    await admin('PATCH', `/products/${productId}`, { title: 'Only Ours' });
    expect(await revision(b)).toBe(before);
    expect((await shawls('', hostB)).total).toBe(0);
  });

  it('move the revision once for a transaction that changes many rows', async () => {
    const before = await revision(a);
    await env.sql(`update app.product_variant set position = position where tenant_id = $1`, [
      a.owner.businessId,
    ]);
    await env.sql(`update app.product set title = title where tenant_id = $1`, [
      a.owner.businessId,
    ]);
    expect(await revision(a)).toBe(before + 2);
  });
});
