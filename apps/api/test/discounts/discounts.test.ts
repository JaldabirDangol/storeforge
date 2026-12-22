/**
 * Discount codes (roadmap task 29): the admin api, authorization per role, isolation between two
 * stores, audit rows, and redemption by checkout, including races for the last use.
 */
import { createTenantDb, uuidv7, order, type TenantTx } from '@storeforge/db';
import type pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { DiscountsService } from '../../src/modules/discounts/index.js';
import { PG_POOL } from '../../src/platform/db/index.js';
import { AuthTestEnv } from '../support/auth.js';
import { ADMIN, api, createTeam, must, npr, type Team } from '../support/catalog.js';

const env = new AuthTestEnv();
let a: Team;
let b: Team;

beforeAll(async () => {
  await env.start('multi');
  a = await createTeam(env, 'disca');
  b = await createTeam(env, 'discb');
}, 180_000);

afterAll(async () => {
  await env.stop();
});

let counter = 0;
const nextCode = () => `CODE-${++counter}`;
const percent = (over: Record<string, unknown> = {}) => ({
  code: nextCode(),
  type: 'percent',
  percentOff: 10,
  ...over,
});

const asA = (method: string, path = '', body?: unknown) =>
  api(env, a.manager, method, `/discounts${path}`, body);
const create = async (over: Record<string, unknown> = {}, team = a) =>
  must(await api(env, team.owner, 'POST', '/discounts', percent(over)), 201).body;

const service = () => env.app.get(DiscountsService);
const tenantDb = () => createTenantDb(env.app.get<pg.Pool>(PG_POOL));
let orderNumber = 0;
/** A redemption needs its order row; a minimal one, rolled back with the transaction. */
const insertOrder = (tx: TenantTx, tenantId: string, id: string) =>
  tx.insert(order).values({
    tenantId,
    id,
    number: ++orderNumber,
    email: 'buyer@shop.test',
    name: 'Buyer',
    phone: '9800000000',
    province: 'Bagmati',
    district: 'Kathmandu',
    municipality: 'Kathmandu',
    street: 'Ward 1',
    deliveryZoneName: 'Valley',
    deliveryRateName: 'Standard',
    currency: 'NPR',
    subtotal: 0,
    discountAmount: 0,
    deliveryAmount: 0,
    total: 0,
    accessTokenHash: '0'.repeat(64),
  });
const redeem = (code: string, subtotal = 100_000, orderId = uuidv7(), team = a) =>
  tenantDb().run({ tenantId: team.owner.businessId }, async (tx) => {
    await insertOrder(tx, team.owner.businessId, orderId).onConflictDoNothing();
    return service().redeem(tx, team.owner.businessId, {
      code,
      orderId,
      subtotal,
      currency: 'NPR',
    });
  });
const reason = async (p: Promise<unknown>) => {
  try {
    await p;
  } catch (e) {
    return (e as { problem: { errors: { code: string }[] } }).problem.errors[0]!.code;
  }
  throw new Error('expected a refusal');
};
const usedCount = async (id: string) => (await asA('GET', `/${id}`)).body.usedCount as number;

describe('admin discounts', () => {
  it('creates, reads, changes and deletes a code, with audit rows', async () => {
    const created = must(
      await asA('POST', '', { code: ' dashain10 ', type: 'percent', percentOff: 10 }),
      201,
    ).body;
    expect(created).toMatchObject({
      code: 'DASHAIN10',
      percentOff: 10,
      amountOff: null,
      minimumOrder: null,
      usedCount: 0,
      active: true,
      status: 'active',
    });
    const changed = must(
      await asA('PATCH', `/${created.id}`, {
        type: 'fixed',
        amountOff: npr(5000),
        minimumOrder: npr(10_000),
        usageLimit: 3,
      }),
      200,
    ).body;
    expect(changed).toMatchObject({
      type: 'fixed',
      percentOff: null,
      amountOff: npr(5000),
      minimumOrder: npr(10_000),
      usageLimit: 3,
    });
    must(await asA('DELETE', `/${created.id}`), 204);
    must(await asA('GET', `/${created.id}`), 404);
    const audits = await env.sql<{ action: string }>(
      'select action from app.audit_log where entity_id = $1 order by created_at',
      [created.id],
    );
    expect(audits.map((r) => r.action)).toEqual([
      'discount.create',
      'discount.update',
      'discount.delete',
    ]);
  });

  it('refuses a duplicate code whatever its case, but lets another store use it', async () => {
    await create({ code: 'SAME-CODE' });
    const dup = must(await asA('POST', '', percent({ code: 'same-code' })), 409);
    expect(dup.body.code).toBe('CODE_TAKEN');
    await create({ code: 'SAME-CODE' }, b);
  });

  it('validates the value, the currency, the window and unknown fields', async () => {
    const bad: Record<string, unknown>[] = [
      { code: 'x' },
      { code: 'has space' },
      { percentOff: 0 },
      { percentOff: 101 },
      { percentOff: 2.5 },
      { percentOff: undefined },
      { amountOff: npr(100) },
      { type: 'fixed' },
      { type: 'fixed', percentOff: undefined, amountOff: npr(0) },
      { type: 'fixed', percentOff: undefined, amountOff: { amount: 100, currency: 'USD' } },
      { minimumOrder: npr(-1) },
      { usageLimit: 0 },
      { startsAt: '2026-12-02T00:00:00.000Z', endsAt: '2026-12-01T00:00:00.000Z' },
      { usedCount: 5 },
      { tenantId: b.owner.businessId },
    ];
    for (const over of bad) {
      const r = await asA('POST', '', percent(over));
      expect([JSON.stringify(over), r.status]).toEqual([JSON.stringify(over), 422]);
    }
    const { id } = await create();
    must(await asA('PATCH', `/${id}`, {}), 422);
    must(await asA('PATCH', `/${id}`, { type: 'fixed' }), 422);
    must(await asA('PATCH', `/${id}`, { amountOff: npr(100) }), 422);
  });

  it('lists newest first with a cursor and a search', async () => {
    const first = await create({ code: 'PAGE-1' });
    const second = await create({ code: 'PAGE-2' });
    const page = must(await asA('GET', '?q=page-&limit=1'), 200).body;
    expect(page.data.map((d: { id: string }) => d.id)).toEqual([second.id]);
    const next = must(
      await asA('GET', `?q=page-&limit=1&cursor=${page.page.nextCursor}`),
      200,
    ).body;
    expect(next.data.map((d: { id: string }) => d.id)).toEqual([first.id]);
    expect(next.page.hasMore).toBe(false);
    expect(must(await asA('GET', '?q=%25'), 200).body.data).toEqual([]);
  });
});

describe('who may manage discounts (SEC-AUTHZ)', () => {
  const routes = (id: string): [string, string, unknown?][] => [
    ['GET', '/discounts'],
    ['POST', '/discounts', percent()],
    ['GET', `/discounts/${id}`],
    ['PATCH', `/discounts/${id}`, { active: false }],
    ['DELETE', `/discounts/${id}`],
  ];

  it('owner, admin and manager may; staff get 403; no session is 401', async () => {
    const { id } = await create();
    for (const actor of [a.owner, a.admin, a.manager]) {
      must(await api(env, actor, 'GET', '/discounts'), 200);
    }
    for (const [method, path, body] of routes(id)) {
      must(await api(env, a.staff, method, path, body), 403);
      const anonymous = await env.call(method, `${ADMIN}${path}`, body ? { body } : {});
      expect(anonymous.status).toBe(401);
    }
  });

  it("another store's code is a 404 and stays unchanged (SEC-IDOR)", async () => {
    const theirs = await create({}, b);
    for (const [method, path, body] of routes(theirs.id).slice(2)) {
      must(await api(env, a.owner, method, path, body), 404);
    }
    const list = must(await asA('GET', '?limit=100'), 200).body.data as { id: string }[];
    expect(list.map((d) => d.id)).not.toContain(theirs.id);
    expect(must(await api(env, b.owner, 'GET', `/discounts/${theirs.id}`), 200).body.active).toBe(
      true,
    );
  });
});

describe('quote and redeem, for cart and checkout', () => {
  it('quotes without using the code, and redeems once per order', async () => {
    const d = await create({ percentOff: 20 });
    const quote = await tenantDb().run({ tenantId: a.owner.businessId }, (tx) =>
      service().quote(tx, d.code.toLowerCase(), { subtotal: 1000, currency: 'NPR' }),
    );
    expect(quote).toMatchObject({ ok: true, amount: 200, code: d.code });
    expect(await usedCount(d.id)).toBe(0);

    const orderId = uuidv7();
    expect(await redeem(d.code, 1000, orderId)).toEqual({
      discountId: d.id,
      code: d.code,
      amount: 200,
      currency: 'NPR',
      freeShipping: false,
    });
    await expect(redeem(d.code, 1000, orderId)).rejects.toThrow();
    expect(await usedCount(d.id)).toBe(1);
    const rows = await env.sql(
      'select amount, order_id from app.discount_redemption where discount_id = $1',
      [d.id],
    );
    expect(rows).toEqual([{ amount: '200', order_id: orderId }]);
  });

  it("refuses unknown, disabled, expired and another store's codes", async () => {
    const theirs = await create({}, b);
    const disabled = await create({ active: false });
    const expired = await create({ endsAt: '2020-01-01T00:00:00.000Z' });
    const minimum = await create({ minimumOrder: npr(5000) });
    expect(await reason(redeem('NO-SUCH-CODE'))).toBe('unknown_code');
    expect(await reason(redeem(theirs.code))).toBe('unknown_code');
    expect(await reason(redeem(disabled.code))).toBe('disabled');
    expect(await reason(redeem(expired.code))).toBe('expired');
    expect(await reason(redeem(minimum.code, 4999))).toBe('below_minimum');
  });

  it('gives the use back when the order rolls back', async () => {
    const d = await create({ usageLimit: 1 });
    await expect(
      tenantDb().run({ tenantId: a.owner.businessId }, async (tx) => {
        const orderId = uuidv7();
        await insertOrder(tx, a.owner.businessId, orderId);
        await service().redeem(tx, a.owner.businessId, {
          code: d.code,
          orderId,
          subtotal: 1000,
          currency: 'NPR',
        });
        throw new Error('out of stock');
      }),
    ).rejects.toThrow('out of stock');
    expect(await usedCount(d.id)).toBe(0);
    await redeem(d.code);
  });

  it('never passes the usage limit when orders race for it', async () => {
    const d = await create({ usageLimit: 3 });
    const results = await Promise.allSettled(Array.from({ length: 10 }, () => redeem(d.code)));
    expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(3);
    for (const r of results) {
      if (r.status === 'rejected') expect(r.reason.problem.errors[0].code).toBe('used_up');
    }
    expect(await usedCount(d.id)).toBe(3);
    expect(
      await env.sql('select 1 from app.discount_redemption where discount_id = $1', [d.id]),
    ).toHaveLength(3);
  });

  it('a used code cannot be deleted or capped below its uses', async () => {
    const d = await create();
    await redeem(d.code);
    await redeem(d.code);
    expect(must(await asA('DELETE', `/${d.id}`), 409).body.code).toBe('DISCOUNT_IN_USE');
    const capped = must(await asA('PATCH', `/${d.id}`, { usageLimit: 1 }), 422);
    expect(capped.body.errors).toEqual([{ path: 'usageLimit', code: 'below_used_count' }]);
    expect(must(await asA('PATCH', `/${d.id}`, { usageLimit: 2 }), 200).body.status).toBe(
      'used_up',
    );
  });
});
