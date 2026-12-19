/**
 * Customers in the dashboard (roadmap task 25): list, search, pagination, detail, orders by account
 * and by guest email, authorization per role and isolation between two stores.
 */
import { createTenantDb, customer, order, uuidv7 } from '@storeforge/db';
import type pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { PG_POOL } from '../../src/platform/db/index.js';
import { AuthTestEnv } from '../support/auth.js';
import { api, createTeam, must, npr, type Team } from '../support/catalog.js';

const env = new AuthTestEnv();
let a: Team;
let b: Team;
const ids = { sita: uuidv7(), ram: uuidv7(), other: uuidv7() };
let orderNumber = 0;

const run = (team: Team, fn: Parameters<ReturnType<typeof createTenantDb>['run']>[1]) =>
  createTenantDb(env.app.get<pg.Pool>(PG_POOL)).run({ tenantId: team.owner.businessId }, fn);

const addCustomer = (team: Team, id: string, email: string, name: string | null) =>
  run(team, (tx) =>
    tx.insert(customer).values({
      tenantId: team.owner.businessId,
      id,
      email,
      name,
      emailVerifiedAt: new Date(),
    }),
  );

const addOrder = (team: Team, over: Partial<typeof order.$inferInsert>) =>
  run(team, (tx) =>
    tx.insert(order).values({
      tenantId: team.owner.businessId,
      id: uuidv7(),
      number: ++orderNumber,
      email: 'sita@shop.test',
      name: 'Sita K',
      phone: '9800000001',
      province: 'Bagmati',
      district: 'Kathmandu',
      municipality: 'Kathmandu',
      street: 'Ward 1',
      deliveryZoneName: 'Valley',
      deliveryRateName: 'Standard',
      currency: 'NPR',
      subtotal: over.total ?? 100,
      discountAmount: 0,
      deliveryAmount: 0,
      total: 100,
      accessTokenHash: '0'.repeat(64),
      ...over,
    }),
  );

beforeAll(async () => {
  await env.start('multi');
  a = await createTeam(env, 'custa');
  b = await createTeam(env, 'custb');
  await addCustomer(a, ids.sita, 'sita@shop.test', 'Sita K');
  await addCustomer(a, ids.ram, 'ram@shop.test', null);
  await addCustomer(b, ids.other, 'sita@shop.test', 'Other Sita');
  await addOrder(a, { customerId: ids.sita, total: 500 });
  await addOrder(a, { customerId: ids.sita, total: 900, status: 'cancelled' });
  // A guest order with the same address in another letter case, and someone else's.
  await addOrder(a, { email: 'Sita@Shop.test', total: 250, district: 'Lalitpur' });
  await addOrder(a, { email: 'stranger@shop.test', total: 7 });
  await addOrder(b, { total: 3 });
}, 180_000);

afterAll(async () => {
  await env.stop();
});

const get = (path: string, actor = a.manager) => api(env, actor, 'GET', `/customers${path}`);

describe('admin customers', () => {
  it('lists newest first with totals that leave cancelled orders out', async () => {
    const { body } = must(await get(''), 200);
    expect(body.data.map((c: { id: string }) => c.id)).toEqual([ids.ram, ids.sita]);
    expect(body.data[1]).toMatchObject({
      phone: '9800000001',
      district: 'Lalitpur',
      orderCount: 2,
      totalSpent: npr(750),
    });
    expect(body.data[0]).toMatchObject({
      orderCount: 0,
      totalSpent: npr(0),
      district: null,
      lastOrderAt: null,
    });
  });

  it('pages and searches by name, email and order phone', async () => {
    const first = must(await get('?limit=1'), 200).body;
    expect(first.page.hasMore).toBe(true);
    const second = must(await get(`?limit=1&cursor=${first.page.nextCursor}`), 200).body;
    expect(second.data[0].id).toBe(ids.sita);
    expect(second.page.hasMore).toBe(false);
    for (const q of ['sita k', 'SITA@', '000001']) {
      const { body } = must(await get(`?q=${encodeURIComponent(q)}`), 200);
      expect(body.data.map((c: { id: string }) => c.id)).toEqual([ids.sita]);
    }
    expect(must(await get('?q=%25'), 200).body.data).toEqual([]);
    must(await get('?cursor=nonsense'), 422);
  });

  it('shows one customer with the orders of the account and of the guest address', async () => {
    const detail = must(await get(`/${ids.sita}`), 200).body;
    expect(detail.lastAddress).toMatchObject({ district: 'Lalitpur', street: 'Ward 1' });
    const first = must(await get(`/${ids.sita}/orders?limit=2`), 200).body;
    const rest = must(
      await get(`/${ids.sita}/orders?limit=2&cursor=${first.page.nextCursor}`),
      200,
    ).body;
    const orders = [...first.data, ...rest.data];
    expect(orders.map((o) => [o.total.amount, o.status, o.guest])).toEqual([
      [250, 'pending', true],
      [900, 'cancelled', false],
      [500, 'pending', false],
    ]);
  });

  it('is for owner, admin and manager; staff get 403, no session 401', async () => {
    for (const actor of [a.owner, a.admin, a.manager]) must(await get('', actor), 200);
    for (const path of ['', `/${ids.sita}`, `/${ids.sita}/orders`]) {
      must(await get(path, a.staff), 403);
      must(await env.call('GET', `/api/v1/admin/customers${path}`), 401);
    }
  });

  it('keeps stores apart', async () => {
    const { body } = must(await get('', b.owner), 200);
    expect(body.data).toHaveLength(1);
    expect(body.data[0]).toMatchObject({ id: ids.other, orderCount: 1, totalSpent: npr(3) });
    for (const path of [`/${ids.sita}`, `/${ids.sita}/orders`]) {
      must(await get(path, b.owner), 404);
    }
    must(await get(`/${ids.other}`), 404);
  });
});
