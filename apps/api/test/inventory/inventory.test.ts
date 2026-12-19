/**
 * Inventory (roadmap task 18): stock per variant, adjustments and history, authorization per
 * role, isolation between two stores, audit rows, and races on the stock of one variant.
 */
import { createTenantDb } from '@storeforge/db';
import type pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { ROLE_PERMISSIONS } from '@storeforge/contracts';
import { InventoryService } from '../../src/modules/inventory/index.js';
import { PG_POOL } from '../../src/platform/db/index.js';
import { AuthTestEnv } from '../support/auth.js';
import {
  ADMIN,
  api,
  createTeam,
  must,
  optionProduct,
  simpleProduct,
  type Team,
} from '../support/catalog.js';

/** The problem a promise was rejected with; fails the test when it resolves. */
async function rejection(p: Promise<unknown>) {
  try {
    await p;
  } catch (e) {
    return e as { problem: { code: string; errors: { path: string }[] } };
  }
  throw new Error('expected the call to be rejected');
}

const env = new AuthTestEnv();
let a: Team;
let b: Team;

beforeAll(async () => {
  await env.start('multi');
  a = await createTeam(env, 'inva');
  b = await createTeam(env, 'invb');
}, 180_000);

afterAll(async () => {
  await env.stop();
});

const asA = (method: string, path: string, body?: unknown) =>
  api(env, a.manager, method, `/inventory${path}`, body);

/** A new simple product of store A, and the id of its only variant. */
async function newVariant(team: Team = a): Promise<string> {
  const p = must(await api(env, team.owner, 'POST', '/products', simpleProduct()), 201).body;
  return p.variants[0].id as string;
}

const adjust = (variantId: string, body: Record<string, unknown>, actor = a.manager) =>
  api(env, actor, 'POST', `/inventory/variants/${variantId}/adjustments`, body);

describe('reading stock', () => {
  it('a variant that was never stocked has 0, with its product and option labels', async () => {
    const p = must(await api(env, a.owner, 'POST', '/products', optionProduct()), 201).body;
    const first = p.variants[0];
    const r = must(await asA('GET', `/variants/${first.id}`), 200);
    expect(r.body).toMatchObject({
      variantId: first.id,
      productId: p.id,
      productTitle: p.title,
      variantLabel: 'S / Red',
      sku: first.sku,
      available: 0,
      updatedAt: null,
    });
    const simple = await newVariant();
    expect(must(await asA('GET', `/variants/${simple}`), 200).body.variantLabel).toBeNull();
  });

  it('lists variants with their stock, filters by search text and pages by cursor', async () => {
    const p = must(await api(env, a.owner, 'POST', '/products', optionProduct()), 201).body;
    await adjust(p.variants[1].id, { delta: 7, reason: 'received' });
    const all = must(await asA('GET', `?productId=${p.id}&limit=3`), 200);
    expect(all.body.data).toHaveLength(3);
    expect(all.body.page.hasMore).toBe(true);
    const rest = must(
      await asA('GET', `?productId=${p.id}&limit=3&cursor=${all.body.page.nextCursor}`),
      200,
    );
    const seen = [...all.body.data, ...rest.body.data].map(
      (i: { variantId: string }) => i.variantId,
    );
    expect(seen).toEqual(p.variants.map((v: { id: string }) => v.id));
    expect(rest.body.page.hasMore).toBe(false);
    const stocked = [...all.body.data, ...rest.body.data].find(
      (i: { variantId: string }) => i.variantId === p.variants[1].id,
    );
    expect(stocked.available).toBe(7);
    const bySku = must(await asA('GET', `?q=${encodeURIComponent(p.variants[2].sku)}`), 200);
    expect(bySku.body.data.map((i: { variantId: string }) => i.variantId)).toEqual([
      p.variants[2].id,
    ]);
  });

  it('does not list archived products', async () => {
    const p = must(await api(env, a.owner, 'POST', '/products', simpleProduct()), 201).body;
    must(await api(env, a.owner, 'DELETE', `/products/${p.id}`), 204);
    const r = must(await asA('GET', `?productId=${p.id}`), 200);
    expect(r.body.data).toEqual([]);
  });

  it('refuses a bad cursor, limit or filter', async () => {
    expect((await asA('GET', '?cursor=nope!')).status).toBe(422);
    expect((await asA('GET', '?limit=0')).status).toBe(422);
    expect((await asA('GET', '?productId=x')).status).toBe(422);
    expect((await asA('GET', '/variants/not-a-uuid')).status).toBe(422);
  });
});

describe('adjusting stock', () => {
  it('adds and removes stock, with a history entry and an audit row each', async () => {
    const v = await newVariant();
    const added = must(
      await adjust(v, { delta: 10, reason: 'received', note: 'Delivery 12' }),
      201,
    );
    expect(added.body.stock).toMatchObject({ variantId: v, available: 10 });
    expect(added.body.movement).toMatchObject({
      variantId: v,
      delta: 10,
      balanceAfter: 10,
      reason: 'received',
      note: 'Delivery 12',
      actorUserId: a.manager.userId,
      reference: null,
    });
    const removed = must(await adjust(v, { delta: -3, reason: 'damaged' }), 201);
    expect(removed.body.stock.available).toBe(7);
    expect(removed.body.movement).toMatchObject({ delta: -3, balanceAfter: 7, note: null });
    expect(must(await asA('GET', `/variants/${v}`), 200).body.available).toBe(7);

    const history = must(await asA('GET', `/variants/${v}/movements`), 200);
    expect(history.body.data.map((m: { delta: number }) => m.delta)).toEqual([-3, 10]);
    expect(history.body.data.map((m: { balanceAfter: number }) => m.balanceAfter)).toEqual([7, 10]);

    const audits = await env.sql<{ action: string; actor_user_id: string; data: unknown }>(
      "select action, actor_user_id, data from app.audit_log where entity_type = 'variant' and entity_id = $1 order by id",
      [v],
    );
    expect(audits.map((r) => r.action)).toEqual(['inventory.adjust', 'inventory.adjust']);
    expect(audits[0]!.actor_user_id).toBe(a.manager.userId);
    expect(audits[1]!.data).toMatchObject({ delta: -3, balanceAfter: 7, reason: 'damaged' });
  });

  it('sets a counted quantity as a delta; the same quantity is a 422', async () => {
    const v = await newVariant();
    await adjust(v, { delta: 4, reason: 'received' });
    const r = must(await adjust(v, { quantity: 9, reason: 'recount' }), 201);
    expect(r.body.movement).toMatchObject({ delta: 5, balanceAfter: 9, reason: 'recount' });
    const same = await adjust(v, { quantity: 9, reason: 'recount' });
    expect(same.status).toBe(422);
    expect(same.body.code).toBe('NO_CHANGE');
    const down = must(await adjust(v, { quantity: 0, reason: 'recount' }), 201);
    expect(down.body.movement.delta).toBe(-9);
  });

  it('refuses to go below zero with 409 and leaves stock, history and audit untouched', async () => {
    const v = await newVariant();
    await adjust(v, { delta: 2, reason: 'received' });
    const r = await adjust(v, { delta: -3, reason: 'lost' });
    expect(r.status).toBe(409);
    expect(r.body).toMatchObject({ code: 'INSUFFICIENT_STOCK' });
    const none = await adjust(await newVariant(), { delta: -1, reason: 'lost' });
    expect(none.status).toBe(409);
    expect(must(await asA('GET', `/variants/${v}`), 200).body.available).toBe(2);
    expect(must(await asA('GET', `/variants/${v}/movements`), 200).body.data).toHaveLength(1);
    const audits = await env.sql('select 1 from app.audit_log where entity_id = $1', [v]);
    expect(audits).toHaveLength(1);
  });

  it('refuses stock above the limit', async () => {
    const v = await newVariant();
    must(await adjust(v, { delta: 1_000_000_000, reason: 'received' }), 201);
    expect((await adjust(v, { delta: 1, reason: 'received' })).status).toBe(409);
    expect((await adjust(v, { delta: 1_000_000_001, reason: 'received' })).status).toBe(422);
  });

  it('validates the body (SEC-INPUT-01) and writes nothing', async () => {
    const v = await newVariant();
    const bad: Record<string, unknown>[] = [
      {},
      { reason: 'received' },
      { delta: 1 },
      { delta: 0, reason: 'received' },
      { delta: 1.5, reason: 'received' },
      { delta: '1', reason: 'received' },
      { delta: 1, quantity: 1, reason: 'received' },
      { quantity: -1, reason: 'recount' },
      { delta: 1, reason: 'order_placed' },
      { delta: 1, reason: 'gift' },
      { delta: 1, reason: 'received', note: '' },
      { delta: 1, reason: 'received', note: 'x'.repeat(501) },
      { delta: 1, reason: 'received', variantId: v },
      { delta: 1, reason: 'received', tenantId: a.owner.businessId },
    ];
    for (const body of bad) {
      const r = await adjust(v, body);
      expect(r.status, JSON.stringify(body)).toBe(422);
    }
    expect(must(await asA('GET', `/variants/${v}/movements`), 200).body.data).toEqual([]);
    expect(await env.sql('select 1 from app.audit_log where entity_id = $1', [v])).toHaveLength(0);
  });

  it('a deleted variant is a 404, and its stock history goes with it', async () => {
    const p = must(await api(env, a.owner, 'POST', '/products', optionProduct()), 201).body;
    const v = p.variants[0].id;
    await adjust(v, { delta: 3, reason: 'received' });
    must(await api(env, a.owner, 'DELETE', `/products/${p.id}/variants/${v}`), 204);
    expect((await asA('GET', `/variants/${v}`)).status).toBe(404);
    expect((await adjust(v, { delta: 1, reason: 'received' })).status).toBe(404);
    expect(
      await env.sql('select 1 from app.inventory_movement where variant_id = $1', [v]),
    ).toEqual([]);
  });

  it('pages the history newest first', async () => {
    const v = await newVariant();
    for (let i = 1; i <= 5; i += 1) await adjust(v, { delta: i, reason: 'received' });
    const first = must(await asA('GET', `/variants/${v}/movements?limit=2`), 200);
    const second = must(
      await asA('GET', `/variants/${v}/movements?limit=2&cursor=${first.body.page.nextCursor}`),
      200,
    );
    const third = must(
      await asA('GET', `/variants/${v}/movements?limit=2&cursor=${second.body.page.nextCursor}`),
      200,
    );
    const deltas = [first, second, third].flatMap((r) =>
      r.body.data.map((m: { delta: number }) => m.delta),
    );
    expect(deltas).toEqual([5, 4, 3, 2, 1]);
    expect(third.body.page.hasMore).toBe(false);
  });
});

describe('races on one variant', () => {
  it('concurrent additions all land: no lost update, and every balance is distinct', async () => {
    const v = await newVariant();
    const results = await Promise.all(
      Array.from({ length: 15 }, () => adjust(v, { delta: 1, reason: 'received' })),
    );
    expect(results.map((r) => r.status)).toEqual(Array(15).fill(201));
    expect(must(await asA('GET', `/variants/${v}`), 200).body.available).toBe(15);
    const rows = await env.sql<{ balance_after: number }>(
      'select balance_after from app.inventory_movement where variant_id = $1 order by balance_after',
      [v],
    );
    expect(rows.map((r) => r.balance_after)).toEqual(Array.from({ length: 15 }, (_, i) => i + 1));
  });

  it('five staff removing the last unit at once: exactly one wins, stock ends at 0', async () => {
    const v = await newVariant();
    await adjust(v, { delta: 1, reason: 'received' });
    const results = await Promise.all(
      Array.from({ length: 5 }, () => adjust(v, { delta: -1, reason: 'lost' })),
    );
    expect(results.filter((r) => r.status === 201)).toHaveLength(1);
    expect(results.filter((r) => r.status === 409)).toHaveLength(4);
    expect(must(await asA('GET', `/variants/${v}`), 200).body.available).toBe(0);
    expect(
      await env.sql('select 1 from app.inventory_movement where variant_id = $1', [v]),
    ).toHaveLength(2);
  });

  it('mixed additions and removals add up exactly', async () => {
    const v = await newVariant();
    await adjust(v, { delta: 100, reason: 'received' });
    const calls = [
      ...Array.from({ length: 10 }, () => adjust(v, { delta: -5, reason: 'damaged' })),
      ...Array.from({ length: 10 }, () => adjust(v, { delta: 3, reason: 'returned' })),
    ];
    const results = await Promise.all(calls);
    expect(results.every((r) => r.status === 201)).toBe(true);
    expect(must(await asA('GET', `/variants/${v}`), 200).body.available).toBe(100 - 50 + 30);
  });
});

describe('the service other modules call', () => {
  const service = () => env.app.get(InventoryService);
  const tenantDb = () => createTenantDb(env.app.get<pg.Pool>(PG_POOL));
  const orderId = () => crypto.randomUUID();

  it('two orders racing for the last unit: one succeeds, one gets INSUFFICIENT_STOCK, stock stays 0', async () => {
    const v = await newVariant();
    await adjust(v, { delta: 1, reason: 'received' });
    const place = (id: string) =>
      tenantDb().run({ tenantId: a.owner.businessId }, (tx) =>
        service().decrement(tx, a.owner.businessId, [{ variantId: v, quantity: 1 }], {
          type: 'order',
          id,
        }),
      );
    const ids = Array.from({ length: 6 }, orderId);
    const results = await Promise.allSettled(ids.map(place));
    expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
    const failed = results.filter((r) => r.status === 'rejected');
    expect(failed).toHaveLength(5);
    expect((failed[0] as PromiseRejectedResult).reason).toMatchObject({
      problem: { status: 409, code: 'INSUFFICIENT_STOCK' },
    });
    expect(must(await asA('GET', `/variants/${v}`), 200).body.available).toBe(0);
    const moves = await env.sql<{ reason: string; reference_type: string }>(
      'select reason, reference_type from app.inventory_movement where variant_id = $1 order by id',
      [v],
    );
    expect(moves.map((m) => m.reason)).toEqual(['received', 'order_placed']);
    expect(moves[1]!.reference_type).toBe('order');
  });

  it('a short line rolls the whole order back, and names every short line', async () => {
    const [x, y, z] = [await newVariant(), await newVariant(), await newVariant()];
    await adjust(x, { delta: 5, reason: 'received' });
    await adjust(y, { delta: 1, reason: 'received' });
    const id = orderId();
    const err = await rejection(
      tenantDb().run({ tenantId: a.owner.businessId }, (tx) =>
        service().decrement(
          tx,
          a.owner.businessId,
          [
            { variantId: x, quantity: 2 },
            { variantId: y, quantity: 2 },
            { variantId: z, quantity: 1 },
          ],
          { type: 'order', id },
        ),
      ),
    );
    expect(err.problem.errors.map((e) => e.path)).toEqual([
      'lines[1].quantity',
      'lines[2].quantity',
    ]);
    expect(must(await asA('GET', `/variants/${x}`), 200).body.available).toBe(5);
    expect(
      await env.sql('select 1 from app.inventory_movement where reference_id = $1', [id]),
    ).toEqual([]);
  });

  it('decrement and restock write matching history, and join the caller transaction', async () => {
    const v = await newVariant();
    await adjust(v, { delta: 10, reason: 'received' });
    const id = orderId();
    await tenantDb().run({ tenantId: a.owner.businessId }, async (tx) => {
      await service().decrement(
        tx,
        a.owner.businessId,
        [
          { variantId: v, quantity: 4 },
          { variantId: v, quantity: 1 },
        ],
        {
          type: 'order',
          id,
        },
      );
      expect([...(await service().available(tx, [v])).values()]).toEqual([5]);
    });
    expect(must(await asA('GET', `/variants/${v}`), 200).body.available).toBe(5);

    // A later failure in the caller's transaction undoes the restock too.
    await tenantDb()
      .run({ tenantId: a.owner.businessId }, async (tx) => {
        await service().restock(tx, a.owner.businessId, [{ variantId: v, quantity: 5 }], {
          type: 'order',
          id,
        });
        throw new Error('order update failed');
      })
      .catch(() => undefined);
    expect(must(await asA('GET', `/variants/${v}`), 200).body.available).toBe(5);

    await tenantDb().run({ tenantId: a.owner.businessId }, (tx) =>
      service().restock(tx, a.owner.businessId, [{ variantId: v, quantity: 5 }], {
        type: 'order',
        id,
      }),
    );
    const history = must(await asA('GET', `/variants/${v}/movements`), 200).body.data;
    expect(history.map((m: { reason: string; delta: number }) => [m.reason, m.delta])).toEqual([
      ['order_cancelled', 5],
      ['order_placed', -5],
      ['received', 10],
    ]);
    expect(history[0].reference).toEqual({ type: 'order', id });
    expect(history[0].actorUserId).toBeNull();
  });

  it('cannot decrement another store variant: it has no stock there', async () => {
    const mine = await newVariant(b);
    await api(env, b.owner, 'POST', `/inventory/variants/${mine}/adjustments`, {
      delta: 5,
      reason: 'received',
    });
    const err = await rejection(
      tenantDb().run({ tenantId: a.owner.businessId }, (tx) =>
        service().decrement(tx, a.owner.businessId, [{ variantId: mine, quantity: 1 }], {
          type: 'order',
          id: orderId(),
        }),
      ),
    );
    expect(err.problem.code).toBe('INSUFFICIENT_STOCK');
    const rows = await env.sql<{ available: number }>(
      'select available from app.inventory_level where variant_id = $1',
      [mine],
    );
    expect(rows[0]!.available).toBe(5);
  });
});

describe('SEC-AUTHZ and SEC-IDOR for inventory', () => {
  const role = (r: 'owner' | 'admin' | 'manager' | 'staff') => a[r];

  it('every role has inventory:adjust today, and every route is a 401 without a session', async () => {
    for (const r of ['owner', 'admin', 'manager', 'staff'] as const) {
      expect(ROLE_PERMISSIONS[r]).toContain('inventory:adjust');
    }
    const id = crypto.randomUUID();
    for (const [method, path] of [
      ['GET', '/inventory'],
      ['GET', `/inventory/variants/${id}`],
      ['POST', `/inventory/variants/${id}/adjustments`],
      ['GET', `/inventory/variants/${id}/movements`],
    ] as const) {
      const r = await env.call(method, `${ADMIN}${path}`, {
        body: method === 'POST' ? {} : undefined,
      });
      expect(r.status, `${method} ${path}`).toBe(401);
    }
  });

  it.each(['owner', 'admin', 'manager', 'staff'] as const)(
    '%s can read and adjust stock',
    async (r) => {
      const v = await newVariant();
      must(
        await api(env, role(r), 'POST', `/inventory/variants/${v}/adjustments`, {
          delta: 2,
          reason: 'received',
        }),
        201,
      );
      must(await api(env, role(r), 'GET', `/inventory/variants/${v}`), 200);
      must(await api(env, role(r), 'GET', '/inventory'), 200);
    },
  );

  it("another store's variant is a 404 on every route, and nothing changes there", async () => {
    const theirs = await newVariant(b);
    must(
      await api(env, b.owner, 'POST', `/inventory/variants/${theirs}/adjustments`, {
        delta: 3,
        reason: 'received',
      }),
      201,
    );
    expect((await asA('GET', `/variants/${theirs}`)).status).toBe(404);
    expect((await asA('GET', `/variants/${theirs}/movements`)).status).toBe(404);
    const w = await adjust(theirs, { delta: 100, reason: 'received' }, a.owner);
    expect(w.status).toBe(404);
    expect((await adjust(theirs, { quantity: 0, reason: 'recount' }, a.owner)).status).toBe(404);
    const mine = must(await asA('GET', ''), 200).body.data.map(
      (i: { variantId: string }) => i.variantId,
    );
    expect(mine).not.toContain(theirs);
    const theirView = must(await api(env, b.owner, 'GET', `/inventory/variants/${theirs}`), 200);
    expect(theirView.body.available).toBe(3);
    expect(
      await env.sql('select 1 from app.inventory_movement where variant_id = $1', [theirs]),
    ).toHaveLength(1);
  });

  it('the stock list of one store never contains another stores variants, even when searched', async () => {
    const p = must(
      await api(env, b.owner, 'POST', '/products', simpleProduct({ title: 'Zebra mug' })),
      201,
    ).body;
    const r = must(await asA('GET', '?q=Zebra'), 200);
    expect(r.body.data).toEqual([]);
    expect(
      must(await api(env, b.owner, 'GET', '/inventory?q=Zebra'), 200).body.data[0].productId,
    ).toBe(p.id);
  });

  it('a request cannot name a tenant: tenantId in the body or query is refused', async () => {
    const v = await newVariant();
    const r = await adjust(v, { delta: 1, reason: 'received', tenantId: b.owner.businessId });
    expect(r.status).toBe(422);
  });
});
