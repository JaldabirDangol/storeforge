/**
 * Loyalty points and referrals: off by default, earning after the return window, spending at
 * checkout, expiry, reversal on cancel and return, double spending, referral rewards and their
 * abuse checks, permissions, another store and account deletion.
 */
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { SHOPPER_SESSION_COOKIE } from '../../src/modules/customers/index.js';
import { AuthTestEnv, nextIp, type CallOptions } from '../support/auth.js';
import { api, createTeam, must, npr, simpleProduct, type Team } from '../support/catalog.js';

const env = new AuthTestEnv();
const PRICE = 125_000;
const DELIVERY = 100;
/** 1 point per 100.00 of goods: one product earns 12. */
const PROGRAM = {
  enabled: true,
  spendPerPoint: 10_000,
  pointValue: 100,
  minRedeemPoints: 1,
  maxRedeemPercent: 50,
  expiryDays: 365,
  referralsEnabled: true,
  referrerPoints: 200,
  friendPoints: 50,
  referralMinSubtotal: 100_000,
  referralLimit: 5,
};

interface Store {
  team: Team;
  host: string;
  rate: string;
  variant: string;
}
let A: Store;
let B: Store;

async function setUpStore(label: string): Promise<Store> {
  const host = `${label}.test.example`;
  const team = await createTeam(env, label);
  const owner = team.owner;
  await env.sql(
    `insert into app.tenant_domain (tenant_id, host, verified_at) values ($1, $2, now())`,
    [owner.businessId, host],
  );
  const rate = must(
    await api(env, owner, 'POST', '/shipping-zones', {
      name: 'All',
      regions: [],
      rates: [{ name: 'Standard', amount: npr(DELIVERY) }],
    }),
    201,
  ).body.rates[0].id as string;
  const p = must(await api(env, owner, 'POST', '/products', simpleProduct()), 201).body;
  must(await api(env, owner, 'POST', `/products/${p.id}/publish`), 200);
  const variant = p.variants[0].id as string;
  must(
    await api(env, owner, 'POST', `/inventory/variants/${variant}/adjustments`, {
      delta: 500,
      reason: 'received',
    }),
    201,
  );
  must(await api(env, owner, 'PUT', '/returns/policy', { enabled: true, windowDays: 7 }), 200);
  return { team, host, rate, variant };
}

beforeAll(async () => {
  await env.start('multi', []);
  A = await setUpStore('loyalty-a');
  B = await setUpStore('loyalty-b');
}, 240_000);

afterAll(async () => {
  await env.stop();
});

const store = (method: string, path: string, s: Store, o: CallOptions = {}) =>
  env.call(method, `/api/v1/store${path}`, {
    host: s.host,
    origin: `https://${s.host}`,
    ip: nextIp(),
    ...o,
  });

const program = (s: Store, over: Partial<typeof PROGRAM> = {}) =>
  api(env, s.team.owner, 'PUT', '/loyalty', { ...PROGRAM, ...over });

let serial = 0;
const nextPhone = () => String(9_840_000_000 + ++serial);

async function signIn(s: Store, email = `shopper${++serial}@example.test`) {
  must(await store('POST', '/auth/code', s, { body: { email } }), 202);
  const [row] = await env.sql<{ code: string }>(
    `select payload->>'code' as code from app.outbox
      where kind = 'shopper-code' and payload->>'to' = $1 order by id desc limit 1`,
    [email],
  );
  const r = must(await store('POST', '/auth/verify', s, { body: { email, code: row!.code } }), 200);
  const session = r.setCookies
    .find((c) => c.startsWith(`${SHOPPER_SESSION_COOKIE}=`))!
    .split(';')[0]!;
  return { email, session, phone: nextPhone(), street: `House ${serial}` };
}
type Shopper = Awaited<ReturnType<typeof signIn>>;

/** A cart for the shopper (or a guest), as its cookie header. */
async function fillCart(s: Store, who: Shopper | null, quantity = 1): Promise<string> {
  const added = must(
    await store('POST', '/cart/items', s, {
      body: { variantId: s.variant, quantity },
      ...(who ? { cookie: who.session } : {}),
    }),
    201,
  );
  const cart = added.setCookies.find((c) => c.startsWith('__Host-store_cart='))!.split(';')[0]!;
  return who ? `${cart}; ${who.session}` : cart;
}

const order = (
  s: Store,
  cookie: string,
  who: Shopper | null,
  extra: Record<string, unknown> = {},
) =>
  store('POST', '/checkout', s, {
    cookie,
    headers: { 'idempotency-key': randomUUID() },
    body: {
      email: who?.email ?? 'guest@example.test',
      name: 'Sita Sharma',
      phone: who?.phone ?? nextPhone(),
      province: 'Bagmati',
      district: 'Kathmandu',
      municipality: 'Kathmandu',
      street: who?.street ?? 'Somewhere',
      rateId: s.rate,
      paymentMethod: 'cod',
      ...extra,
    },
  });

async function buy(
  s: Store,
  who: Shopper,
  extra: Record<string, unknown> = {},
  quantity = 1,
): Promise<string> {
  const cookie = await fillCart(s, who, quantity);
  return must(await order(s, cookie, who, extra), 201).body.orderId as string;
}

async function deliver(s: Store, id: string, { age = 8, pay = true } = {}): Promise<void> {
  const act = async (step: string) =>
    must(await api(env, s.team.owner, 'POST', `/orders/${id}/${step}`, {}), 200);
  await act('confirm');
  await act('ship');
  await act('deliver');
  if (pay) await act('payment/confirm');
  await env.sql(
    `update app.fulfillment set delivered_at = now() - make_interval(days => $2)
      where order_id = $1`,
    [id, age],
  );
}

const mine = async (s: Store, who: Shopper) =>
  must(await store('GET', '/me/loyalty', s, { cookie: who.session }), 200).body;

/** A shopper with `12 * quantity` spendable points. */
async function withPoints(s: Store, quantity = 1): Promise<Shopper> {
  const who = await signIn(s);
  await deliver(s, await buy(s, who, {}, quantity));
  expect((await mine(s, who)).balance).toBe(Math.floor((PRICE * quantity) / 10_000));
  return who;
}

const orderRow = async (id: string) =>
  (
    await env.sql<{ total: string; discount_amount: string }>(
      'select total, discount_amount from app."order" where id = $1',
      [id],
    )
  )[0]!;

/** Returns `quantity` units of the order and refunds what they were paid. */
async function returnUnits(s: Store, who: Shopper, orderId: string, quantity: number, line = 0) {
  const view = must(
    await store('GET', `/me/orders/${orderId}/returns`, s, { cookie: who.session }),
    200,
  ).body;
  must(
    await store('POST', `/me/orders/${orderId}/returns`, s, {
      cookie: who.session,
      body: { reason: 'damaged', items: [{ orderLineId: view.items[line].orderLineId, quantity }] },
    }),
    201,
  );
  const admin = (method: string, path: string, body?: unknown) =>
    api(env, s.team.owner, method, `/returns${path}`, body);
  const list = must(await admin('GET', '?status=requested'), 200).body.data as {
    id: string;
    orderId: string;
  }[];
  const id = list.find((r) => r.orderId === orderId)!.id;
  must(await admin('POST', `/${id}/approve`, {}), 200);
  return async () => {
    const detail = must(await admin('GET', `/${id}`), 200).body;
    must(
      await admin('POST', `/${id}/receive`, {
        items: detail.items.map((i: { id: string }) => ({ itemId: i.id, disposition: 'restock' })),
      }),
      200,
    );
    must(await admin('POST', `/${id}/refund`, { amount: detail.value }), 200);
  };
}

describe('before a store turns it on', () => {
  it('gives no points and takes none', async () => {
    const settings = must(await api(env, A.team.owner, 'GET', '/loyalty'), 200).body;
    expect(settings).toMatchObject({ enabled: false, referralsEnabled: false });
    const who = await signIn(A);
    const cookie = await fillCart(A, who);
    const quote = must(await store('POST', '/checkout/quote', A, { cookie, body: {} }), 200).body;
    expect(quote.loyalty).toBeNull();
    must(await order(A, cookie, who, { redeemPoints: 1 }), 422);
    must(await order(A, cookie, who), 201);
    expect(await mine(A, who)).toMatchObject({ enabled: false, balance: 0, referral: null });
    const [made] = await env.sql<{ n: number }>(
      'select count(*)::int as n from app.loyalty_order where tenant_id = $1',
      [A.team.owner.businessId],
    );
    expect(made!.n).toBe(0);
  });

  it('keeps the settings to staff who manage the store', async () => {
    for (const actor of [A.team.manager, A.team.staff]) {
      must(await api(env, actor, 'GET', '/loyalty'), 403);
      must(await api(env, actor, 'PUT', '/loyalty', PROGRAM), 403);
    }
    must(await program(A, { maxRedeemPercent: 101 }), 422);
    must(await program(A), 200);
    must(await program(B), 200);
  });
});

describe('earning', () => {
  it('gives points once delivered, paid and past the return window', async () => {
    const who = await signIn(A);
    const id = await buy(A, who);
    expect(await mine(A, who)).toMatchObject({ balance: 0, pendingPoints: 12 });
    await deliver(A, id, { age: 6, pay: false });
    expect((await mine(A, who)).balance).toBe(0);
    await env.sql(
      `update app.fulfillment set delivered_at = now() - interval '8 days' where order_id = $1`,
      [id],
    );
    // Cash not yet recorded.
    expect((await mine(A, who)).balance).toBe(0);
    must(await api(env, A.team.owner, 'POST', `/orders/${id}/payment/confirm`, {}), 200);
    const after = await mine(A, who);
    expect(after).toMatchObject({ balance: 12, pendingPoints: 0, value: npr(1200) });
    expect(after.entries).toMatchObject([{ type: 'earn', points: 12 }]);
    expect((await mine(A, who)).balance).toBe(12);
    // Another store knows nothing of them.
    expect((await store('GET', '/me/loyalty', B, { cookie: who.session })).status).toBe(401);
  });

  it('waits for an open return and takes off what was returned', async () => {
    const who = await signIn(A);
    const id = await buy(A, who, {}, 2);
    await deliver(A, id, { age: 1 });
    const finish = await returnUnits(A, who, id, 1);
    await env.sql(
      `update app.fulfillment set delivered_at = now() - interval '8 days' where order_id = $1`,
      [id],
    );
    expect((await mine(A, who)).balance).toBe(0);
    await finish();
    expect((await mine(A, who)).balance).toBe(12);
  });

  it('keeps the points when staff refund no more than the delivery fee', async () => {
    const who = await signIn(A);
    const id = await buy(A, who);
    await deliver(A, id);
    expect((await mine(A, who)).balance).toBe(12);
    const refund = async (amount: number) =>
      must(
        await api(
          env,
          A.team.owner,
          'POST',
          `/orders/${id}/refunds`,
          { amount },
          { 'idempotency-key': randomUUID() },
        ),
        201,
      );
    await refund(DELIVERY);
    expect((await mine(A, who)).balance).toBe(12);
    // Beyond the fee it is money for the goods.
    await refund(PRICE / 2);
    expect((await mine(A, who)).balance).toBe(6);
  });

  it('expires points after the store’s time', async () => {
    const who = await withPoints(A);
    await env.sql(
      `update app.loyalty_entry set expires_at = now() - interval '1 minute'
        where customer_id = (select id from app.customer where email = $1)`,
      [who.email],
    );
    const after = await mine(A, who);
    expect(after.balance).toBe(0);
    expect(after.entries.map((e: { type: string }) => e.type)).toEqual(['expire', 'earn']);
  });
});

describe('spending', () => {
  it('takes points off the goods, never delivery, and only for the signed in', async () => {
    const who = await withPoints(A, 4);
    const cookie = await fillCart(A, who);
    const quote = must(
      await store('POST', '/checkout/quote', A, {
        cookie,
        body: { redeemPoints: 40, province: 'Bagmati', district: 'Kathmandu', rateId: A.rate },
      }),
      200,
    ).body;
    expect(quote.loyalty).toMatchObject({ balance: 50, maxPoints: 50, points: 40 });
    expect(quote.total).toEqual(npr(PRICE - 4000 + DELIVERY));
    must(await order(A, cookie, who, { redeemPoints: 51 }), 422);
    must(await order(A, await fillCart(A, null), null, { redeemPoints: 1 }), 422);
    const placed = must(
      await order(A, cookie, who, { redeemPoints: 40, expectedTotal: quote.total.amount }),
      201,
    ).body;
    expect(await orderRow(placed.orderId)).toEqual({
      total: String(PRICE - 4000 + DELIVERY),
      discount_amount: '4000',
    });
    const after = await mine(A, who);
    // 1210.00 of goods paid in money earns 12 on delivery.
    expect(after).toMatchObject({ balance: 10, pendingPoints: 12 });
    const seen = must(
      await store('GET', `/me/orders/${placed.orderId}`, A, { cookie: who.session }),
      200,
    ).body;
    expect(seen.discounts).toEqual([{ kind: 'loyalty', name: '40 points', amount: npr(4000) }]);
  });

  it('cannot spend the same points twice at once', async () => {
    const who = await withPoints(A, 4);
    const second = { ...who, session: (await signIn(A, who.email)).session };
    const carts = [await fillCart(A, who), await fillCart(A, second)];
    const results = await Promise.all(
      carts.map((cookie) => order(A, cookie, who, { redeemPoints: 40 })),
    );
    expect(results.map((r) => r.status).sort()).toEqual([201, 422]);
    expect((await mine(A, who)).balance).toBe(10);
  });

  it('gives points back when the order is cancelled, and earns nothing from it', async () => {
    const who = await withPoints(A, 2);
    const id = await buy(A, who, { redeemPoints: 20 });
    expect((await mine(A, who)).balance).toBe(5);
    must(await api(env, A.team.owner, 'POST', `/orders/${id}/cancel`, {}), 200);
    expect(await mine(A, who)).toMatchObject({ balance: 25, pendingPoints: 0 });
  });

  it('gives spent points back and takes earned ones back as goods are returned', async () => {
    const who = await withPoints(A, 4);
    const id = await buy(A, who, { redeemPoints: 40 }, 2);
    await deliver(A, id, { age: 1 });
    await env.sql('update app.loyalty_order set hold_days = 0 where order_id = $1', [id]);
    // (250000 - 4000) / 10000 = 24 earned, on top of the 10 left.
    expect((await mine(A, who)).balance).toBe(34);
    await (
      await returnUnits(A, who, id, 1)
    )();
    // Half the goods back: 20 spent points restored, 12 earned ones reversed.
    expect((await mine(A, who)).balance).toBe(42);
  });

  it('lets a balance go below zero when spent points are taken back', async () => {
    const who = await signIn(A);
    const first = await buy(A, who, {}, 2);
    await deliver(A, first, { age: 1 });
    await env.sql('update app.loyalty_order set hold_days = 0 where order_id = $1', [first]);
    expect((await mine(A, who)).balance).toBe(25);
    await buy(A, who, { redeemPoints: 25 });
    await (
      await returnUnits(A, who, first, 2)
    )();
    expect((await mine(A, who)).balance).toBe(-25);
    const cookie = await fillCart(A, who);
    must(await order(A, cookie, who, { redeemPoints: 1 }), 422);
  });
});

describe('with an offer and a discount code', () => {
  it('takes points after both, and a partial return gives back that line’s share', async () => {
    const owner = A.team.owner;
    const p = must(await api(env, owner, 'POST', '/products', simpleProduct()), 201).body;
    must(await api(env, owner, 'POST', `/products/${p.id}/publish`), 200);
    const variant = p.variants[0].id as string;
    must(
      await api(env, owner, 'POST', `/inventory/variants/${variant}/adjustments`, {
        delta: 5,
        reason: 'received',
      }),
      201,
    );
    const offer = {
      name: 'Fifth off',
      kind: 'product_discount',
      active: true,
      startsAt: null,
      endsAt: null,
      perCustomerLimit: null,
      target: { type: 'products', productIds: [p.id] },
      value: { type: 'percent', percentOff: 20 },
    };
    const made = must(await api(env, owner, 'POST', '/promotions', offer), 201).body;
    must(
      await api(env, owner, 'POST', '/discounts', { code: 'TEN', type: 'percent', percentOff: 10 }),
      201,
    );

    const who = await withPoints(A, 4);
    const cookie = await fillCart(A, who);
    must(
      await store('POST', '/cart/items', A, { cookie, body: { variantId: variant, quantity: 1 } }),
      201,
    );
    const request = { discountCode: 'TEN', redeemPoints: 40 };
    const quote = must(
      await store('POST', '/checkout/quote', A, { cookie, body: request }),
      200,
    ).body;
    // 250000, less 25000 off the second item, less 10% of the rest, less 40 points.
    const goods = 250_000 - 25_000 - 22_500 - 4000;
    expect(quote.discounts.map((d: { kind: string }) => d.kind)).toEqual([
      'product_discount',
      'code',
      'loyalty',
    ]);
    expect(quote.loyalty).toMatchObject({ points: 40, earnPoints: 19 });
    const id = must(await order(A, cookie, who, { ...request, rateId: A.rate }), 201).body
      .orderId as string;
    expect(await orderRow(id)).toEqual({
      total: String(goods + DELIVERY),
      discount_amount: String(250_000 - goods),
    });
    const lines = await env.sql<{ paid: number }>(
      `select (line_total - discount_amount)::int as paid from app.order_line
        where order_id = $1 order by position`,
      [id],
    );
    expect(lines[0]!.paid + lines[1]!.paid).toBe(goods);

    await deliver(A, id, { age: 1 });
    await env.sql('update app.loyalty_order set hold_days = 0 where order_id = $1', [id]);
    expect((await mine(A, who)).balance).toBe(10 + 19);
    await (
      await returnUnits(A, who, id, 1, 1)
    )();
    // The offer's line was paid less than half, and only its share moves.
    const back = lines[1]!.paid;
    const [refunded] = await env.sql<{ amount: number }>(
      'select amount::int as amount from app.refund where order_id = $1',
      [id],
    );
    expect(refunded!.amount).toBe(back);
    const restored = Math.floor((40 * back) / goods);
    const kept = Math.floor((19 * (goods - back)) / goods);
    expect((await mine(A, who)).balance).toBe(10 + kept + restored);

    must(await api(env, owner, 'PUT', `/promotions/${made.id}`, { ...offer, active: false }), 200);
  });
});

describe('referrals', () => {
  const codeOf = async (s: Store, who: Shopper) => (await mine(s, who)).referral.code as string;
  const quoteCode = async (s: Store, who: Shopper | null, referralCode: string) =>
    must(
      await store('POST', '/checkout/quote', s, {
        cookie: await fillCart(s, who),
        body: { referralCode },
      }),
      200,
    ).body.referral.refused as string | null;
  const referrals = async (orderId: string) =>
    env.sql<{ voided: boolean }>(
      'select voided_at is not null as voided from app.referral where order_id = $1',
      [orderId],
    );

  it('shows a code after the first delivered order, and refuses the wrong uses', async () => {
    const fresh = await signIn(A);
    expect((await mine(A, fresh)).referral.code).toBeNull();
    const referrer = await withPoints(A);
    const code = await codeOf(A, referrer);
    expect(code).toMatch(/^[A-Z2-9]{8}$/);
    expect(await quoteCode(A, fresh, code.toLowerCase())).toBeNull();
    expect(await quoteCode(A, referrer, code)).toBe('own_code');
    expect(await quoteCode(A, null, code)).toBe('sign_in');
    expect(await quoteCode(A, fresh, 'ZZZZZZZZ')).toBe('unknown_code');
    // A code is a store's own.
    expect(await quoteCode(B, await signIn(B), code)).toBe('unknown_code');
    expect(await quoteCode(A, await withPoints(A), code)).toBe('not_first_order');
  });

  it('rewards both once the friend’s first order is delivered and past the window', async () => {
    const referrer = await withPoints(A);
    const friend = await signIn(A);
    const id = await buy(A, friend, { referralCode: await codeOf(A, referrer) });
    expect((await mine(A, referrer)).referral).toMatchObject({ pending: 1, rewarded: 0 });
    await deliver(A, id, { age: 6 });
    expect((await mine(A, referrer)).balance).toBe(12);
    await env.sql(
      `update app.fulfillment set delivered_at = now() - interval '8 days' where order_id = $1`,
      [id],
    );
    const theirs = await mine(A, referrer);
    expect(theirs.balance).toBe(212);
    expect(theirs.referral).toMatchObject({ pending: 0, rewarded: 1 });
    expect(theirs.entries[0]).toMatchObject({ type: 'referral', orderNumber: null });
    expect((await mine(A, friend)).balance).toBe(62);
  });

  it('ignores, without refusing the order, a friend who shares phone or address', async () => {
    const referrer = await withPoints(A);
    const code = await codeOf(A, referrer);
    const other = await withPoints(A);
    for (const over of [
      { phone: referrer.phone },
      { street: ` ${referrer.street.toUpperCase()}. ` },
      // A number that has ordered before, on another account.
      { phone: `+977 ${other.phone}` },
    ]) {
      const friend = { ...(await signIn(A)), ...over };
      expect(await referrals(await buy(A, friend, { referralCode: code }))).toEqual([]);
    }
  });

  it('rewards one friend per phone, and frees the reward when the order is cancelled', async () => {
    const referrer = await withPoints(A);
    const code = await codeOf(A, referrer);
    const friend = await signIn(A);
    const first = await buy(A, friend, { referralCode: code });
    expect(await referrals(first)).toEqual([{ voided: false }]);
    must(await api(env, A.team.owner, 'POST', `/orders/${first}/cancel`, {}), 200);
    expect(await referrals(first)).toEqual([{ voided: true }]);
    const second = await buy(A, friend, { referralCode: code });
    expect(await referrals(second)).toEqual([{ voided: false }]);
  });

  it('keeps to the store’s limit and minimum', async () => {
    must(await program(A, { referralLimit: 1 }), 200);
    const referrer = await withPoints(A);
    const code = await codeOf(A, referrer);
    await buy(A, await signIn(A), { referralCode: code });
    const over = await buy(A, await signIn(A), { referralCode: code });
    expect(await referrals(over)).toEqual([]);
    must(await program(A, { referralMinSubtotal: PRICE + 1 }), 200);
    expect(await quoteCode(A, await signIn(A), code)).toBe('below_minimum');
    must(await program(A), 200);
  });
});

describe('account deletion', () => {
  it('removes the shopper’s points, code and history', async () => {
    const referrer = await withPoints(A);
    const code = (await mine(A, referrer)).referral.code as string;
    const friend = await signIn(A);
    const id = await buy(A, friend, { referralCode: code });
    await deliver(A, id);
    expect((await mine(A, friend)).balance).toBe(62);
    const [{ customer_id: friendId }] = (await env.sql<{ customer_id: string }>(
      'select customer_id from app."order" where id = $1',
      [id],
    )) as [{ customer_id: string }];
    must(await store('POST', '/me/deletion/code', A, { cookie: friend.session }), 202);
    const [row] = await env.sql<{ code: string }>(
      `select payload->>'code' as code from app.outbox
        where kind = 'shopper-delete-code' and payload->>'to' = $1 order by id desc limit 1`,
      [friend.email],
    );
    must(
      await store('POST', '/me/deletion', A, {
        cookie: friend.session,
        body: { code: row!.code },
      }),
      204,
    );
    for (const table of ['loyalty_account', 'loyalty_entry', 'loyalty_order']) {
      const rows = await env.sql(`select 1 from app.${table} where customer_id = $1`, [friendId]);
      expect(rows, table).toEqual([]);
    }
    const [ref] = await env.sql(
      'select friend_id, phone_key, address_key from app.referral where order_id = $1',
      [id],
    );
    expect(ref).toEqual({ friend_id: null, phone_key: null, address_key: null });
    // The referrer is still rewarded for the order that was delivered.
    expect((await mine(A, referrer)).balance).toBe(212);
  });
});
