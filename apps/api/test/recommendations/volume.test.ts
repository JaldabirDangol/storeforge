/**
 * How fast recommendations are with a large store: 10,000 products, 100,000 orders, 20,000
 * shoppers and 500,000 events. Slow and only meaningful on a quiet machine, so it runs on request:
 *
 *   RECOMMENDATIONS_VOLUME=1 bunx vitest run test/recommendations/volume.test.ts
 */
import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { SignalsWorker } from '../../src/modules/recommendations/index.js';
import { AuthTestEnv, nextIp, type CallOptions } from '../support/auth.js';

const env = new AuthTestEnv();
const host = 'volume.example.test';
let pool: pg.Pool;

const store = (method: string, path: string, o: CallOptions = {}) =>
  env.call(method, `/api/v1/store${path}`, { host, origin: `https://${host}`, ip: nextIp(), ...o });

const report: Record<string, string> = {};

async function time(name: string, n: number, atOnce: number, run: (i: number) => Promise<number>) {
  const ms: number[] = [];
  let next = 0;
  await Promise.all(
    Array.from({ length: atOnce }, async () => {
      while (next < n) {
        const i = next++;
        const from = performance.now();
        expect(await run(i)).toBeLessThan(300);
        ms.push(performance.now() - from);
      }
    }),
  );
  ms.sort((a, b) => a - b);
  const at = (q: number) => ms[Math.min(ms.length - 1, Math.floor(ms.length * q))]!;
  report[`${name} (${atOnce} at once)`] =
    `p50 ${at(0.5).toFixed(0)} ms, p95 ${at(0.95).toFixed(0)} ms, max ${ms.at(-1)!.toFixed(0)} ms`;
  return at(0.95);
}

describe.runIf(process.env.RECOMMENDATIONS_VOLUME)('a large store', () => {
  beforeAll(async () => {
    await env.start('multi');
    const owner = await env.createOwner('owner@volume.test', 'Volume Shop');
    await env.sql(
      `insert into app.tenant_domain (tenant_id, host, verified_at) values ($1, $2, now())`,
      [owner.businessId, host],
    );
    const seed = await readFile(
      new URL('../../../../tests/load/seed-perf.sql', import.meta.url),
      'utf8',
    );
    await env.sql(seed.replace(/^\\set.*$/m, ''));
    // The seed has one product per order; give 40 % of them up to three more, and add activity.
    await env.sql(`
      insert into app.order_line (tenant_id, id, order_id, variant_id, product_title, unit_price,
          quantity, line_total, position)
      select o.tenant_id, gen_random_uuid(), o.id, v.id, 'Extra', v.price_amount, 1, v.price_amount, s
        from app."order" o cross join generate_series(1, 3) s
        join app.product p on p.slug = 'product-' || (1 + (o.number * 7 + s * 13) % 10000)
        join app.product_variant v on v.product_id = p.id and v.position = 0
       where o.number % 5 < 2 and s <= 1 + o.number % 3`);
    await env.sql(`
      insert into app.shopper_profile (tenant_id, id, token_hash, interests, last_seen_at)
      select (select tenant_id from app.tenant_settings limit 1), gen_random_uuid(),
             encode(sha256(g::text::bytea), 'hex'),
             '{"at":0,"categories":{},"brands":{},"options":{},"terms":{},"price":{"weight":0,"sum":0,"squares":0},"products":{},"bought":{}}',
             now() from generate_series(1, 20000) g`);
    await env.sql(`
      with who as (select tenant_id, id, row_number() over () as n from app.shopper_profile),
           what as (select id, row_number() over () as n from app.product)
      insert into app.shopper_event (tenant_id, id, profile_id, session_id, type, product_id,
          placement, strategy, shown, created_at)
      select who.tenant_id, gen_random_uuid(), who.id, gen_random_uuid(),
             case when g % 10 = 0 then 'cart_add' when g % 10 = 1 then 'recommendation_click'
                  when g % 10 = 2 then 'recommendation_view' else 'product_view' end,
             case when g % 10 = 2 then null else what.id end,
             case when g % 10 in (1, 2) then 'home' end,
             case when g % 10 in (1, 2) then 'trending' end,
             case when g % 10 = 2 then array[what.id] end,
             now() - (g % 80) * interval '1 day'
        from generate_series(1, 500000) g
        join who on who.n = 1 + g % 20000
        join what on what.n = 1 + (g::bigint * g) % 10000`);
    await env.sql('analyze');
    pool = new pg.Pool({ connectionString: env.workerUrl, max: 2 });
  }, 600_000);

  afterAll(async () => {
    console.log(report);
    await pool?.end();
    await env.stop();
  });

  it('answers quickly', { timeout: 600_000 }, async () => {
    const errors: unknown[] = [];
    const from = performance.now();
    await new SignalsWorker(pool, { log() {}, error: (e: unknown) => errors.push(e) }).runOnce();
    report['worker, one full round'] = `${(performance.now() - from).toFixed(0)} ms`;
    expect(errors).toEqual([]);
    const [sizes] = await env.sql(
      `select (select count(*) from app.product_signal) as signals, (select count(*) from app.product_pair) as pairs`,
    );
    report.rows = JSON.stringify(sizes);

    await time(
      'first request after a start',
      1,
      1,
      async () => (await store('GET', '/recommendations?placement=home')).status,
    );
    const act = async (n: number, cookie?: string) => {
      const r = await store('POST', '/activity', {
        ...(cookie ? { cookie } : {}),
        body: {
          sessionId: randomUUID(),
          events: [
            { id: randomUUID(), type: 'search', term: ['wool shawl', 'silk', 'hemp bag'][n % 3] },
            {
              id: randomUUID(),
              type: 'product_view',
              product: `product-${1 + ((n * 37) % 10000)}`,
            },
            {
              id: randomUUID(),
              type: 'product_view',
              product: `product-${1 + ((n * 91) % 10000)}`,
            },
          ],
        },
      });
      return {
        status: r.status,
        cookie: r.setCookies.find((c) => c.startsWith('__Host-store_visitor='))?.split(';')[0],
      };
    };
    const cookies: string[] = [];
    await time('record activity, new guest', 200, 1, async (i) => {
      const r = await act(i);
      cookies.push(r.cookie!);
      return r.status;
    });
    await time(
      'record activity, known guest',
      200,
      10,
      async (i) => (await act(i + 500, cookies[i])).status,
    );
    const home = async (i: number) =>
      (await store('GET', '/recommendations?placement=home', { cookie: cookies[i % 200]! })).status;
    const product = async (i: number) =>
      (
        await store('GET', `/recommendations?placement=product&product=product-${1 + (i % 200)}`, {
          cookie: cookies[i % 200]!,
        })
      ).status;
    await time('home, not kept yet', 200, 1, home);
    const kept = await time('home, kept', 400, 1, home);
    await time('product, not kept yet', 200, 1, product);
    await time('product, kept', 400, 1, product);
    const busy = await time('home, kept', 400, 10, home);
    await time(
      'product page itself',
      200,
      1,
      async (i) => (await store('GET', `/products/product-${1 + i}`)).status,
    );
    await time(
      'search, recommended order',
      100,
      1,
      async (i) =>
        (await store('GET', '/search?q=wool&sort=recommended', { cookie: cookies[i % 200]! }))
          .status,
    );
    await time(
      'search, newest first',
      100,
      1,
      async () => (await store('GET', '/search?q=wool')).status,
    );
    expect(kept).toBeLessThan(200);
    expect(busy).toBeLessThan(400);
  });
});
