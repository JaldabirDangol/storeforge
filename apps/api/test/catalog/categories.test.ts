/** Category endpoints, and the storefront header that reads them (roadmap task 16). */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { AuthTestEnv } from '../support/auth.js';
import { api, createTeam, must, type Team } from '../support/catalog.js';

const env = new AuthTestEnv();
let team: Team;
const as = (method: string, path: string, body?: unknown, who = team.owner) =>
  api(env, who, method, path, body);

beforeAll(async () => {
  await env.start('single');
  team = await createTeam(env, 'cat');
}, 120_000);

afterAll(async () => {
  await env.stop();
});

describe('create and read', () => {
  it('creates a category with a slug made from the name', async () => {
    const r = must(await as('POST', '/categories', { name: 'Hand-made Shawls' }), 201);
    expect(r.body).toMatchObject({
      name: 'Hand-made Shawls',
      slug: 'hand-made-shawls',
      description: null,
      parentId: null,
      position: 0,
      published: false,
    });
    expect(r.body.id).toMatch(/^[0-9a-f-]{36}$/);
    const read = must(await as('GET', `/categories/${r.body.id}`), 200);
    expect(read.body).toEqual(r.body);
  });

  it('numbers a generated slug that is taken, and refuses an explicit one that is taken', async () => {
    const first = must(await as('POST', '/categories', { name: 'Tea' }), 201);
    const second = must(await as('POST', '/categories', { name: 'Tea' }), 201);
    expect([first.body.slug, second.body.slug]).toEqual(['tea', 'tea-2']);
    const clash = await as('POST', '/categories', { name: 'Other', slug: 'tea' });
    expect(clash.status).toBe(409);
    expect(clash.body).toMatchObject({ code: 'SLUG_TAKEN', status: 409 });
  });

  it('falls back to a plain slug for names with no Latin letters', async () => {
    const r = must(await as('POST', '/categories', { name: 'नेपाली शाल' }), 201);
    expect(r.body.slug).toMatch(/^category(-\d+)?$/);
  });

  it('refuses invalid input and unknown fields with 422', async () => {
    const bad = [
      {},
      { name: '' },
      { name: 'x'.repeat(121) },
      { name: 'A', slug: 'Not A Slug' },
      { name: 'A', tenantId: crypto.randomUUID() },
      { name: 'A', published: 'yes' },
      { name: 'A', position: -1 },
    ];
    for (const body of bad) {
      const r = await as('POST', '/categories', body);
      expect(r.status, JSON.stringify(body)).toBe(422);
      expect(r.body.code).toBe('VALIDATION_FAILED');
    }
    const unknown = await as('POST', '/categories', { name: 'A', tenantId: crypto.randomUUID() });
    expect(unknown.body.errors).toEqual([{ path: 'tenantId', code: 'unrecognized_keys' }]);
  });

  it('a malformed id is 422 and an unknown id is 404', async () => {
    expect((await as('GET', '/categories/not-a-uuid')).status).toBe(422);
    expect((await as('GET', `/categories/${crypto.randomUUID()}`)).status).toBe(404);
  });
});

describe('parents', () => {
  it('allows two levels only, and a parent must be a category of this store', async () => {
    const top = must(await as('POST', '/categories', { name: 'Clothing' }), 201).body;
    const child = must(
      await as('POST', '/categories', { name: 'Shirts', parentId: top.id }),
      201,
    ).body;
    expect(child.parentId).toBe(top.id);

    const grandchild = await as('POST', '/categories', { name: 'Polo', parentId: child.id });
    expect(grandchild.status).toBe(422);
    expect(grandchild.body).toMatchObject({ code: 'INVALID_PARENT' });

    const unknown = await as('POST', '/categories', {
      name: 'Ghost',
      parentId: crypto.randomUUID(),
    });
    expect(unknown.status).toBe(422);

    const self = await as('PATCH', `/categories/${top.id}`, { parentId: top.id });
    expect(self.status).toBe(422);
    // A category with children cannot become a child itself.
    const other = must(await as('POST', '/categories', { name: 'Other top' }), 201).body;
    expect((await as('PATCH', `/categories/${top.id}`, { parentId: other.id })).status).toBe(422);
    // A child can move to the top level.
    const moved = must(await as('PATCH', `/categories/${child.id}`, { parentId: null }), 200);
    expect(moved.body.parentId).toBeNull();
  });

  it('refuses to delete a category that has subcategories', async () => {
    const top = must(await as('POST', '/categories', { name: 'Parent' }), 201).body;
    const child = must(
      await as('POST', '/categories', { name: 'Kid', parentId: top.id }),
      201,
    ).body;
    const r = await as('DELETE', `/categories/${top.id}`);
    expect(r.status).toBe(409);
    expect(r.body.code).toBe('CATEGORY_HAS_CHILDREN');
    must(await as('DELETE', `/categories/${child.id}`), 204);
    must(await as('DELETE', `/categories/${top.id}`), 204);
    expect((await as('GET', `/categories/${top.id}`)).status).toBe(404);
  });
});

describe('update, publish, delete', () => {
  it('changes fields, keeps the rest, and refuses an empty or taken change', async () => {
    const c = must(
      await as('POST', '/categories', { name: 'Bags', description: 'All bags' }),
      201,
    ).body;
    const r = must(
      await as('PATCH', `/categories/${c.id}`, { name: 'Handbags', position: 3 }),
      200,
    );
    expect(r.body).toMatchObject({
      name: 'Handbags',
      slug: c.slug,
      description: 'All bags',
      position: 3,
    });
    expect(Date.parse(r.body.updatedAt)).toBeGreaterThanOrEqual(Date.parse(c.updatedAt));
    expect((await as('PATCH', `/categories/${c.id}`, {})).status).toBe(422);
    must(await as('POST', '/categories', { name: 'Taken', slug: 'taken-slug' }), 201);
    const clash = await as('PATCH', `/categories/${c.id}`, { slug: 'taken-slug' });
    expect(clash.status).toBe(409);
    const cleared = must(await as('PATCH', `/categories/${c.id}`, { description: null }), 200);
    expect(cleared.body.description).toBeNull();
  });

  it('publishes and unpublishes, repeatedly', async () => {
    const c = must(await as('POST', '/categories', { name: 'Seasonal' }), 201).body;
    for (let i = 0; i < 2; i += 1) {
      expect(must(await as('POST', `/categories/${c.id}/publish`), 200).body.published).toBe(true);
    }
    expect(must(await as('POST', `/categories/${c.id}/unpublish`), 200).body.published).toBe(false);
  });

  it('delete removes the links to products but not the products', async () => {
    const c = must(await as('POST', '/categories', { name: 'Linked' }), 201).body;
    const p = must(
      await as('POST', '/products', {
        title: 'In linked',
        categoryIds: [c.id],
        variants: [{ price: { amount: 100, currency: 'NPR' } }],
      }),
      201,
    ).body;
    expect(p.categoryIds).toEqual([c.id]);
    must(await as('DELETE', `/categories/${c.id}`), 204);
    const after = must(await as('GET', `/products/${p.id}`), 200).body;
    expect(after.categoryIds).toEqual([]);
  });
});

describe('list: pagination, sort and filters', () => {
  const names = ['Alpha', 'Bravo', 'Charlie', 'Delta', 'Echo'];

  beforeAll(async () => {
    const parent = must(
      await as('POST', '/categories', { name: 'List parent', slug: 'list-parent' }),
      201,
    ).body;
    for (const [i, name] of names.entries()) {
      must(
        await as('POST', '/categories', {
          name: `List ${name}`,
          slug: `list-${name.toLowerCase()}`,
          // Two share a position so ties must be broken by id.
          position: Math.floor(i / 2) + 10,
          published: i % 2 === 0,
          ...(i === 4 ? { parentId: parent.id } : {}),
        }),
        201,
      );
    }
  });

  async function walk(query: string): Promise<string[]> {
    const seen: string[] = [];
    let cursor: string | null = null;
    for (let i = 0; i < 10; i += 1) {
      const r = must(
        await as('GET', `/categories?limit=2&${query}${cursor ? `&cursor=${cursor}` : ''}`),
        200,
      );
      seen.push(...r.body.data.map((c: { slug: string }) => c.slug));
      if (!r.body.page.hasMore) {
        expect(r.body.page.nextCursor).toBeNull();
        return seen;
      }
      cursor = r.body.page.nextCursor as string;
    }
    throw new Error('pagination did not end');
  }

  it('pages through every row once, in each sort order', async () => {
    const byName = await walk('q=List+&sort=name');
    expect(byName).toEqual([
      'list-alpha',
      'list-bravo',
      'list-charlie',
      'list-delta',
      'list-echo',
      'list-parent',
    ]);
    expect(await walk('q=List+&sort=-name')).toEqual([...byName].reverse());
    const byPosition = await walk('q=List+&sort=position');
    expect(byPosition).toHaveLength(6);
    expect(new Set(byPosition).size).toBe(6);
    const created = await walk('q=List+&sort=createdAt');
    expect(created).toEqual(['list-parent', ...names.map((n) => `list-${n.toLowerCase()}`)]);
    expect(await walk('q=List+&sort=-createdAt')).toEqual([...created].reverse());
  });

  it('filters by published, parent and name', async () => {
    expect((await walk('q=List&published=true&sort=name')).sort()).toEqual([
      'list-alpha',
      'list-charlie',
      'list-echo',
    ]);
    const top = await walk('q=List&parentId=none&sort=name');
    expect(top).not.toContain('list-echo');
    const parent = (await as('GET', '/categories?q=List+parent')).body.data[0];
    expect(await walk(`parentId=${parent.id}`)).toEqual(['list-echo']);
    expect(await walk('q=%25')).toEqual([]);
  });

  it('refuses bad query values, unknown parameters, and cursors from another list', async () => {
    for (const q of [
      'limit=0',
      'limit=101',
      'sort=slug',
      'published=maybe',
      'parentId=abc',
      'colour=red',
    ]) {
      const r = await as('GET', `/categories?${q}`);
      expect(r.status, q).toBe(422);
    }
    const page = must(await as('GET', '/categories?limit=1&sort=name'), 200);
    const wrongSort = await as(
      'GET',
      `/categories?limit=1&sort=position&cursor=${page.body.page.nextCursor}`,
    );
    expect(wrongSort.status).toBe(422);
    expect(wrongSort.body.code).toBe('INVALID_CURSOR');
    expect((await as('GET', '/categories?cursor=garbage!')).body.code).toBe('INVALID_CURSOR');
  });
});

describe('storefront header categories', () => {
  const storefront = () =>
    env.call('GET', '/api/v1/store/storefront', { host: env.config.storeHost, origin: null });

  it('lists published top-level categories in order, as links, at most eight', async () => {
    await env.sql('delete from app.product_category');
    await env.sql('update app.category set parent_id = null');
    await env.sql('delete from app.category');
    expect((await storefront()).body.categories).toEqual([]);

    const made: { id: string; name: string }[] = [];
    for (let i = 0; i < 10; i += 1) {
      made.push(
        must(
          await as('POST', '/categories', { name: `Nav ${i}`, slug: `nav-${i}`, position: 10 - i }),
          201,
        ).body as { id: string; name: string },
      );
    }
    // Nothing is published yet.
    expect((await storefront()).body.categories).toEqual([]);
    for (const c of made) must(await as('POST', `/categories/${c.id}/publish`), 200);
    const r = await storefront();
    expect(r.status).toBe(200);
    expect(r.body.categories).toHaveLength(8);
    // Lowest position first: Nav 9 has position 1.
    expect(r.body.categories[0]).toEqual({ label: 'Nav 9', href: '/c/nav-9' });
    expect(r.body.categories.map((c: { label: string }) => c.label)).toEqual(
      ['9', '8', '7', '6', '5', '4', '3', '2'].map((n) => `Nav ${n}`),
    );
  });

  it('leaves out unpublished and child categories', async () => {
    await env.sql('delete from app.category');
    const top = must(await as('POST', '/categories', { name: 'Shown', published: true }), 201).body;
    must(await as('POST', '/categories', { name: 'Hidden' }), 201);
    must(
      await as('POST', '/categories', { name: 'Child', parentId: top.id, published: true }),
      201,
    );
    expect((await storefront()).body.categories).toEqual([{ label: 'Shown', href: '/c/shown' }]);
    must(await as('POST', `/categories/${top.id}/unpublish`), 200);
    expect((await storefront()).body.categories).toEqual([]);
  });
});
