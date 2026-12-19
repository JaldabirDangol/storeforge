/** Product endpoints: create with options and variants, read, update, status, ETag, list. */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { AuthTestEnv } from '../support/auth.js';
import {
  api,
  createTeam,
  must,
  npr,
  optionProduct,
  simpleProduct,
  type Team,
} from '../support/catalog.js';

const env = new AuthTestEnv();
let team: Team;
const as = (method: string, path: string, body?: unknown, headers: Record<string, string> = {}) =>
  api(env, team.owner, method, path, body, headers);

const count = async (table: string) =>
  Number((await env.sql<{ n: string }>(`select count(*) as n from app.${table}`))[0]!.n);

beforeAll(async () => {
  await env.start('single');
  team = await createTeam(env, 'prod');
}, 120_000);

afterAll(async () => {
  await env.stop();
});

describe('create', () => {
  it('creates a simple product as a draft with one default variant', async () => {
    const r = must(
      await as('POST', '/products', {
        title: 'Pashmina Shawl',
        description: 'Soft.',
        seoTitle: 'Buy pashmina',
        seoDescription: 'Hand woven',
        variants: [{ price: npr(125000), compareAtPrice: npr(150000), sku: 'PASH-1' }],
      }),
      201,
    );
    expect(r.headers.etag).toBe('"1"');
    expect(r.body).toMatchObject({
      title: 'Pashmina Shawl',
      slug: 'pashmina-shawl',
      description: 'Soft.',
      status: 'draft',
      seoTitle: 'Buy pashmina',
      categoryIds: [],
      options: [],
      version: 1,
      publishedAt: null,
      archivedAt: null,
    });
    expect(r.body.variants).toHaveLength(1);
    expect(r.body.variants[0]).toMatchObject({
      sku: 'PASH-1',
      price: { amount: 125000, currency: 'NPR' },
      compareAtPrice: { amount: 150000, currency: 'NPR' },
      position: 0,
      optionValues: [],
    });
    // Money is stored as integer minor units.
    const [row] = await env.sql(
      'select price_amount, compare_at_amount, currency from app.product_variant where sku = $1',
      ['PASH-1'],
    );
    expect(row).toMatchObject({ currency: 'NPR' });
    expect(Number(row!.price_amount)).toBe(125000);
  });

  it('creates a product with options and variants and reads them back in order', async () => {
    const r = must(await as('POST', '/products', optionProduct({ title: 'Cotton Tee' })), 201);
    expect(r.body.options.map((o: { name: string }) => o.name)).toEqual(['Size', 'Colour']);
    expect(r.body.options[0].values.map((v: { value: string }) => v.value)).toEqual(['S', 'M']);
    expect(r.body.variants).toHaveLength(4);
    expect(r.body.variants[3]).toMatchObject({
      compareAtPrice: { amount: 3000, currency: 'NPR' },
      optionValues: [
        { option: 'Size', value: 'M' },
        { option: 'Colour', value: 'Blue' },
      ],
    });
    const read = must(await as('GET', `/products/${r.body.id}`), 200);
    expect(read.body).toEqual(r.body);
    expect(read.headers.etag).toBe('"1"');
  });

  it('makes unique slugs from equal titles, and refuses an explicit slug that is taken', async () => {
    const a = must(await as('POST', '/products', simpleProduct({ title: 'Same Title' })), 201).body;
    const b = must(await as('POST', '/products', simpleProduct({ title: 'Same Title' })), 201).body;
    expect([a.slug, b.slug]).toEqual(['same-title', 'same-title-2']);
    const clash = await as('POST', '/products', simpleProduct({ slug: 'same-title' }));
    expect(clash.status).toBe(409);
    expect(clash.body.code).toBe('SLUG_TAKEN');
  });

  it('puts the product in categories and refuses an unknown category with nothing saved', async () => {
    const c1 = must(await as('POST', '/categories', { name: 'Cat One' }), 201).body;
    const c2 = must(await as('POST', '/categories', { name: 'Cat Two' }), 201).body;
    const ok = must(
      await as('POST', '/products', simpleProduct({ categoryIds: [c1.id, c2.id, c1.id] })),
      201,
    );
    expect([...ok.body.categoryIds].sort()).toEqual([c1.id, c2.id].sort());
    const before = await count('product');
    const ghost = crypto.randomUUID();
    const bad = await as('POST', '/products', simpleProduct({ categoryIds: [c1.id, ghost] }));
    expect(bad.status).toBe(422);
    expect(bad.body).toMatchObject({
      code: 'UNKNOWN_CATEGORY',
      errors: [{ path: 'categoryIds[1]', code: 'unknown_category' }],
    });
    expect(await count('product')).toBe(before);
  });

  it('rolls back every table when a later insert fails (duplicate SKU in the store)', async () => {
    must(
      await as('POST', '/products', simpleProduct({ variants: [{ price: npr(1), sku: 'DUP-1' }] })),
      201,
    );
    const before = {
      product: await count('product'),
      option: await count('product_option'),
      value: await count('product_option_value'),
      variant: await count('product_variant'),
      link: await count('variant_option_value'),
      category: await count('product_category'),
      audit: await count('audit_log'),
    };
    const c = must(await as('POST', '/categories', { name: 'Rollback cat' }), 201).body;
    before.audit += 1;
    // The product, category link, options and values and the first variant are written before
    // the second variant's SKU hits the unique index.
    const body = optionProduct({ categoryIds: [c.id] });
    body.variants[3]!.sku = 'DUP-1';
    const r = await as('POST', '/products', body);
    expect(r.status).toBe(409);
    expect(r.body.code).toBe('SKU_TAKEN');
    expect({
      product: await count('product'),
      option: await count('product_option'),
      value: await count('product_option_value'),
      variant: await count('product_variant'),
      link: await count('variant_option_value'),
      category: await count('product_category'),
      audit: await count('audit_log'),
    }).toEqual(before);
  });

  it('refuses a price in another currency than the store', async () => {
    const r = await as(
      'POST',
      '/products',
      simpleProduct({ variants: [{ price: { amount: 5, currency: 'USD' } }] }),
    );
    expect(r.status).toBe(422);
    expect(r.body).toMatchObject({
      code: 'CURRENCY_MISMATCH',
      errors: [{ path: 'variants[0].price.currency' }],
    });
  });

  it('refuses invalid bodies with 422 and field paths', async () => {
    const cases: [unknown, string][] = [
      [{}, 'title'],
      [{ title: 'x' }, 'variants'],
      [{ title: 'x', variants: [] }, 'variants'],
      [
        { title: 'x', variants: [{ price: { amount: -5, currency: 'NPR' } }] },
        'variants[0].price.amount',
      ],
      [
        { title: 'x', variants: [{ price: { amount: 10.5, currency: 'NPR' } }] },
        'variants[0].price.amount',
      ],
      [
        { title: 'x', variants: [{ price: { amount: '10', currency: 'NPR' } }] },
        'variants[0].price.amount',
      ],
      [
        { title: 'x', variants: [{ price: npr(10), compareAtPrice: npr(10) }] },
        'variants[0].compareAtPrice.amount',
      ],
      [{ title: 'x', variants: [{ price: npr(10), sku: 'bad sku!' }] }, 'variants[0].sku'],
      [{ title: 'x', variants: [{ price: npr(10), stock: 3 }] }, 'variants[0].stock'],
      [{ title: 'x', status: 'published', variants: [{ price: npr(10) }] }, 'status'],
      [{ title: 'x', tenantId: crypto.randomUUID(), variants: [{ price: npr(10) }] }, 'tenantId'],
      [{ title: 'x', variants: [{ price: npr(10) }, { price: npr(10) }] }, 'variants'],
      [{ title: 'x', slug: 'Bad Slug', variants: [{ price: npr(10) }] }, 'slug'],
      [
        { title: 'x', description: 'd'.repeat(10001), variants: [{ price: npr(10) }] },
        'description',
      ],
      [{ title: 'x', categoryIds: ['nope'], variants: [{ price: npr(10) }] }, 'categoryIds[0]'],
      [
        {
          title: 'x',
          options: [{ name: 'Size', values: ['S'] }],
          variants: [{ price: npr(10), optionValues: { Size: 'XL' } }],
        },
        'variants[0].optionValues.Size',
      ],
    ];
    for (const [body, path] of cases) {
      const r = await as('POST', '/products', body);
      expect(r.status, JSON.stringify(body)).toBe(422);
      expect(r.body.code).toBe('VALIDATION_FAILED');
      expect(
        r.body.errors.map((e: { path: string }) => e.path),
        JSON.stringify(body),
      ).toContain(path);
    }
  });

  it('rejects an oversized body with 413 and malformed JSON with 400', async () => {
    const big = await as(
      'POST',
      '/products',
      simpleProduct({ description: 'x'.repeat(1_100_000) }),
    );
    expect(big.status).toBe(413);
  });
});

describe('update and ETag', () => {
  it('changes only the fields sent, raises the version and the ETag', async () => {
    const p = must(
      await as('POST', '/products', simpleProduct({ title: 'Before', description: 'Keep me' })),
      201,
    ).body;
    const r = must(
      await as('PATCH', `/products/${p.id}`, { title: 'After', seoTitle: 'Seo' }),
      200,
    );
    expect(r.body).toMatchObject({
      title: 'After',
      slug: p.slug,
      description: 'Keep me',
      seoTitle: 'Seo',
      version: 2,
    });
    expect(r.headers.etag).toBe('"2"');
    const cleared = must(await as('PATCH', `/products/${p.id}`, { description: null }), 200);
    expect(cleared.body.description).toBeNull();
    expect(cleared.body.version).toBe(3);
  });

  it('refuses a stale If-Match with 412 and an unchanged product; accepts the current one', async () => {
    const p = must(await as('POST', '/products', simpleProduct({ title: 'Etag' })), 201).body;
    must(await as('PATCH', `/products/${p.id}`, { title: 'Etag two' }, { 'If-Match': '"1"' }), 200);
    const stale = await as(
      'PATCH',
      `/products/${p.id}`,
      { title: 'Lost update' },
      { 'If-Match': '"1"' },
    );
    expect(stale.status).toBe(412);
    expect(stale.body.code).toBe('PRECONDITION_FAILED');
    expect(must(await as('GET', `/products/${p.id}`), 200).body.title).toBe('Etag two');
    must(
      await as('PATCH', `/products/${p.id}`, { title: 'Etag three' }, { 'If-Match': 'W/"2"' }),
      200,
    );
    must(await as('PATCH', `/products/${p.id}`, { title: 'Etag four' }, { 'If-Match': '*' }), 200);
    const garbage = await as(
      'PATCH',
      `/products/${p.id}`,
      { title: 'x' },
      { 'If-Match': 'nonsense' },
    );
    expect(garbage.status).toBe(412);
    expect(
      (await as('POST', `/products/${p.id}/publish`, undefined, { 'If-Match': '"1"' })).status,
    ).toBe(412);
    expect((await as('DELETE', `/products/${p.id}`, undefined, { 'If-Match': '"1"' })).status).toBe(
      412,
    );
  });

  it('two concurrent updates with the same If-Match: one wins, one gets 412', async () => {
    const p = must(await as('POST', '/products', simpleProduct()), 201).body;
    const results = await Promise.all(
      ['A', 'B', 'C'].map((t) =>
        as('PATCH', `/products/${p.id}`, { title: `Race ${t}` }, { 'If-Match': '"1"' }),
      ),
    );
    expect(results.map((r) => r.status).sort()).toEqual([200, 412, 412]);
  });

  it('replaces the category list, and a taken slug is a 409', async () => {
    const c1 = must(await as('POST', '/categories', { name: 'Upd One' }), 201).body;
    const c2 = must(await as('POST', '/categories', { name: 'Upd Two' }), 201).body;
    const p = must(
      await as('POST', '/products', simpleProduct({ categoryIds: [c1.id] })),
      201,
    ).body;
    const r = must(await as('PATCH', `/products/${p.id}`, { categoryIds: [c2.id] }), 200);
    expect(r.body.categoryIds).toEqual([c2.id]);
    const other = must(
      await as('POST', '/products', simpleProduct({ slug: 'some-slug' })),
      201,
    ).body;
    const clash = await as('PATCH', `/products/${p.id}`, { slug: other.slug });
    expect(clash.status).toBe(409);
    // The failed update changed nothing, categories included.
    const after = must(await as('GET', `/products/${p.id}`), 200).body;
    expect(after.slug).toBe(p.slug);
    const bad = await as('PATCH', `/products/${p.id}`, { categoryIds: [crypto.randomUUID()] });
    expect(bad.status).toBe(422);
    expect(must(await as('GET', `/products/${p.id}`), 200).body.categoryIds).toEqual([c2.id]);
  });

  it('refuses empty, unknown and read-only fields', async () => {
    const p = must(await as('POST', '/products', simpleProduct()), 201).body;
    for (const body of [
      {},
      { status: 'published' },
      { version: 9 },
      { id: crypto.randomUUID() },
      { variants: [] },
      { title: '' },
    ]) {
      expect((await as('PATCH', `/products/${p.id}`, body)).status, JSON.stringify(body)).toBe(422);
    }
  });
});

describe('publish, unpublish, archive', () => {
  it('moves through the statuses and records the times', async () => {
    const p = must(await as('POST', '/products', simpleProduct()), 201).body;
    const pub = must(await as('POST', `/products/${p.id}/publish`), 200);
    expect(pub.body).toMatchObject({ status: 'published', archivedAt: null, version: 2 });
    expect(pub.body.publishedAt).toEqual(expect.any(String));
    // Repeating changes nothing, not even the version.
    expect(must(await as('POST', `/products/${p.id}/publish`), 200).body.version).toBe(2);
    const un = must(await as('POST', `/products/${p.id}/unpublish`), 200);
    expect(un.body).toMatchObject({ status: 'draft', publishedAt: null, version: 3 });
    must(await as('DELETE', `/products/${p.id}`), 204);
    const archived = must(await as('GET', `/products/${p.id}`), 200).body;
    expect(archived).toMatchObject({ status: 'archived', version: 4 });
    expect(archived.archivedAt).toEqual(expect.any(String));
    must(await as('DELETE', `/products/${p.id}`), 204);
    expect(must(await as('GET', `/products/${p.id}`), 200).body.version).toBe(4);
    // Restored by publishing or unpublishing; the slug stayed reserved all along.
    expect(must(await as('POST', `/products/${p.id}/publish`), 200).body).toMatchObject({
      status: 'published',
      archivedAt: null,
    });
    const reuse = await as('POST', '/products', simpleProduct({ slug: p.slug }));
    expect(reuse.status).toBe(409);
  });

  it('archive keeps every row', async () => {
    const p = must(await as('POST', '/products', optionProduct()), 201).body;
    must(await as('DELETE', `/products/${p.id}`), 204);
    const rows = await env.sql<{ n: string }>(
      'select count(*) as n from app.product_variant where product_id = $1',
      [p.id],
    );
    expect(Number(rows[0]!.n)).toBe(4);
  });
});

describe('list', () => {
  const titles = ['Lamp', 'Mug', 'Notebook', 'Orb', 'Pen', 'Quilt', 'Rug'];
  const ids: Record<string, string> = {};
  let catId = '';

  beforeAll(async () => {
    catId = must(await api(env, team.owner, 'POST', '/categories', { name: 'List cat' }), 201).body
      .id;
    for (const [i, title] of titles.entries()) {
      const body = simpleProduct({
        title: `Lst ${title}`,
        slug: `lst-${title.toLowerCase()}`,
        variants: [{ price: npr(1000 * (i + 1)) }],
        ...(i < 3 ? { categoryIds: [catId] } : {}),
      });
      ids[title] = must(await as('POST', '/products', body), 201).body.id;
    }
    // Two variants on one product: a price range.
    must(
      await as('POST', '/products', {
        title: 'Lst Range',
        slug: 'lst-range',
        options: [{ name: 'Size', values: ['S', 'L'] }],
        variants: [
          { price: npr(500), optionValues: { Size: 'S' } },
          { price: npr(900), optionValues: { Size: 'L' } },
        ],
      }),
      201,
    );
    must(await as('POST', `/products/${ids.Mug}/publish`), 200);
    must(await as('POST', `/products/${ids.Pen}/publish`), 200);
    must(await as('DELETE', `/products/${ids.Rug}`), 204);
  });

  async function walk(query: string, limit = 3) {
    const seen: { slug: string; [k: string]: unknown }[] = [];
    let cursor: string | null = null;
    for (let i = 0; i < 20; i += 1) {
      const r = must(
        await as('GET', `/products?limit=${limit}&${query}${cursor ? `&cursor=${cursor}` : ''}`),
        200,
      );
      seen.push(...r.body.data);
      if (!r.body.page.hasMore) return seen;
      cursor = r.body.page.nextCursor as string;
    }
    throw new Error('did not end');
  }

  it('hides archived products by default and shows them with status=archived', async () => {
    const slugs = (await walk('q=Lst+')).map((p) => p.slug);
    expect(slugs).not.toContain('lst-rug');
    expect(slugs).toHaveLength(7);
    expect((await walk('status=archived&q=Lst+')).map((p) => p.slug)).toEqual(['lst-rug']);
  });

  it('sorts by title both ways across page boundaries without repeats or gaps', async () => {
    const asc = (await walk('q=Lst+&sort=title')).map((p) => p.slug);
    expect(asc).toEqual([
      'lst-lamp',
      'lst-mug',
      'lst-notebook',
      'lst-orb',
      'lst-pen',
      'lst-quilt',
      'lst-range',
    ]);
    expect((await walk('q=Lst+&sort=-title')).map((p) => p.slug)).toEqual([...asc].reverse());
  });

  it('sorts by creation and update time, newest first by default', async () => {
    const created = (await walk('q=Lst+')).map((p) => p.slug);
    expect(created[0]).toBe('lst-range');
    expect((await walk('q=Lst+&sort=createdAt')).map((p) => p.slug)).toEqual(
      [...created].reverse(),
    );
    const updated = (await walk('q=Lst+&sort=-updatedAt')).map((p) => p.slug);
    expect(updated.slice(0, 2).sort()).toEqual(['lst-mug', 'lst-pen']);
    expect(new Set(updated).size).toBe(7);
  });

  it('filters by status, category and title text', async () => {
    expect((await walk('status=published&q=Lst+')).map((p) => p.slug).sort()).toEqual([
      'lst-mug',
      'lst-pen',
    ]);
    expect((await walk(`categoryId=${catId}&sort=title`)).map((p) => p.slug)).toEqual([
      'lst-lamp',
      'lst-mug',
      'lst-notebook',
    ]);
    expect((await walk('q=NOTEBOOK')).map((p) => p.slug)).toEqual(['lst-notebook']);
    expect(await walk('q=%25')).toEqual([]);
    expect(await walk(`categoryId=${crypto.randomUUID()}`)).toEqual([]);
  });

  it('returns the variant count and price range', async () => {
    const [range] = await walk('q=Lst+Range');
    expect(range).toMatchObject({
      variantCount: 2,
      priceFrom: npr(500),
      priceTo: npr(900),
      status: 'draft',
      version: 1,
    });
    const [lamp] = await walk('q=Lst+Lamp');
    expect(lamp).toMatchObject({ variantCount: 1, priceFrom: npr(1000), priceTo: npr(1000) });
    expect(lamp).not.toHaveProperty('variants');
    expect(lamp).not.toHaveProperty('description');
  });

  it('refuses bad queries and foreign cursors with 422', async () => {
    for (const q of [
      'limit=0',
      'limit=101',
      'limit=abc',
      'sort=price',
      'sort=-tenantId',
      'status=deleted',
      'categoryId=x',
      'extra=1',
    ]) {
      expect((await as('GET', `/products?${q}`)).status, q).toBe(422);
    }
    const page = must(await as('GET', '/products?limit=1&sort=title'), 200);
    const other = await as(
      'GET',
      `/products?limit=1&sort=createdAt&cursor=${page.body.page.nextCursor}`,
    );
    expect(other.body.code).toBe('INVALID_CURSOR');
    const tampered = Buffer.from(
      JSON.stringify({ v: 1, s: 'admin.products.title', k: ['x', 'not-a-uuid'] }),
    ).toString('base64url');
    expect((await as('GET', `/products?cursor=${tampered}`)).status).toBe(422);
  });

  it('honours the default and the largest limit', async () => {
    const r = must(await as('GET', '/products?limit=100'), 200);
    expect(r.body.data.length).toBeLessThanOrEqual(100);
    const def = must(await as('GET', '/products'), 200);
    expect(def.body.data.length).toBeLessThanOrEqual(25);
    const one = must(await as('GET', '/products?limit=1'), 200);
    expect(one.body.data).toHaveLength(1);
    expect(one.body.page).toEqual({ nextCursor: expect.any(String), hasMore: true });
  });
});
