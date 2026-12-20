/**
 * Storefront pages (roadmap task 19): home, category, product, search and sitemap data. Only
 * published products and categories of the host's own store, availability without exact stock,
 * filters, sort, cursors, and isolation between two stores.
 */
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
import { png, uploadImage } from '../support/images.js';

const env = new AuthTestEnv();
const hostA = 'pages-a.test.example';
const hostB = 'pages-b.test.example';
let a: Team;
let b: Team;

const get = (path: string, host = hostA) =>
  env.call('GET', `/api/v1/store${path}`, { host, origin: null });

interface Made {
  id: string;
  slug: string;
  variants: { id: string }[];
}

async function make(
  team: Team,
  body: Record<string, unknown>,
  { publish = true, stock = 0 } = {},
): Promise<Made> {
  const p = must(await api(env, team.owner, 'POST', '/products', body), 201)
    .body as unknown as Made;
  if (publish) must(await api(env, team.owner, 'POST', `/products/${p.id}/publish`), 200);
  if (stock > 0) await restock(team, p.variants[0]!.id, stock);
  return p;
}

const restock = async (team: Team, variantId: string, delta: number) =>
  must(
    await api(env, team.owner, 'POST', `/inventory/variants/${variantId}/adjustments`, {
      delta,
      reason: 'received',
    }),
    201,
  );

async function category(team: Team, body: Record<string, unknown>) {
  return must(await api(env, team.owner, 'POST', '/categories', body), 201).body as unknown as {
    id: string;
    slug: string;
  };
}

let shawls: { id: string; slug: string };
let hidden: { id: string; slug: string };
let tee: Made;
let cheap: Made;
let soldOut: Made;
let draft: Made;
let bProduct: Made;

beforeAll(async () => {
  await env.start('multi');
  a = await createTeam(env, 'pgsa');
  b = await createTeam(env, 'pgsb');
  await env.sql(
    `insert into app.tenant_domain (tenant_id, host, verified_at) values ($1, $2, now()), ($3, $4, now())`,
    [a.owner.businessId, hostA, b.owner.businessId, hostB],
  );

  shawls = await category(a, { name: 'Shawls', published: true });
  const child = await category(a, { name: 'Winter', published: true, parentId: shawls.id });
  hidden = await category(a, { name: 'Hidden', published: false });

  tee = await make(a, optionProduct({ title: 'Dhaka Tee', categoryIds: [shawls.id] }));
  // S / Red 3 units (low), M / Blue 20; the other two have none.
  await restock(a, tee.variants[0]!.id, 3);
  await restock(a, tee.variants[3]!.id, 20);
  cheap = await make(
    a,
    simpleProduct({
      title: 'Cotton Shawl',
      categoryIds: [child.id],
      variants: [{ price: npr(500), sku: 'SECRET-SKU-1' }],
    }),
    { stock: 50 },
  );
  soldOut = await make(a, simpleProduct({ title: 'Silk Shawl', categoryIds: [shawls.id] }));
  draft = await make(a, simpleProduct({ title: 'Draft Shawl', categoryIds: [shawls.id] }), {
    publish: false,
    stock: 5,
  });
  await make(a, simpleProduct({ title: 'Secret Category Shawl', categoryIds: [hidden.id] }));
  must(
    await uploadImage(env, a.owner, cheap.id, {
      data: await png(800, 800),
      filename: 'x.png',
      contentType: 'image/png',
    }),
    201,
  );
  const bCategory = await category(b, { name: 'Shawls', published: true });
  bProduct = await make(
    b,
    simpleProduct({ title: 'Other Store Shawl', categoryIds: [bCategory.id] }),
    { stock: 4 },
  );
}, 240_000);

afterAll(async () => {
  await env.stop();
});

const titles = (cards: { title: string }[]) => cards.map((c) => c.title);
/* eslint-disable @typescript-eslint/no-explicit-any */
const body = async (path: string, host?: string) => must(await get(path, host), 200).body as any;

describe('home', () => {
  it('shows published categories and the newest published products only', async () => {
    const home = await body('/home');
    expect(home.categories.map((c: any) => c.name)).toEqual(['Shawls']);
    expect(titles(home.latest)).toEqual([
      'Secret Category Shawl',
      'Silk Shawl',
      'Cotton Shawl',
      'Dhaka Tee',
    ]);
    // The standard layout, with the first category that has products in the spotlight.
    expect(home.sections.map((s: any) => s.type)).toEqual([
      'hero',
      'categories',
      'latest',
      'products',
    ]);
    expect(home.sections[3].category.slug).toBe(shawls.slug);
    const cotton = home.latest.find((c: any) => c.title === 'Cotton Shawl');
    expect(cotton).toMatchObject({
      priceFrom: npr(500),
      priceVaries: false,
      inStock: true,
      compareAtPrice: null,
    });
    expect(cotton.image.files.map((f: any) => f.format)).toContain('avif');
    expect(cotton.image.files[0].url).toMatch(/^\/api\/v1\/store\/media\//);
  });
});

describe('home page builder', () => {
  const settings = (method: 'GET' | 'PUT', body?: unknown, team = a) =>
    api(env, team.owner, method, '/settings/homepage', body);
  const banner = {
    id: 'sale',
    hidden: false,
    type: 'banner',
    title: 'Sale',
    text: null,
    linkLabel: null,
    href: '/c/shawls',
  };

  it('saves the sections, shows them on the shop in order, and restores the standard ones', async () => {
    expect(must(await settings('GET'), 200).body).toMatchObject({ custom: false });
    must(
      await settings('PUT', {
        sections: [
          banner,
          { id: 'gone', hidden: false, type: 'products', title: null, category: 'nope' },
          { id: 'h', hidden: true, type: 'hero', title: null, text: null },
        ],
      }),
      200,
    );
    // Hidden sections and product rows with nothing to show are left out.
    expect((await body('/home')).sections).toEqual([
      { id: 'sale', type: 'banner', title: 'Sale', text: null, linkLabel: null, href: '/c/shawls' },
    ]);
    // Another store keeps its own page.
    expect((await body('/home', hostB)).sections[0].type).toBe('hero');
    must(await settings('PUT', { sections: null }), 200);
    expect((await body('/home')).sections).toHaveLength(4);
  });

  it('refuses unsafe links and repeated ids', async () => {
    for (const href of ['javascript:alert(1)', '//evil.example', '/\\evil.example', 'http://x.y']) {
      must(await settings('PUT', { sections: [{ ...banner, href }] }), 422);
    }
    must(await settings('PUT', { sections: [banner, banner] }), 422);
  });
});

describe('collections', () => {
  const admin = (
    method: 'GET' | 'POST' | 'PATCH' | 'DELETE',
    path: string,
    body?: unknown,
    team = a,
  ) => api(env, team.owner, method, `/collections${path}`, body);

  it('keeps the chosen order, shows only published ones, and can sit on the home page', async () => {
    const made = must(
      await admin('POST', '', {
        name: 'Winter picks',
        productIds: [soldOut.id, draft.id, cheap.id],
      }),
      201,
    ).body as { id: string; slug: string };
    expect(made.slug).toBe('winter-picks');
    // Hidden until published.
    must(await get('/collections/winter-picks'), 404);
    must(await admin('PATCH', `/${made.id}`, { published: true }), 200);

    const page = await body('/collections/winter-picks');
    expect(titles(page.data)).toEqual(['Silk Shawl', 'Cotton Shawl']);
    must(await get('/collections/winter-picks', hostB), 404);

    must(
      await api(env, a.owner, 'PUT', '/settings/homepage', {
        sections: [
          { id: 'w', hidden: false, type: 'collection', title: null, collection: made.slug },
        ],
      }),
      200,
    );
    const [section] = (await body('/home')).sections;
    expect(section.collection).toEqual({ slug: made.slug, name: 'Winter picks' });
    expect(titles(section.products)).toEqual(['Silk Shawl', 'Cotton Shawl']);

    must(await admin('DELETE', `/${made.id}`), 204);
    expect((await body('/home')).sections).toEqual([]);
    must(await api(env, a.owner, 'PUT', '/settings/homepage', { sections: null }), 200);
  });

  it('never takes another store’s product or shows its collections', async () => {
    must(await admin('POST', '', { name: 'Theirs', productIds: [bProduct.id] }), 422);
    const mine = must(await admin('POST', '', { name: 'Mine' }), 201).body as { id: string };
    must(await admin('GET', `/${mine.id}`, undefined, b), 404);
    must(await admin('DELETE', `/${mine.id}`, undefined, b), 404);
    must(await admin('POST', '', { name: 'Again', slug: 'mine' }), 409);
    must(await admin('DELETE', `/${mine.id}`), 204);
  });
});

describe('menu and look', () => {
  const shell = async (host = hostA) => (await body('/storefront', host)) as any;
  const save = (path: 'menu' | 'appearance', value: unknown) =>
    api(env, a.owner, 'PUT', `/settings/${path}`, value);

  it('replaces the header links, adds footer links and applies the look', async () => {
    const before = await shell();
    expect(before.footerLinks).toEqual([]);
    expect(before.appearance.layout).toBe('standard');

    const links = [{ label: 'Winter', href: '/collections/winter' }];
    must(await save('menu', { header: links, footer: links }), 200);
    const look = {
      layout: 'compact',
      sections: 'banded',
      pageColor: '#f4ede4',
      highlightColor: null,
    };
    must(await save('appearance', look), 200);
    const after = await shell();
    expect(after.categories).toEqual(links);
    expect(after.footerLinks).toEqual(links);
    expect(after.appearance).toEqual(look);
    expect((await shell(hostB)).footerLinks).toEqual([]);

    must(await save('menu', { header: null, footer: [] }), 200);
    expect((await shell()).categories).toEqual(before.categories);
  });

  it('refuses unsafe links and colours', async () => {
    const bad = [{ label: 'x', href: 'javascript:alert(1)' }];
    must(await save('menu', { header: bad, footer: [] }), 422);
    must(
      await save('appearance', {
        layout: 'compact',
        sections: 'plain',
        pageColor: 'red;}body{',
        highlightColor: null,
      }),
      422,
    );
  });
});

describe('category page', () => {
  const path = () => `/categories/${shawls.slug}`;

  it('includes subcategory products, with facets, and leaves out drafts', async () => {
    const page = await body(path());
    expect(page.total).toBe(3);
    expect(titles(page.data)).toEqual(['Silk Shawl', 'Cotton Shawl', 'Dhaka Tee']);
    expect(page.category.children.map((c: any) => c.name)).toEqual(['Winter']);
    expect(page.facets.price).toEqual({ min: npr(500), max: npr(125000) });
    expect(page.facets.options).toEqual([
      { name: 'Colour', values: ['Red', 'Blue'] },
      { name: 'Size', values: ['S', 'M'] },
    ]);
  });

  it('sorts by price and title and pages by cursor without repeats', async () => {
    for (const [sort, expected] of [
      ['price', ['Cotton Shawl', 'Dhaka Tee', 'Silk Shawl']],
      ['-price', ['Silk Shawl', 'Dhaka Tee', 'Cotton Shawl']],
      ['title', ['Cotton Shawl', 'Dhaka Tee', 'Silk Shawl']],
      ['-publishedAt', ['Silk Shawl', 'Cotton Shawl', 'Dhaka Tee']],
      // Nothing is reviewed, so the newest id decides.
      ['-rating', ['Silk Shawl', 'Cotton Shawl', 'Dhaka Tee']],
    ] as const) {
      const seen: string[] = [];
      let cursor = '';
      do {
        const page = await body(`${path()}?sort=${sort}&limit=1${cursor}`);
        seen.push(...titles(page.data));
        cursor = page.page.nextCursor ? `&cursor=${page.page.nextCursor}` : '';
      } while (cursor);
      expect(seen, sort).toEqual(expected);
    }
  });

  it('filters by stock, price and options on one variant', async () => {
    const q = async (query: string) => titles((await body(`${path()}?${query}`)).data);
    expect(await q('inStock=true')).toEqual(['Cotton Shawl', 'Dhaka Tee']);
    expect(await q('minPrice=1000&maxPrice=5000')).toEqual(['Dhaka Tee']);
    expect(await q('option=Size:S&option=Colour:Red')).toEqual(['Dhaka Tee']);
    expect(await q('option=Size:S&option=Colour:Red&inStock=true')).toEqual(['Dhaka Tee']);
    // S / Blue exists but has no stock.
    expect(await q('option=Size:S&option=Colour:Blue&inStock=true')).toEqual([]);
    expect(await q('option=Size:XXL')).toEqual([]);
  });

  it('is a 404 for an unpublished, unknown or other store’s category, and 422 for bad input', async () => {
    for (const slug of [hidden.slug, 'nope']) {
      expect((await get(`/categories/${slug}`)).status, slug).toBe(404);
    }
    // Store B has its own "shawls": the same slug never shows A's products there.
    expect(titles((await body(path(), hostB)).data)).toEqual(['Other Store Shawl']);
    for (const bad of ['sort=id', 'minPrice=-1', 'option=nocolon', 'status=draft', 'cursor=zzz']) {
      expect((await get(`${path()}?${bad}`)).status, bad).toBe(422);
    }
    const injected = await body(
      `${path()}?option=${encodeURIComponent("Size:' or 1=1--")}&option=${encodeURIComponent("a');drop table product;--:x")}`,
    );
    expect(injected.data).toEqual([]);
  });
});

describe('product page', () => {
  it('has options, variants with availability, images and related products in stock', async () => {
    const p = await body(`/products/${tee.slug}`);
    expect(p.options).toEqual([
      { name: 'Size', values: ['S', 'M'] },
      { name: 'Colour', values: ['Red', 'Blue'] },
    ]);
    expect(p.variants.map((v: any) => [v.values.join('/'), v.inStock, v.left])).toEqual([
      ['S/Red', true, 3],
      ['S/Blue', false, null],
      ['M/Red', false, null],
      ['M/Blue', true, null],
    ]);
    expect(p.variants[3].compareAtPrice).toEqual(npr(3000));
    expect(p.category).toEqual({ slug: shawls.slug, name: 'Shawls', parent: null });
    // Sold-out and draft products are not suggested, nor is the product itself.
    expect(titles(p.related)).toEqual([]);
    const cotton = await body(`/products/${cheap.slug}`);
    expect(cotton.images).toHaveLength(1);
    expect(cotton.category.parent.slug).toBe(shawls.slug);
  });

  it('never exposes SKUs, stock counts, ids of the store or internal fields', async () => {
    const text = JSON.stringify(await body(`/products/${cheap.slug}`));
    for (const leak of ['SECRET-SKU-1', a.owner.businessId, '"status"', '"version"', '"sku"']) {
      expect(text).not.toContain(leak);
    }
    expect(text).not.toContain('"available"');
    expect(text).not.toContain(':50,');
  });

  it('suggests in-stock products of the same category', async () => {
    await restock(a, soldOut.variants[0]!.id, 1);
    const p = await body(`/products/${tee.slug}`);
    expect(titles(p.related)).toEqual(['Silk Shawl']);
  });

  it('is a 404 for draft, unknown and other stores’ products', async () => {
    for (const slug of [draft.slug, 'nope', bProduct.slug]) {
      expect((await get(`/products/${slug}`)).status, slug).toBe(404);
    }
    expect((await get(`/products/${tee.slug}`, hostB)).status).toBe(404);
    expect((await get(`/products/${tee.slug}`, 'unknown.test.example')).status).toBe(404);
  });

  it('shows the active delivery rates of this store', async () => {
    must(
      await api(env, a.owner, 'POST', '/shipping-zones', {
        name: 'Valley',
        regions: ['Kathmandu'],
        rates: [
          { name: 'Standard', amount: npr(10000) },
          { name: 'Off', amount: npr(1), active: false },
        ],
      }),
      201,
    );
    expect((await body(`/products/${tee.slug}`)).delivery).toEqual([
      { name: 'Valley', regions: ['Kathmandu'], rates: [{ name: 'Standard', price: npr(10000) }] },
    ]);
    expect((await body(`/products/${bProduct.slug}`, hostB)).delivery).toEqual([]);
  });
});

describe('search and sitemap', () => {
  it('matches every word of the title, never drafts or another store', async () => {
    expect(titles((await body('/search?q=shawl&sort=title')).data)).toEqual([
      'Cotton Shawl',
      // Found by its category, "Shawls".
      'Dhaka Tee',
      'Secret Category Shawl',
      'Silk Shawl',
    ]);
    expect(titles((await body('/search?q=shawl%20silk')).data)).toEqual(['Silk Shawl']);
    expect((await body('/search?q=draft')).total).toBe(0);
    expect((await body('/search?q=%25')).total).toBe(0);
    expect((await body('/search?q=%27%20or%201%3D1--')).total).toBe(0);
    expect((await body('/search')).data).toEqual([]);
    expect(titles((await body('/search?q=shawl', hostB)).data)).toEqual(['Other Store Shawl']);
  });

  it('matches category names, and reads a price range from the query', async () => {
    const found = async (q: string) =>
      titles((await body(`/search?sort=title&q=${encodeURIComponent(q)}`)).data);
    // "Winter" is a subcategory of "Shawls"; only its name, not the title, says so.
    expect(await found('winter')).toEqual(['Cotton Shawl']);
    expect(await found('shawls under rs 500')).toEqual(['Cotton Shawl', 'Dhaka Tee']);
    expect(await found('shawl above rs 1000')).toEqual(['Secret Category Shawl', 'Silk Shawl']);
    // The unpublished category's name finds nothing.
    expect(await found('hidden')).toEqual([]);
  });

  it('searches and filters by brand', async () => {
    const found = async (path: string) => titles((await body(path)).data);
    must(await api(env, a.owner, 'PATCH', `/products/${cheap.id}`, { brand: 'Everest' }), 200);
    expect(await found('/search?q=everest')).toEqual(['Cotton Shawl']);
    const page = await body(`/categories/${shawls.slug}`);
    expect(page.facets.brands).toEqual(['Everest']);
    expect(await found(`/categories/${shawls.slug}?brand=Everest`)).toEqual(['Cotton Shawl']);
    expect(await found(`/categories/${shawls.slug}?brand=Nobody`)).toEqual([]);
  });

  it('filters by subcategory and by sale price', async () => {
    const page = await body(`/categories/${shawls.slug}`);
    expect(page.facets.categories).toEqual([{ slug: 'winter', name: 'Winter', count: 1 }]);
    // One variant of the tee has a higher "was" price.
    expect(page.facets.onSale).toBe(true);
    expect(titles((await body(`/categories/${shawls.slug}?category=winter`)).data)).toEqual([
      'Cotton Shawl',
    ]);
    expect((await body(`/categories/${shawls.slug}?category=unknown`)).total).toBe(page.total);
    expect(titles((await body(`/categories/${shawls.slug}?onSale=true`)).data)).toEqual([
      'Dhaka Tee',
    ]);
    const winter = await body('/categories/winter?onSale=true');
    expect(winter.data).toEqual([]);
    expect(winter.facets.onSale).toBe(false);
  });

  it('filters search results, with facets over everything the words match', async () => {
    const page = await body('/search?q=shawl&sort=title');
    // The unpublished category is not offered; subcategory products count for their parent.
    expect(page.facets.categories).toEqual([{ slug: shawls.slug, name: 'Shawls', count: 3 }]);
    expect(page.facets.onSale).toBe(true);
    const found = async (filter: string) =>
      titles((await body(`/search?q=shawl&sort=title&${filter}`)).data);
    expect(await found('onSale=true')).toEqual(['Dhaka Tee']);
    expect(await found(`category=${shawls.slug}`)).toEqual([
      'Cotton Shawl',
      'Dhaka Tee',
      'Silk Shawl',
    ]);
    expect(await found('inStock=true')).toContain('Cotton Shawl');
    expect(await found('inStock=true')).not.toContain('Secret Category Shawl');
    expect((await body('/search?q=shawl&onSale=true')).facets).toEqual(page.facets);
    expect((await body('/search')).facets.categories).toEqual([]);
  });

  it('numbers the pages of a category', async () => {
    const all = titles((await body(`/categories/${shawls.slug}?sort=title`)).data);
    const second = await body(`/categories/${shawls.slug}?sort=title&limit=1&page=2`);
    expect(titles(second.data)).toEqual([all[1]]);
    expect(second.total).toBe(all.length);
    expect(second.data[0]).toHaveProperty('quickAddVariantId');
    expect((await body(`/categories/${shawls.slug}?page=99`)).data).toEqual([]);
  });

  it('lists only published slugs of this store', async () => {
    const map = await body('/sitemap');
    expect(map.categories.map((c: any) => c.slug).sort()).toEqual(['shawls', 'winter']);
    const slugs = map.products.map((p: any) => p.slug);
    expect(slugs).toContain(tee.slug);
    expect(slugs).not.toContain(draft.slug);
    expect(slugs).not.toContain(bProduct.slug);
  });
});
