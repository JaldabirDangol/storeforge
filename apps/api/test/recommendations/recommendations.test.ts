/** Activity and recommendations through the api, with real orders and the worker's own role. */
import { randomUUID } from 'node:crypto';
import pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { SHOPPER_SESSION_COOKIE } from '../../src/modules/customers/index.js';
import { RECOMMENDATION_CONFIG } from '../../src/modules/recommendations/config.js';
import { RecommendationsService, SignalsWorker } from '../../src/modules/recommendations/index.js';
import { AuthTestEnv, nextIp, type CallOptions } from '../support/auth.js';
import { api, must, npr, type Owner } from '../support/catalog.js';

/* eslint-disable @typescript-eslint/no-explicit-any */
const env = new AuthTestEnv();
const host = 'rec.example.test';
const otherHost = 'rec-other.example.test';
let owner: Owner;
let other: Owner;
let rate: string;
let workerPool: pg.Pool;
interface Made {
  id: string;
  slug: string;
  variant: string;
}
const made: Record<string, Made> = {};

const store = (method: string, path: string, o: CallOptions & { host?: string } = {}) =>
  env.call(method, `/api/v1/store${path}`, {
    host,
    origin: `https://${o.host ?? host}`,
    ip: nextIp(),
    ...o,
  });
const VISITOR = '__Host-store_visitor';
const cookieFrom = (r: { setCookies: string[] }, name: string) =>
  r.setCookies.find((c) => c.startsWith(`${name}=`))?.split(';')[0];

/** Does things in the store; returns the visitor cookie. */
async function act(events: object[], cookie?: string): Promise<string> {
  const r = must(
    await store('POST', '/activity', {
      ...(cookie ? { cookie } : {}),
      body: { sessionId: randomUUID(), events: events.map((e) => ({ id: randomUUID(), ...e })) },
    }),
    204,
  );
  return cookieFrom(r, VISITOR) ?? cookie!;
}
const view = (name: string) => ({ type: 'product_view', product: made[name]!.slug });

async function lists(query: string, cookie?: string): Promise<Record<string, string[]>> {
  const r = must(await store('GET', `/recommendations?${query}`, cookie ? { cookie } : {}), 200);
  return Object.fromEntries(
    r.body.sections.map((s: any) => [s.strategy, s.products.map((p: any) => p.title)]),
  );
}

async function order(names: string[], cookie = '', email = `${randomUUID()}@rec.test`) {
  const ip = nextIp();
  let cart = '';
  for (const name of names) {
    const r = must(
      await store('POST', '/cart/items', {
        ip,
        cookie: [cart, cookie].filter(Boolean).join('; '),
        body: { variantId: made[name]!.variant, quantity: 1 },
      }),
      201,
    );
    cart = cookieFrom(r, '__Host-store_cart') ?? cart;
  }
  const placed = must(
    await store('POST', '/checkout', {
      ip,
      cookie: [cart, cookie].filter(Boolean).join('; '),
      headers: { 'idempotency-key': randomUUID() },
      body: {
        email,
        name: 'Sita Sharma',
        phone: `98${String(Math.floor(Math.random() * 1e8)).padStart(8, '0')}`,
        province: 'Bagmati',
        district: 'Kathmandu',
        municipality: 'Kathmandu',
        street: 'Ward 4',
        rateId: rate,
        paymentMethod: 'cod',
      },
    }),
    201,
  );
  return placed.body.orderId as string;
}

async function signIn(email: string, cookie: string) {
  must(await store('POST', '/auth/code', { body: { email } }), 202);
  const [row] = await env.sql<{ code: string }>(
    `select payload->>'code' as code from app.outbox
      where kind = 'shopper-code' and payload->>'to' = $1 order by id desc limit 1`,
    [email],
  );
  const r = must(
    await store('POST', '/auth/verify', { cookie, body: { email, code: row!.code } }),
    200,
  );
  return cookieFrom(r, SHOPPER_SESSION_COOKIE)!;
}

const events = (where = 'true', values: unknown[] = []) =>
  env.sql<any>(`select * from app.shopper_event where ${where}`, values);

/** Purchases are written after the answer is sent. */
async function eventually<T>(read: () => Promise<T[]>, n: number): Promise<T[]> {
  for (let i = 0; i < 100; i++) {
    const rows = await read();
    if (rows.length >= n) return rows;
    await new Promise((r) => setTimeout(r, 50));
  }
  throw new Error('did not happen');
}

const count = () => new SignalsWorker(workerPool, { log() {}, error: console.error }).runOnce();
/** The figures are reused for a few minutes; tests do not wait that long. */
const forgetFigures = () => (env.app.get(RecommendationsService) as any).signals.clear();

beforeAll(async () => {
  await env.start('multi');
  owner = await env.createOwner('owner@rec.test', 'Rec Shop');
  other = await env.createOwner('owner@rec-other.test', 'Other Shop');
  await env.sql(
    `insert into app.tenant_domain (tenant_id, host, verified_at) values ($1, $2, now()), ($3, $4, now())`,
    [owner.businessId, host, other.businessId, otherHost],
  );
  rate = must(
    await api(env, owner, 'POST', '/shipping-zones', {
      name: 'All',
      regions: [],
      rates: [{ name: 'Standard', amount: npr(100) }],
    }),
    201,
  ).body.rates[0].id;
  const category: Record<string, string> = {};
  for (const name of ['Shoes', 'Lamps', 'Socks']) {
    const c = must(await api(env, owner, 'POST', '/categories', { name, published: true }), 201);
    category[name] = c.body.id;
  }
  const plan: [string, string, string, number][] = [
    ['Trail Shoe', 'Shoes', 'Peak', 9000],
    ['Road Shoe', 'Shoes', 'Peak', 9500],
    ['Canvas Shoe', 'Shoes', 'Plain', 3000],
    ['Sold Out Shoe', 'Shoes', 'Peak', 9000],
    ['Leather Shoe', 'Shoes', 'Oxford', 12000],
    ['Desk Lamp', 'Lamps', 'Glow', 2500],
    ['Floor Lamp', 'Lamps', 'Glow', 6000],
    ['Paper Lamp', 'Lamps', 'Plain', 1500],
    ['Wool Sock', 'Socks', 'Plain', 400],
    ['Sport Sock', 'Socks', 'Peak', 300],
  ];
  for (const [title, kind, brand, price] of plan) {
    const p = must(
      await api(env, owner, 'POST', '/products', {
        title,
        brand,
        categoryIds: [category[kind]],
        variants: [{ price: npr(price * 100), sku: title.replaceAll(' ', '-') }],
      }),
      201,
    ).body;
    must(await api(env, owner, 'POST', `/products/${p.id}/publish`), 200);
    made[title] = { id: p.id, slug: p.slug, variant: p.variants[0].id };
    if (title === 'Sold Out Shoe') continue;
    must(
      await api(env, owner, 'POST', `/inventory/variants/${p.variants[0].id}/adjustments`, {
        delta: 100,
        reason: 'received',
      }),
      201,
    );
  }
  workerPool = new pg.Pool({ connectionString: env.workerUrl, max: 2 });
}, 180_000);

afterAll(async () => {
  await workerPool?.end();
  await env.stop();
});

describe('keeping activity', () => {
  it('makes a guest profile with a cookie scripts cannot read, and stores only its hash', async () => {
    const r = await store('POST', '/activity', {
      body: { sessionId: randomUUID(), events: [{ id: randomUUID(), ...view('Trail Shoe') }] },
    });
    const set = r.setCookies.find((c) => c.startsWith(`${VISITOR}=`))!;
    expect(set).toMatch(/HttpOnly/);
    expect(set).toMatch(/Secure/);
    expect(set).toMatch(/SameSite=Lax/i);
    const token = set.split(';')[0]!.split('=')[1]!;
    const rows = await env.sql(`select * from app.shopper_profile`);
    expect(JSON.stringify(rows)).not.toContain(token);
  });

  it('stores an event sent twice once, and a reload not at all', async () => {
    const body = {
      sessionId: randomUUID(),
      events: [{ id: randomUUID(), type: 'wishlist_add', product: made['Desk Lamp']!.slug }],
    };
    const cookie = cookieFrom(must(await store('POST', '/activity', { body }), 204), VISITOR)!;
    must(await store('POST', '/activity', { body, cookie }), 204);
    expect(await events('id = $1', [body.events[0]!.id])).toHaveLength(1);
    const scores = async () =>
      (
        await env.sql<any>(
          `select p.interests from app.shopper_profile p join app.shopper_event e on e.profile_id = p.id where e.id = $1`,
          [body.events[0]!.id],
        )
      )[0].interests.products[made['Desk Lamp']!.id];
    expect((await scores()).score).toBeCloseTo(5, 1);
    await act([view('Desk Lamp')], cookie);
    await act([view('Desk Lamp')], cookie);
    expect((await scores()).views).toBe(1);
  });

  it('keeps every one of many batches sent at once', async () => {
    const cookie = await act([view('Desk Lamp')]);
    const names = ['Floor Lamp', 'Paper Lamp', 'Wool Sock', 'Sport Sock', 'Road Shoe'];
    await Promise.all(names.map((n) => act([view(n)], cookie)));
    const { recent } = Object.fromEntries(
      must(
        await store('GET', '/recommendations/recent?limit=10', { cookie }),
        200,
      ).body.sections.map((s: any) => [s.strategy, s.products]),
    ) as any;
    expect(recent).toHaveLength(6);
  });

  it('refuses malformed, oversized and made-up events, and skips unknown products', async () => {
    const send = async (event: object, n = 1) =>
      (
        await store('POST', '/activity', {
          body: {
            sessionId: randomUUID(),
            events: Array.from({ length: n }, () => ({ id: randomUUID(), ...event })),
          },
        })
      ).status;
    expect(await send({ type: 'purchase', product: made['Desk Lamp']!.slug })).toBe(422);
    expect(await send({ ...view('Desk Lamp'), email: 'a@b.c' })).toBe(422);
    expect(await send(view('Desk Lamp'), 21)).toBe(422);
    expect(await send({ type: 'product_view', product: 'not-here' })).toBe(204);
    expect(await events(`type = 'purchase'`)).toEqual([]);
  });

  it('is refused from another site', async () => {
    const r = await store('POST', '/activity', {
      origin: 'https://evil.example',
      body: { sessionId: randomUUID(), events: [{ id: randomUUID(), ...view('Desk Lamp') }] },
    });
    expect(r.status).toBe(403);
  });

  it('does not keep contact details typed into the search', async () => {
    const cookie = await act([{ type: 'search', term: 'lamp sita@example.com 9812345678' }]);
    const rows = await events(`type = 'search'`);
    expect(rows.at(-1).terms).toEqual(['lamp']);
    expect(cookie).toBeTruthy();
  });
});

describe('the shopper’s choice', () => {
  const profiles = async () =>
    Number((await env.sql<any>(`select count(*) as n from app.shopper_profile`))[0].n);

  it('keeps nothing when the browser asks not to be tracked', async () => {
    const before = await profiles();
    for (const headers of [{ 'sec-gpc': '1' }, { dnt: '1' }]) {
      const r = await store('POST', '/activity', {
        headers: headers as any,
        body: { sessionId: randomUUID(), events: [{ id: randomUUID(), ...view('Desk Lamp') }] },
      });
      expect(r.status).toBe(204);
      expect(r.setCookies).toEqual([]);
    }
    expect(await profiles()).toBe(before);
    const state = must(await store('GET', '/activity', { headers: { 'sec-gpc': '1' } }), 200).body;
    expect(state).toEqual({ personalised: false, offBecause: 'browser', hasHistory: false });
  });

  it('forgets on request, and stays off until turned on', async () => {
    const cookie = await act([{ type: 'wishlist_add', product: made['Desk Lamp']!.slug }]);
    const before = await profiles();
    const off = must(
      await store('PUT', '/activity', { cookie, body: { personalised: false } }),
      204,
    );
    expect(await profiles()).toBe(before - 1);
    const choice = cookieFrom(off, '__Host-store_activity')!;
    await act([view('Floor Lamp')], choice);
    expect(await profiles()).toBe(before - 1);
    expect(await lists('placement=home', choice)).not.toHaveProperty('recent');
    const on = must(
      await store('PUT', '/activity', { cookie: choice, body: { personalised: true } }),
      204,
    );
    expect(on.setCookies.some((c) => /__Host-store_activity=;/.test(c))).toBe(true);
  });
});

describe('recommendations', () => {
  it('differ with what each shopper did, and leave out what is sold out', async () => {
    const runner = await act([
      { type: 'search', term: 'shoe' },
      view('Trail Shoe'),
      { type: 'cart_add', variantId: made['Trail Shoe']!.variant },
    ]);
    const reader = await act([
      { type: 'category_view', category: 'lamps' },
      view('Desk Lamp'),
      { type: 'wishlist_add', product: made['Desk Lamp']!.slug },
    ]);
    const forRunner = (await lists('placement=home', runner))['for-you']!;
    const forReader = (await lists('placement=home', reader))['for-you']!;
    expect(forRunner[0]).toMatch(/Shoe/);
    expect(forRunner[0]).toBe('Road Shoe');
    expect(forReader[0]).toMatch(/Lamp/);
    expect([...forRunner, ...forReader]).not.toContain('Sold Out Shoe');
    // Already in the bag.
    expect(forRunner).not.toContain('Trail Shoe');
  });

  it('do not repeat a product across the lists of a page, except what was viewed', async () => {
    const cookie = await act([
      { type: 'search', term: 'shoe' },
      view('Trail Shoe'),
      view('Road Shoe'),
      view('Desk Lamp'),
    ]);
    const { recent, ...rest } = await lists('placement=home', cookie);
    expect(recent).toHaveLength(3);
    const all = Object.values(rest).flat();
    expect(new Set(all).size).toBe(all.length);
  });

  it('see an activity at once', async () => {
    const cookie = await act([view('Trail Shoe')]);
    await lists('placement=home', cookie);
    await act([{ type: 'wishlist_add', product: made['Desk Lamp']!.slug }], cookie);
    expect((await lists('placement=home', cookie))['for-you']![0]).toMatch(/Lamp/);
  });

  it('follow stock at once, though the lists are kept', async () => {
    const before = must(await store('GET', `/products/${made['Trail Shoe']!.slug}`), 200).body
      .related;
    expect(before.map((p: any) => p.title)).not.toContain('Sold Out Shoe');
    const stock = (delta: number) =>
      api(env, owner, 'POST', `/inventory/variants/${made['Road Shoe']!.variant}/adjustments`, {
        delta,
        reason: 'correction',
        note: 'test',
      });
    expect(before[0].title).toBe('Road Shoe');
    must(await stock(-100), 201);
    const gone = must(await store('GET', `/products/${made['Trail Shoe']!.slug}`), 200).body
      .related;
    expect(gone.map((p: any) => p.title)).not.toContain('Road Shoe');
    must(await stock(100), 201);
  });

  it('follow a product being taken off the shop', async () => {
    const id = made['Leather Shoe']!.id;
    const related = async () =>
      must(await store('GET', `/products/${made['Trail Shoe']!.slug}`), 200).body.related.map(
        (p: any) => p.title,
      );
    expect(await related()).toContain('Leather Shoe');
    must(await api(env, owner, 'POST', `/products/${id}/unpublish`), 200);
    expect(await related()).not.toContain('Leather Shoe');
    must(await api(env, owner, 'POST', `/products/${id}/publish`), 200);
  });

  it('order a search by taste without adding or losing a result', async () => {
    const cookie = await act([{ type: 'wishlist_add', product: made['Floor Lamp']!.slug }]);
    const titles = async (path: string, o = {}) =>
      must(await store('GET', path, o), 200).body.data.map((p: any) => p.title);
    const plain = await titles('/search?q=lamp');
    const mine = await titles('/search?q=lamp&sort=recommended', { cookie });
    expect(mine.toSorted()).toEqual(plain.toSorted());
    const filtered = await titles('/search?q=lamp&sort=recommended&maxPrice=200000', { cookie });
    expect(filtered).toEqual(['Paper Lamp']);

    const first = must(
      await store('GET', '/categories/shoes?sort=recommended&limit=2', { cookie }),
      200,
    ).body;
    const rest = must(
      await store(
        'GET',
        `/categories/shoes?sort=recommended&limit=10&cursor=${first.page.nextCursor}`,
        { cookie },
      ),
      200,
    ).body;
    expect(first.total).toBe(5);
    expect(new Set([...first.data, ...rest.data].map((p: any) => p.slug)).size).toBe(5);
  });

  it('answer only with the shopper’s own, uncached', async () => {
    await act([{ type: 'wishlist_add', product: made['Desk Lamp']!.slug }]);
    const r = must(await store('GET', '/recommendations?placement=home'), 200);
    expect(r.body.personalised).toBe(false);
    expect(r.headers['cache-control']).toBe('private, no-store');
    expect(
      Object.keys(await lists('placement=home', `${VISITOR}=${'A'.repeat(43)}`)),
    ).not.toContain('for-you');
  });
});

describe('orders and the worker', () => {
  let buyer: string;
  let placed: string;

  it('records a purchase from the order itself and stops suggesting it', async () => {
    buyer = await act([
      {
        type: 'recommendation_view',
        placement: 'home',
        strategy: 'trending',
        products: [made['Wool Sock']!.slug, made['Desk Lamp']!.slug],
      },
      {
        type: 'recommendation_click',
        placement: 'home',
        strategy: 'trending',
        product: made['Wool Sock']!.slug,
      },
      { type: 'cart_add', variantId: made['Wool Sock']!.variant },
    ]);
    placed = await order(['Wool Sock', 'Trail Shoe'], buyer);
    const rows = await eventually(() => events(`type = 'purchase'`), 2);
    const lines = await env.sql<any>(`select id from app.order_line where order_id = $1`, [placed]);
    expect(rows.map((r) => r.id).toSorted()).toEqual(lines.map((l) => l.id).toSorted());
    const all = Object.entries(await lists('placement=home', buyer))
      .filter(([s]) => s !== 'recent')
      .flatMap(([, t]) => t);
    expect(all).not.toContain('Wool Sock');
  });

  it('keeps nothing of an order by a shopper without a profile', async () => {
    const before = (await events()).length;
    await order(['Desk Lamp']);
    await new Promise((r) => setTimeout(r, 300));
    expect(await events()).toHaveLength(before);
  });

  it('claims “bought together” only from enough real orders', async () => {
    await count();
    forgetFigures();
    const q = `placement=product&product=${made['Trail Shoe']!.slug}`;
    expect(await lists(q)).not.toHaveProperty('together');

    await order(['Wool Sock', 'Trail Shoe']);
    await order(['Desk Lamp', 'Sport Sock']);
    const cancelled = await order(['Paper Lamp', 'Trail Shoe']);
    const cancelledToo = await order(['Paper Lamp', 'Trail Shoe']);
    for (const id of [cancelled, cancelledToo]) {
      const r = await api(env, owner, 'POST', `/orders/${id}/cancel`, { reason: 'Test' });
      expect(r.status).toBeLessThan(300);
    }
    await count();
    const fresh = await env.sql<any>(`select * from app.product_pair`);
    expect(fresh).toHaveLength(2);
    forgetFigures();
    (env.app.get(RecommendationsService) as any).kept.clear();
    expect((await lists(q)).together).toEqual(['Wool Sock']);
    // In a bag with both there is nothing left to add.
    const both = `placement=cart&product=${made['Trail Shoe']!.slug}&product=${made['Wool Sock']!.slug}`;
    expect(await lists(both)).not.toHaveProperty('together');
  });

  it('shows a new visitor what sells, never an empty list', async () => {
    const r = must(await store('GET', '/recommendations?placement=home'), 200).body;
    expect(r.sections.length).toBeGreaterThan(0);
    const bag = must(await store('GET', '/recommendations?placement=cart'), 200).body;
    expect(bag.sections).toHaveLength(1);
    for (const s of r.sections) expect(s.products.length, s.strategy).toBeGreaterThan(1);
    const best = must(await store('GET', '/recommendations/best-sellers'), 200).body.sections[0];
    expect(
      best.products
        .map((p: any) => p.title)
        .slice(0, 3)
        .toSorted(),
    ).toEqual(['Desk Lamp', 'Trail Shoe', 'Wool Sock']);
  });

  it('deletes old activity and idle profiles, and nothing newer', async () => {
    const old = await act([view('Desk Lamp')]);
    await env.sql(
      `update app.shopper_event set created_at = now() - interval '91 days'
        where id = (select id from app.shopper_event order by created_at desc limit 1)`,
    );
    const before = (await events()).length;
    await env.sql(
      `update app.shopper_profile set last_seen_at = now() - interval '181 days'
        where id = (select id from app.shopper_profile order by created_at desc limit 1)`,
    );
    await count();
    expect(await events()).toHaveLength(before - 1);
    expect(must(await store('GET', '/activity', { cookie: old }), 200).body.hasHistory).toBe(false);
  });

  it('gives the worker no way to read interests or who ordered', async () => {
    const asWorker = async (sql: string) => {
      const c = await workerPool.connect();
      try {
        await c.query(sql);
        return 'read';
      } catch (e) {
        return (e as { code: string }).code;
      } finally {
        c.release();
      }
    };
    for (const sql of [
      'select interests from app.shopper_profile',
      'select token_hash from app.shopper_profile',
      'select email from app."order"',
      'select customer_id from app."order"',
      'select line_total from app.order_line',
    ]) {
      expect(await asWorker(sql), sql).toBe('42501');
    }
  });

  it('tells staff what the recommendations led to', async () => {
    const path = '/recommendations/performance?days=30';
    const { body } = must(await api(env, owner, 'GET', path), 200);
    const trending = body.strategies.find((s: any) => s.strategy === 'trending');
    expect(trending).toEqual({
      strategy: 'trending',
      impressions: 2,
      clicks: 1,
      addsToBag: 1,
      purchases: 1,
      revenue: npr(40000),
    });
    expect(body.products[0]).toMatchObject({ title: 'Wool Sock', impressions: 1, clicks: 1 });

    must(await api(env, owner, 'POST', `/orders/${placed}/cancel`, { reason: 'Test' }), 200);
    const after = must(await api(env, owner, 'GET', path), 200).body.totals;
    expect(after).toMatchObject({ purchases: 0, revenue: npr(0) });

    const theirs = must(await api(env, other, 'GET', path), 200).body;
    expect(theirs.totals).toMatchObject({ impressions: 0, clicks: 0 });
    expect(theirs.products).toEqual([]);
    expect((await env.call('GET', `/api/v1/admin${path}`, {})).status).toBe(401);
  });
});

describe('signing in', () => {
  it('moves the guest’s activity to the account once, then adds another device’s', async () => {
    const email = 'sita@rec.test';
    const phone = await act([{ type: 'wishlist_add', product: made['Desk Lamp']!.slug }]);
    const session = await signIn(email, phone);
    expect((await lists('placement=home', session))['for-you']![0]).toMatch(/Lamp/);
    // The guest profile is gone, so its cookie no longer opens anything.
    expect(must(await store('GET', '/activity', { cookie: phone }), 200).body.hasHistory).toBe(
      false,
    );

    const laptop = await act([{ type: 'wishlist_add', product: made['Trail Shoe']!.slug }]);
    const again = await signIn(email, `${laptop}; ${phone}`);
    const mine = await env.sql<any>(
      `select p.* from app.shopper_profile p join app.customer c on c.id = p.customer_id where c.email = $1`,
      [email],
    );
    expect(mine).toHaveLength(1);
    expect(await events('profile_id = $1', [mine[0].id])).toHaveLength(2);
    const { products } = mine[0].interests;
    expect(products[made['Desk Lamp']!.id].score).toBeCloseTo(5, 1);
    expect(products[made['Trail Shoe']!.id].score).toBeCloseTo(5, 1);
    must(await store('DELETE', '/activity', { cookie: again }), 204);
    expect(await events('profile_id = $1', [mine[0].id])).toEqual([]);
  });
});

describe('when recommendations break', () => {
  it('serves products, listings and checkout without them', async () => {
    const cookie = await act([view('Desk Lamp')]);
    await env.sql(`alter table app.shopper_profile rename to broken_profile`);
    await env.sql(`alter table app.product_signal rename to broken_signal`);
    forgetFigures();
    try {
      const page = must(
        await store('GET', `/products/${made['Trail Shoe']!.slug}`, { cookie }),
        200,
      ).body;
      expect(page.related).toEqual([]);
      const found = must(await store('GET', '/search?q=lamp&sort=recommended', { cookie }), 200);
      expect(found.body.data).toHaveLength(3);
      expect(await order(['Desk Lamp'], cookie)).toBeTruthy();
    } finally {
      await env.sql(`alter table app.broken_profile rename to shopper_profile`);
      await env.sql(`alter table app.broken_signal rename to product_signal`);
    }
  });
});

describe('two stores', () => {
  it('never share activity or figures', async () => {
    const cookie = await act([{ type: 'wishlist_add', product: made['Desk Lamp']!.slug }]);
    const there = { host: otherHost, origin: `https://${otherHost}`, cookie };
    expect(must(await store('GET', '/activity', there), 200).body.hasHistory).toBe(false);
    expect(must(await store('GET', '/recommendations?placement=home', there), 200).body).toEqual({
      sections: [],
      personalised: false,
    });
    const before = (await events()).length;
    must(
      await store('POST', '/activity', {
        ...there,
        body: { sessionId: randomUUID(), events: [{ id: randomUUID(), ...view('Desk Lamp') }] },
      }),
      204,
    );
    expect(await events()).toHaveLength(before);
  });
});

describe('limits', () => {
  it('slows down one address', async () => {
    const ip = nextIp();
    await env.sql(`delete from app.rate_limit where key like '%store-activity%'`).catch(() => []);
    const statuses = new Set<number>();
    for (let i = 0; i < 130 && !statuses.has(429); i++) {
      const r = await store('POST', '/activity', {
        ip,
        body: { sessionId: randomUUID(), events: [{ id: randomUUID(), ...view('Desk Lamp') }] },
      });
      statuses.add(r.status);
    }
    expect([...statuses]).toEqual([204, 429]);
    expect(RECOMMENDATION_CONFIG.list.min).toBeGreaterThan(0);
  });
});
