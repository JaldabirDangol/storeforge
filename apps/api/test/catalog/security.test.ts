/**
 * Catalog security: function-level authorization per role (SEC-AUTHZ), object-level
 * authorization across stores (SEC-IDOR-01, 04, 05) and references to another store's rows
 * (SEC-TEN-04), against two businesses in one install.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { ROLE_PERMISSIONS } from '@storeforge/contracts';
import { AuthTestEnv, type Actor } from '../support/auth.js';
import {
  ADMIN,
  api,
  createTeam,
  must,
  npr,
  optionProduct,
  simpleProduct,
  type Team,
} from '../support/catalog.js';

const env = new AuthTestEnv();
let a: Team;
let b: Team;
let productB: { id: string; slug: string; variants: { id: string }[]; options: { id: string }[] };
let categoryB: { id: string; slug: string };

beforeAll(async () => {
  await env.start('multi');
  a = await createTeam(env, 'alpha');
  b = await createTeam(env, 'beta');
  categoryB = must(
    await api(env, b.owner, 'POST', '/categories', { name: 'Beta cat', slug: 'beta-cat' }),
    201,
  ).body as typeof categoryB;
  productB = must(
    await api(env, b.owner, 'POST', '/products', optionProduct({ slug: 'beta-product' })),
    201,
  ).body as typeof productB;
}, 180_000);

afterAll(async () => {
  await env.stop();
});

const roles = (): [string, Actor][] => [
  ['owner', a.owner],
  ['admin', a.admin],
  ['manager', a.manager],
  ['staff', a.staff],
];
const canWrite = (role: string) =>
  (ROLE_PERMISSIONS as Record<string, readonly string[]>)[role]!.includes('products:write');
const canRead = (role: string) =>
  (ROLE_PERMISSIONS as Record<string, readonly string[]>)[role]!.includes('products:read');

describe('SEC-AUTHZ catalog routes need a session and the right permission', () => {
  it('the role map gives owner, admin and manager both permissions, and staff neither', () => {
    expect(roles().map(([r]) => [r, canRead(r), canWrite(r)])).toEqual([
      ['owner', true, true],
      ['admin', true, true],
      ['manager', true, true],
      ['staff', false, false],
    ]);
  });

  it('every route is a 401 without a session', async () => {
    const id = crypto.randomUUID();
    const routes: [string, string][] = [
      ['GET', '/categories'],
      ['POST', '/categories'],
      ['GET', `/categories/${id}`],
      ['PATCH', `/categories/${id}`],
      ['POST', `/categories/${id}/publish`],
      ['POST', `/categories/${id}/unpublish`],
      ['DELETE', `/categories/${id}`],
      ['GET', '/products'],
      ['POST', '/products'],
      ['GET', `/products/${id}`],
      ['PATCH', `/products/${id}`],
      ['POST', `/products/${id}/publish`],
      ['POST', `/products/${id}/unpublish`],
      ['DELETE', `/products/${id}`],
      ['GET', `/products/${id}/variants`],
      ['POST', `/products/${id}/variants`],
      ['PATCH', `/products/${id}/variants/${id}`],
      ['DELETE', `/products/${id}/variants/${id}`],
      ['PATCH', `/products/${id}/options/${id}`],
    ];
    for (const [method, path] of routes) {
      const r = await env.call(method, `${ADMIN}${path}`, {
        body: method === 'GET' || method === 'DELETE' ? undefined : {},
      });
      expect(r.status, `${method} ${path}`).toBe(401);
    }
  });

  it.each(['owner', 'admin', 'manager', 'staff'])(
    '%s: reads and writes as the permission map says',
    async (role) => {
      const actor = roles().find(([r]) => r === role)![1];
      const write = canWrite(role);
      const read = canRead(role);
      const own = must(await api(env, a.owner, 'POST', '/products', simpleProduct()), 201).body;
      const cat = must(
        await api(env, a.owner, 'POST', '/categories', { name: `For ${role}` }),
        201,
      ).body;
      const attempts: [string, string, unknown, boolean][] = [
        ['GET', '/products', undefined, read],
        ['GET', `/products/${own.id}`, undefined, read],
        ['GET', `/products/${own.id}/variants`, undefined, read],
        ['GET', '/categories', undefined, read],
        ['GET', `/categories/${cat.id}`, undefined, read],
        ['POST', '/products', simpleProduct(), write],
        ['PATCH', `/products/${own.id}`, { title: `By ${role}` }, write],
        ['POST', `/products/${own.id}/publish`, undefined, write],
        ['POST', `/products/${own.id}/unpublish`, undefined, write],
        ['POST', '/categories', { name: `Made by ${role}` }, write],
        ['PATCH', `/categories/${cat.id}`, { name: `Edited by ${role}` }, write],
        ['POST', `/categories/${cat.id}/publish`, undefined, write],
        ['DELETE', `/products/${own.id}`, undefined, write],
        ['DELETE', `/categories/${cat.id}`, undefined, write],
      ];
      for (const [method, path, body, allowed] of attempts) {
        const r = await api(env, actor, method, path, body);
        if (allowed) expect(r.status, `${role} ${method} ${path}`).toBeLessThan(300);
        else expect(r.status, `${role} ${method} ${path}`).toBe(403);
      }
    },
  );

  it('a refused write changes nothing', async () => {
    const own = must(
      await api(env, a.owner, 'POST', '/products', simpleProduct({ title: 'Untouched' })),
      201,
    ).body;
    for (const [method, path, body] of [
      ['PATCH', `/products/${own.id}`, { title: 'Hacked' }],
      ['POST', `/products/${own.id}/publish`, undefined],
      ['DELETE', `/products/${own.id}`, undefined],
    ] as const) {
      expect((await api(env, a.staff, method, path, body)).status).toBe(403);
    }
    const after = must(await api(env, a.owner, 'GET', `/products/${own.id}`), 200).body;
    expect(after).toMatchObject({ title: 'Untouched', status: 'draft', version: 1 });
  });

  it('a mutating request from a foreign origin is refused', async () => {
    const r = await env.call('POST', `${ADMIN}/products`, {
      cookie: a.owner.cookie,
      body: simpleProduct(),
      origin: 'https://evil.example',
    });
    expect(r.status).toBe(403);
  });
});

describe('SEC-IDOR another store’s ids are 404 and nothing changes', () => {
  const snapshot = () =>
    env.sql(
      `select (select count(*) from app.product where tenant_id = $1) as products,
              (select count(*) from app.product_variant where tenant_id = $1) as variants,
              (select count(*) from app.category where tenant_id = $1) as categories,
              (select string_agg(title || version::text || status, ',' order by id) from app.product where tenant_id = $1) as titles,
              (select string_agg(name || slug, ',' order by id) from app.category where tenant_id = $1) as names`,
      [b.owner.businessId],
    );

  it('SEC-IDOR-01 get, update, publish, archive and delete of products', async () => {
    const before = await snapshot();
    const vid = productB.variants[0]!.id;
    const oid = productB.options[0]!.id;
    const attempts: [string, string, unknown][] = [
      ['GET', `/products/${productB.id}`, undefined],
      ['PATCH', `/products/${productB.id}`, { title: 'Stolen' }],
      ['POST', `/products/${productB.id}/publish`, undefined],
      ['POST', `/products/${productB.id}/unpublish`, undefined],
      ['DELETE', `/products/${productB.id}`, undefined],
      ['GET', `/products/${productB.id}/variants`, undefined],
      [
        'POST',
        `/products/${productB.id}/variants`,
        { price: npr(1), optionValues: { Size: 'S', Colour: 'Red' } },
      ],
      ['PATCH', `/products/${productB.id}/variants/${vid}`, { price: npr(1) }],
      ['DELETE', `/products/${productB.id}/variants/${vid}`, undefined],
      ['PATCH', `/products/${productB.id}/options/${oid}`, { name: 'Stolen' }],
    ];
    for (const role of ['owner', 'admin', 'manager'] as const) {
      for (const [method, path, body] of attempts) {
        const r = await api(env, a[role], method, path, body);
        expect(r.status, `${role} ${method} ${path}`).toBe(404);
        expect(r.body.code).toBe('NOT_FOUND');
      }
    }
    expect(await snapshot()).toEqual(before);
  });

  it('SEC-IDOR-01 get, update, publish and delete of categories', async () => {
    const before = await snapshot();
    for (const [method, path, body] of [
      ['GET', `/categories/${categoryB.id}`, undefined],
      ['PATCH', `/categories/${categoryB.id}`, { name: 'Stolen' }],
      ['POST', `/categories/${categoryB.id}/publish`, undefined],
      ['POST', `/categories/${categoryB.id}/unpublish`, undefined],
      ['DELETE', `/categories/${categoryB.id}`, undefined],
    ] as const) {
      const r = await api(env, a.owner, method, path, body);
      expect(r.status, `${method} ${path}`).toBe(404);
    }
    expect(await snapshot()).toEqual(before);
  });

  it('SEC-IDOR-01 lists hold only the caller’s rows, and a filter by B’s id finds nothing', async () => {
    const mine = must(
      await api(env, a.owner, 'POST', '/products', simpleProduct({ title: 'Only alpha' })),
      201,
    ).body;
    const list = must(await api(env, a.owner, 'GET', '/products?limit=100'), 200).body.data;
    expect(list.map((p: { id: string }) => p.id)).toContain(mine.id);
    expect(list.map((p: { slug: string }) => p.slug)).not.toContain('beta-product');
    const cats = must(await api(env, a.owner, 'GET', '/categories?limit=100'), 200).body.data;
    expect(cats.map((c: { slug: string }) => c.slug)).not.toContain('beta-cat');
    const filtered = must(
      await api(env, a.owner, 'GET', `/products?categoryId=${categoryB.id}`),
      200,
    );
    expect(filtered.body.data).toEqual([]);
  });

  it('SEC-IDOR-05 the 404 for another store’s id equals the 404 for a random id', async () => {
    const strip = (r: {
      status: number;
      body: Record<string, unknown>;
      headers: Record<string, unknown>;
    }) => ({
      status: r.status,
      body: { ...r.body, requestId: undefined },
      type: r.headers['content-type'],
    });
    for (const path of ['/products/', '/categories/']) {
      const foreign = await api(
        env,
        a.owner,
        'GET',
        `${path}${path === '/products/' ? productB.id : categoryB.id}`,
      );
      const random = await api(env, a.owner, 'GET', `${path}${crypto.randomUUID()}`);
      expect(strip(foreign)).toEqual(strip(random));
    }
    expect(productB.id).toMatch(
      /^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/,
    );
  });

  it('the same slug and SKU can exist in both stores', async () => {
    const sku = (await api(env, b.owner, 'GET', `/products/${productB.id}/variants`)).body.data[0]
      .sku as string;
    const r = must(
      await api(
        env,
        a.owner,
        'POST',
        '/products',
        simpleProduct({ slug: 'beta-product', variants: [{ price: npr(5), sku }] }),
      ),
      201,
    ).body;
    expect(r.slug).toBe('beta-product');
    expect(r.variants[0].sku).toBe(sku);
  });
});

describe('SEC-TEN-04 references to another store’s rows are refused', () => {
  it('a product cannot be put in B’s category (create and update)', async () => {
    const before = Number(
      (
        await env.sql('select count(*) as n from app.product where tenant_id = $1', [
          a.owner.businessId,
        ])
      )[0]!.n,
    );
    const create = await api(
      env,
      a.owner,
      'POST',
      '/products',
      simpleProduct({ categoryIds: [categoryB.id] }),
    );
    expect(create.status).toBe(422);
    expect(create.body.code).toBe('UNKNOWN_CATEGORY');
    expect(
      Number(
        (
          await env.sql('select count(*) as n from app.product where tenant_id = $1', [
            a.owner.businessId,
          ])
        )[0]!.n,
      ),
    ).toBe(before);
    const mine = must(await api(env, a.owner, 'POST', '/products', simpleProduct()), 201).body;
    const update = await api(env, a.owner, 'PATCH', `/products/${mine.id}`, {
      categoryIds: [categoryB.id],
    });
    expect(update.status).toBe(422);
    expect(
      await env.sql('select 1 from app.product_category where category_id = $1', [categoryB.id]),
    ).toEqual([]);
  });

  it('a category cannot take B’s category as its parent', async () => {
    const r = await api(env, a.owner, 'POST', '/categories', {
      name: 'Orphan',
      parentId: categoryB.id,
    });
    expect(r.status).toBe(422);
    expect(r.body.code).toBe('INVALID_PARENT');
  });

  it('the database refuses it even when the service check is skipped (composite foreign key)', async () => {
    const mine = must(await api(env, a.owner, 'POST', '/products', simpleProduct()), 201).body;
    await expect(
      env.sql(
        'insert into app.product_category (tenant_id, product_id, category_id) values ($1, $2, $3)',
        [a.owner.businessId, mine.id, categoryB.id],
      ),
    ).rejects.toThrow(/product_category_category_fk/);
    await expect(
      env.sql(
        'insert into app.product_variant (tenant_id, id, product_id, price_amount, currency) values ($1, gen_random_uuid(), $2, 1, $3)',
        [a.owner.businessId, productB.id, 'NPR'],
      ),
    ).rejects.toThrow(/product_variant_product_fk/);
  });
});

describe('mass assignment and tenant pinning', () => {
  it('tenantId, id and status in a body are refused, and the row lands in the caller’s store', async () => {
    for (const extra of [
      { tenantId: b.owner.businessId },
      { id: crypto.randomUUID() },
      { status: 'published' },
      { version: 5 },
    ]) {
      const r = await api(env, a.owner, 'POST', '/products', simpleProduct(extra));
      expect(r.status).toBe(422);
      expect(r.body.errors).toEqual([{ path: Object.keys(extra)[0], code: 'unrecognized_keys' }]);
    }
    const made = must(await api(env, a.owner, 'POST', '/products', simpleProduct()), 201).body;
    const [row] = await env.sql<{ tenant_id: string }>(
      'select tenant_id from app.product where id = $1',
      [made.id],
    );
    expect(row!.tenant_id).toBe(a.owner.businessId);
  });

  it('a staff member of A who knows B’s ids still acts only inside A', async () => {
    const r = await api(env, a.manager, 'GET', `/products/${productB.id}`);
    expect(r.status).toBe(404);
  });
});
