/**
 * Online payments: the providers are faked at `fetch`, so what is sent to them and every answer
 * they can give are checked without their sandboxes. Verification, repeated callbacks, expiry
 * with stock released, late payments, refunds, permissions and two stores apart.
 */
import { ORDER_TOKEN_HEADER } from '@storeforge/contracts';
import pg from 'pg';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { PaymentsReconciler } from '../../src/modules/payments/index.js';
import { LATE_PAYMENT_WINDOW_DAYS } from '../../src/modules/payments/payments.service.js';
import { SHOPPER_SESSION_COOKIE } from '../../src/modules/customers/index.js';
import { esewaSignature, rupees } from '../../src/modules/payments/providers.js';
import { loadConfig } from '../../src/platform/config/index.js';
import { AuthTestEnv, nextIp, type Actor } from '../support/auth.js';
import {
  api,
  createTeam,
  must,
  npr,
  simpleProduct,
  type Owner,
  type Team,
} from '../support/catalog.js';

/** eSewa's published test values (developer.esewa.com.np, Test-credentials). */
const ESEWA = { productCode: 'EPAYTEST', secretKey: '8gBm/:&EnhH.1/q', mode: 'test' as const };
const KHALTI = { secretKey: 'not-a-real-khalti-key', mode: 'test' as const };

interface Sent {
  url: string;
  method: string;
  headers: Record<string, string>;
  body: Record<string, unknown> | null;
}
const sent: Sent[] = [];
/** What the fake providers answer; each test sets these. */
let lookup: { status: string; amount?: number; http?: number };
let esewaStatus: { status: string; amount?: number };
let refundReply: { http: number; body: unknown } | 'timeout';
let initiateFails = false;
let pidx = 0;
const amounts = new Map<string, number>();

const realFetch = globalThis.fetch;
const json = (body: unknown, status = 200) => Promise.resolve(Response.json(body, { status }));

function fakeFetch(input: string | URL | Request, init?: RequestInit): Promise<Response> {
  const url = String(input instanceof Request ? input.url : input);
  if (!/khalti\.com|esewa\.com/.test(url)) return realFetch(input, init);
  const body = init?.body ? (JSON.parse(init.body as string) as Record<string, unknown>) : null;
  sent.push({
    url,
    method: init?.method ?? 'GET',
    headers: (init?.headers ?? {}) as Record<string, string>,
    body,
  });
  if (url.endsWith('/epayment/initiate/')) {
    if (initiateFails) return json({ detail: 'Invalid token.' }, 401);
    pidx += 1;
    amounts.set(`pidx-${pidx}`, body!.amount as number);
    return json({
      pidx: `pidx-${pidx}`,
      payment_url: `https://test-pay.khalti.com/?pidx=pidx-${pidx}`,
      expires_at: new Date(Date.now() + 30 * 60_000).toISOString(),
      expires_in: 1800,
    });
  }
  if (url.endsWith('/epayment/lookup/')) {
    const id = body!.pidx as string;
    return json(
      {
        pidx: id,
        total_amount: lookup.amount ?? amounts.get(id),
        status: lookup.status,
        transaction_id: lookup.status === 'Completed' ? `txn-${id}` : null,
        fee: 0,
        refunded: false,
      },
      lookup.http ?? 200,
    );
  }
  if (url.includes('/refund/')) {
    if (refundReply === 'timeout') return Promise.reject(new Error('timeout'));
    return json(refundReply.body, refundReply.http);
  }
  const query = new URL(url).searchParams;
  return json({
    product_code: query.get('product_code'),
    transaction_uuid: query.get('transaction_uuid'),
    total_amount: esewaStatus.amount ?? Number(query.get('total_amount')),
    status: esewaStatus.status,
    ref_id: esewaStatus.status === 'COMPLETE' ? '0007G36' : null,
  });
}

const env = new AuthTestEnv();
let a: Team;
let b: Owner;
const host = 'a-pay.test.example';
const hostB = 'b-pay.test.example';
let rate: string;

beforeAll(async () => {
  vi.stubGlobal('fetch', fakeFetch);
  await env.start('multi', [], {
    config: {
      payments: { holdMinutes: 60, khalti: KHALTI, esewa: ESEWA },
      sms: { driver: 'log', hourlyLimit: 1000, dailyLimit: 1000 },
    },
  });
  a = await createTeam(env, 'pay-a');
  b = await env.createOwner('owner-b@pay.test', 'Pay Shop B');
  for (const [h, owner] of [
    [host, a.owner],
    [hostB, b],
  ] as const) {
    await env.sql(
      `insert into app.tenant_domain (tenant_id, host, verified_at) values ($1, $2, now())`,
      [owner.businessId, h],
    );
  }
  rate = must(
    await api(env, a.owner, 'POST', '/shipping-zones', {
      name: 'All',
      regions: [],
      rates: [{ name: 'Standard', amount: npr(10000) }],
    }),
    201,
  ).body.rates[0].id as string;
  must(await api(env, a.owner, 'PATCH', '/settings', { contactEmail: 'shop@pay.test' }), 200);
  must(await api(env, a.owner, 'PUT', '/settings/payments', { enabled: ['khalti', 'esewa'] }), 200);
}, 180_000);

afterAll(async () => {
  await env.stop();
  vi.unstubAllGlobals();
});

beforeEach(() => {
  sent.length = 0;
  initiateFails = false;
  lookup = { status: 'Initiated' };
  esewaStatus = { status: 'NOT_FOUND' };
  refundReply = { http: 200, body: { detail: 'Transaction refund successful.' } };
});

async function product(stock: number): Promise<string> {
  const p = must(await api(env, a.owner, 'POST', '/products', simpleProduct()), 201).body;
  must(await api(env, a.owner, 'POST', `/products/${p.id}/publish`), 200);
  const id = p.variants[0].id as string;
  must(
    await api(env, a.owner, 'POST', `/inventory/variants/${id}/adjustments`, {
      delta: stock,
      reason: 'received',
    }),
    201,
  );
  return id;
}

let phone = 9_800_000_000;
const TOTAL = 125000 * 2 + 10000;

/** A guest places one online order on store A. */
async function place(method: 'khalti' | 'esewa', stock = 5, session?: string) {
  const variantId = await product(stock);
  const ip = nextIp();
  const call = (verb: string, path: string, o: Record<string, unknown> = {}) =>
    env.call(verb, `/api/v1/store${path}`, { host, origin: `https://${host}`, ip, ...o });
  const added = must(
    await call('POST', '/cart/items', {
      body: { variantId, quantity: 2 },
      ...(session ? { cookie: session } : {}),
    }),
    201,
  );
  const cart = added.setCookies.find((c) => c.startsWith('__Host-store_cart='))!.split(';')[0]!;
  const cookie = session ? `${cart}; ${session}` : cart;
  const placed = must(
    await call('POST', '/checkout', {
      cookie,
      headers: { 'idempotency-key': crypto.randomUUID() },
      body: {
        email: 'buyer@shop.test',
        name: 'Sita Sharma',
        phone: String(++phone),
        province: 'Bagmati',
        district: 'Kathmandu',
        municipality: 'Kathmandu',
        street: 'Ward 4',
        rateId: rate,
        paymentMethod: method,
      },
    }),
    201,
  ).body;
  const id = placed.orderId as string;
  const token = { [ORDER_TOKEN_HEADER]: placed.accessToken as string };
  return {
    id,
    token,
    variantId,
    pay: (key: string = crypto.randomUUID()) =>
      call('POST', `/orders/${id}/pay`, { headers: { ...token, 'idempotency-key': key } }),
    seen: async () => must(await call('GET', `/orders/${id}`, { headers: token }), 200).body,
    attempts: () =>
      env.sql<{ id: string; status: string; provider_ref: string; note: string | null }>(
        'select id, status, provider_ref, note from app.payment_attempt where order_id = $1 order by id',
        [id],
      ),
  };
}

const back = (attemptId: string, on = host) =>
  env.call('GET', `/api/v1/store/payments/${attemptId}/return?pidx=forged&status=Completed`, {
    host: on,
    origin: null,
  });

/** The worker's call: straight to the api, no proxy headers. */
const reconcile = (tenantId = a.owner.businessId) =>
  request(env.app.getHttpServer()).post('/internal/payments/reconcile').send({ tenantId });

const stockOf = async (variantId: string) =>
  (
    await env.sql<{ available: number }>(
      'select available from app.inventory_level where variant_id = $1',
      [variantId],
    )
  )[0]!.available;
const count = async (text: string, id: string) =>
  (await env.sql<{ n: number }>(`select count(*)::int as n from ${text}`, [id]))[0]!.n;
const mailsFor = (id: string) =>
  env
    .sql<{ kind: string }>(
      `select o.kind from app.outbox o join app."order" r on r.tenant_id = o.tenant_id
        where r.id = $1 and (o.payload->'order'->>'number')::int = r.number order by o.kind`,
      [id],
    )
    .then((rows) => rows.map((r) => r.kind));
/** Moves an order and its attempts into the past, beyond the time to pay. */
async function age(orderId: string) {
  await env.sql(`update app."order" set created_at = now() - interval '2 hours' where id = $1`, [
    orderId,
  ]);
  await env.sql(
    `update app.payment_attempt set expires_at = now() - interval '1 minute', checked_at = null
      where order_id = $1`,
    [orderId],
  );
}
const orderPayments = async (actor: Actor, id: string) =>
  must(await api(env, actor, 'GET', `/orders/${id}/payments`), 200).body;

describe('configuration', () => {
  const base = {
    DATABASE_URL: 'postgres://app_user@db/x',
    ADMIN_HOST: 'admin.example.com',
    STORE_HOST: 'shop.example.com',
    BETTER_AUTH_SECRET: 'x'.repeat(32),
  };

  it('leaves a provider off until all of its settings are given', () => {
    expect(loadConfig({ ...base, KHALTI_SECRET_KEY: '', ESEWA_MODE: '' }).payments).toEqual({
      holdMinutes: 60,
    });
    expect(() => loadConfig({ ...base, KHALTI_SECRET_KEY: 'k'.repeat(20) })).toThrow(/KHALTI_MODE/);
    expect(() => loadConfig({ ...base, ESEWA_SECRET_KEY: 's'.repeat(20) })).toThrow(
      /ESEWA_PRODUCT_CODE/,
    );
  });

  it('signs eSewa requests as its documentation describes', () => {
    // HMAC-SHA256, base64, of the documented message with the public test key (openssl).
    expect(
      esewaSignature(ESEWA.secretKey, [
        ['total_amount', '100'],
        ['transaction_uuid', '11-201-13'],
        ['product_code', 'EPAYTEST'],
      ]),
    ).toBe('5DZywcrTKD0gia/rsSMcrRHmJl+4Tbol6S+lWgdJ94E=');
    expect([rupees(100000), rupees(100050), rupees(5)]).toEqual(['1000', '1000.50', '0.05']);
  });

  it('is changed only with settings:manage, per store, and Fonepay stays unavailable', async () => {
    must(await api(env, a.manager, 'GET', '/settings/payments'), 403);
    must(await api(env, a.staff, 'PUT', '/settings/payments', { enabled: [] }), 403);
    must(await api(env, a.owner, 'PUT', '/settings/payments', { enabled: ['fonepay'] }), 422);
    const mine = must(await api(env, a.admin, 'GET', '/settings/payments'), 200).body.providers;
    expect(mine).toMatchObject([
      { provider: 'khalti', available: true, mode: 'test', enabled: true },
      { provider: 'esewa', available: true, mode: 'test', enabled: true },
      { provider: 'fonepay', available: false, enabled: false },
    ]);
    expect(JSON.stringify(mine)).not.toContain(KHALTI.secretKey);
    const theirs = must(await api(env, b, 'GET', '/settings/payments'), 200).body.providers;
    expect(theirs.map((p: { enabled: boolean }) => p.enabled)).toEqual([false, false, false]);
  });

  it('lets online payment be the only way to pay, but never leaves none', async () => {
    must(await api(env, a.owner, 'PATCH', '/settings', { codEnabled: false }), 200);
    expect(
      must(await api(env, a.owner, 'PUT', '/settings/payments', { enabled: [] }), 422).body.code,
    ).toBe('NO_PAYMENT_METHOD');
    must(await api(env, a.owner, 'PATCH', '/settings', { codEnabled: true }), 200);
  });
});

describe('Khalti', () => {
  it('SEC-WH-04 SEC-WH-05 verifies with the provider and pays once, however often it comes back', async () => {
    const o = await place('khalti');
    expect(await mailsFor(o.id)).toEqual(['order-placed']);
    expect((await o.seen()).payment).toMatchObject({ status: 'pending', canPayOnline: true });
    // Unpaid goods cannot be confirmed or marked paid by hand.
    must(await api(env, a.owner, 'POST', `/orders/${o.id}/confirm`), 409);
    must(await api(env, a.owner, 'POST', `/orders/${o.id}/payment/confirm`, {}), 409);

    const key = crypto.randomUUID();
    const started = must(await o.pay(key), 200).body;
    expect(started).toEqual({
      type: 'redirect',
      url: 'https://test-pay.khalti.com/?pidx=pidx-' + pidx,
    });
    expect(must(await o.pay(key), 200).body).toEqual(started);
    const [attempt] = await o.attempts();
    expect(sent[0]).toMatchObject({
      url: 'https://dev.khalti.com/api/v2/epayment/initiate/',
      headers: { authorization: `Key ${KHALTI.secretKey}` },
      body: {
        amount: TOTAL,
        purchase_order_id: attempt!.id,
        return_url: `https://${host}/api/v1/store/payments/${attempt!.id}/return`,
      },
    });
    // Another try while the link is good goes to the same one.
    expect(must(await o.pay(), 200).body).toEqual(started);
    expect(await o.attempts()).toHaveLength(1);

    // The address claims success; the provider does not.
    const pending = must(await back(attempt!.id), 303);
    expect(pending.headers.location).toBe(`https://${host}/orders/${o.id}?payment=pending`);
    expect((await o.seen()).payment.status).toBe('pending');

    lookup = { status: 'Completed', amount: TOTAL - 1 };
    must(await back(attempt!.id), 303);
    expect((await o.seen()).payment.status).toBe('pending');
    expect((await o.attempts())[0]).toMatchObject({ status: 'review' });

    lookup = { status: 'Completed' };
    const returns = await Promise.all(Array.from({ length: 5 }, () => back(attempt!.id)));
    for (const r of returns) expect(r.headers.location).toContain('payment=paid');
    expect((await o.seen()).payment).toMatchObject({ status: 'paid', canPayOnline: false });
    expect(
      await count(`app.order_event where order_id = $1 and type = 'payment_confirmed'`, o.id),
    ).toBe(1);
    expect(
      await count(`app.audit_log where entity_id = $1 and action = 'payment.verified'`, o.id),
    ).toBe(1);
    expect(await mailsFor(o.id)).toEqual(['order-new', 'order-payment-confirmed', 'order-placed']);
    expect(must(await o.pay(), 200).body).toEqual({ type: 'paid' });
    must(await api(env, a.staff, 'POST', `/orders/${o.id}/confirm`), 200);
  });

  it('SEC-WH-06 keeps another store and other roles out', async () => {
    const o = await place('khalti');
    must(await o.pay(), 200);
    const [attempt] = await o.attempts();
    must(await back(attempt!.id, hostB), 404);
    must(await api(env, b, 'GET', `/orders/${o.id}/payments`), 404);
    must(await api(env, b, 'POST', `/payments/${attempt!.id}/check`), 404);
    must(await api(env, a.staff, 'POST', `/payments/${attempt!.id}/check`), 403);
    must(await api(env, a.manager, 'POST', `/payments/${attempt!.id}/check`), 200);
    expect(must(await api(env, b, 'GET', '/payments'), 200).body.data).toEqual([]);
    expect(
      must(await api(env, a.staff, 'GET', '/payments?status=open'), 200).body.data,
    ).not.toEqual([]);
    // The order's token is what opens the payment.
    must(
      await env.call('POST', `/api/v1/store/orders/${o.id}/pay`, {
        host,
        origin: `https://${host}`,
        headers: { [ORDER_TOKEN_HEADER]: 'wrong', 'idempotency-key': crypto.randomUUID() },
      }),
      404,
    );
  });

  it('reports a provider that does not answer, and lets the shopper try again', async () => {
    const o = await place('khalti');
    initiateFails = true;
    expect(must(await o.pay(), 502).body.code).toBe('PAYMENT_PROVIDER_UNAVAILABLE');
    initiateFails = false;
    expect(must(await o.pay(), 200).body.type).toBe('redirect');
    expect((await o.attempts()).map((x) => x.status)).toEqual(['closed', 'open']);
  });
});

describe('eSewa', () => {
  it('posts a signed form and believes only the status check', async () => {
    const o = await place('esewa');
    const started = must(await o.pay(), 200).body;
    const [attempt] = await o.attempts();
    expect(started).toMatchObject({
      type: 'form',
      url: 'https://rc-epay.esewa.com.np/api/epay/main/v2/form',
      fields: {
        total_amount: '2600',
        amount: '2600',
        transaction_uuid: attempt!.id,
        product_code: 'EPAYTEST',
        success_url: `https://${host}/api/v1/store/payments/${attempt!.id}/return`,
        signed_field_names: 'total_amount,transaction_uuid,product_code',
        signature: esewaSignature(ESEWA.secretKey, [
          ['total_amount', '2600'],
          ['transaction_uuid', attempt!.id],
          ['product_code', 'EPAYTEST'],
        ]),
      },
    });
    esewaStatus = { status: 'COMPLETE', amount: 1 };
    must(await back(attempt!.id), 303);
    expect((await o.seen()).payment.status).toBe('pending');
    esewaStatus = { status: 'COMPLETE' };
    expect(must(await back(attempt!.id), 303).headers.location).toContain('payment=paid');
    expect((await o.seen()).payment.status).toBe('paid');
    const refunds = await orderPayments(a.owner, o.id);
    expect(refunds.attempts[0]).toMatchObject({ status: 'completed', transactionId: '0007G36' });
  });
});

describe('expiry and reconciliation', () => {
  it('answers only the internal network', async () => {
    await reconcile().set('X-Forwarded-For', '203.0.113.9').expect(404);
    await env
      .call('POST', '/internal/payments/reconcile', { body: { tenantId: a.owner.businessId } })
      .then((r) => must(r, 404));
  });

  it('cancels an unpaid order after the time to pay, returning the stock once', async () => {
    const o = await place('khalti');
    must(await o.pay(), 200);
    expect(await stockOf(o.variantId)).toBe(3);
    await reconcile().expect(200);
    expect((await o.seen()).status).toBe('pending');

    await age(o.id);
    lookup = { status: 'Expired', http: 400 };
    await reconcile().expect(200);
    await reconcile().expect(200);
    expect(await o.seen()).toMatchObject({ status: 'cancelled', payment: { canPayOnline: false } });
    expect(await stockOf(o.variantId)).toBe(5);
    expect(await count(`app.order_event where order_id = $1 and type = 'cancelled'`, o.id)).toBe(1);
    expect(await mailsFor(o.id)).toEqual(['order-cancelled', 'order-placed']);
    must(await o.pay(), 409);
  });

  it('cancels an order the shopper never tried to pay', async () => {
    const o = await place('esewa');
    await age(o.id);
    await reconcile().expect(200);
    expect((await o.seen()).status).toBe('cancelled');
    expect(await stockOf(o.variantId)).toBe(5);
  });

  it('keeps the stock while the provider has not decided or does not answer', async () => {
    const o = await place('khalti');
    must(await o.pay(), 200);
    await age(o.id);
    lookup = { status: 'Pending' };
    await reconcile().expect(200);
    await age(o.id);
    lookup = { status: '', http: 500 };
    await reconcile().expect(200);
    expect((await o.seen()).status).toBe('pending');
    expect(await stockOf(o.variantId)).toBe(3);
  });

  it('gives an attempt nobody can be asked about to staff once it expires', async () => {
    const o = await place('khalti');
    must(await o.pay(), 200);
    // As if the server had been switched between test and live since.
    await env.sql(`update app.payment_attempt set mode = 'live' where order_id = $1`, [o.id]);
    await reconcile().expect(200);
    expect((await o.attempts())[0]).toMatchObject({ status: 'open' });
    await age(o.id);
    await reconcile().expect(200);
    const [attempt] = await o.attempts();
    expect(attempt).toMatchObject({ status: 'review' });
    must(
      await api(env, a.owner, 'POST', `/payments/${attempt!.id}/resolve`, { note: 'Not taken' }),
      200,
    );
    await reconcile().expect(200);
    expect((await o.seen()).status).toBe('cancelled');
  });

  it('asks about a closed attempt once more before giving up its order', async () => {
    const o = await place('esewa');
    must(await o.pay(), 200);
    await env.sql(
      `update app.payment_attempt set expires_at = now() - interval '1 minute' where order_id = $1`,
      [o.id],
    );
    await reconcile().expect(200);
    expect((await o.attempts())[0]).toMatchObject({ status: 'closed' });
    // The money arrives after eSewa first knew nothing of it.
    await age(o.id);
    esewaStatus = { status: 'COMPLETE' };
    await reconcile().expect(200);
    expect((await o.attempts())[0]).toMatchObject({ status: 'completed' });
    expect(await o.seen()).toMatchObject({ status: 'pending', payment: { status: 'paid' } });
  });

  it('goes on to the other orders when one cannot be cancelled', async () => {
    const stuck = await place('khalti');
    const fine = await place('khalti');
    await age(stuck.id);
    await age(fine.id);
    await env.sql(
      `create function app.refuse_cancel() returns trigger language plpgsql as
         $$ begin raise exception 'refused'; end $$`,
    );
    await env.sql(
      `create trigger refuse_cancel before update on app."order" for each row
         when (new.id = '${stuck.id}' and new.status = 'cancelled')
         execute function app.refuse_cancel()`,
    );
    try {
      await reconcile().expect(200);
      expect((await stuck.seen()).status).toBe('pending');
      expect((await fine.seen()).status).toBe('cancelled');
    } finally {
      await env.sql('drop trigger refuse_cancel on app."order"');
      await env.sql('drop function app.refuse_cancel()');
    }
  });

  it('is run by the worker, store by store', async () => {
    const o = await place('khalti');
    must(await o.pay(), 200);
    lookup = { status: 'Completed' };
    await env.app.listen(0, '127.0.0.1');
    const pool = new pg.Pool({ connectionString: env.workerUrl, max: 1 });
    try {
      const failures: unknown[] = [];
      await new PaymentsReconciler(pool, await env.app.getUrl(), {
        log: () => {},
        error: (e: unknown) => failures.push(e),
      }).runOnce();
      expect(failures).toEqual([]);
      expect((await o.seen()).payment.status).toBe('paid');
    } finally {
      await pool.end();
    }
  });

  it('owes a refund for money that arrives after the order was cancelled', async () => {
    const o = await place('khalti');
    must(await o.pay(), 200);
    const [attempt] = await o.attempts();
    must(await api(env, a.owner, 'POST', `/orders/${o.id}/cancel`, {}), 200);
    expect(await count('app.refund where order_id = $1', o.id)).toBe(0);
    lookup = { status: 'Completed' };
    must(await back(attempt!.id), 303);
    must(await back(attempt!.id), 303);
    const view = await orderPayments(a.owner, o.id);
    expect(view.refunds).toMatchObject([{ amount: npr(TOTAL), canSend: true }]);
    expect(await stockOf(o.variantId)).toBe(5);
  });
});

describe('payments that arrive after the order was cancelled', () => {
  /** An order the worker cancelled, whose closed attempt the provider still has no money for. */
  async function cancelledByExpiry(method: 'khalti' | 'esewa' = 'khalti') {
    const o = await place(method);
    must(await o.pay(), 200);
    await age(o.id);
    lookup = { status: 'Expired', http: 400 };
    esewaStatus = { status: 'NOT_FOUND' };
    await reconcile().expect(200);
    await reconcile().expect(200);
    expect((await o.seen()).status).toBe('cancelled');
    const [attempt] = await o.attempts();
    expect(attempt).toMatchObject({ status: 'closed' });
    return { ...o, attemptId: attempt!.id };
  }
  /** Time passes: the closed attempt is due to be asked about again. */
  const dueAgain = (attemptId: string, expiredAgo = '1 hour') =>
    env.sql(
      `update app.payment_attempt set checked_at = now() - interval '10 minutes',
         expires_at = now() - interval '${expiredAgo}' where id = $1`,
      [attemptId],
    );
  const lookups = () => sent.filter((r) => r.url.endsWith('/epayment/lookup/')).length;
  const owed = async (actor: Actor = a.owner) =>
    must(await api(env, actor, 'GET', '/overview/refunds-owed'), 200).body;

  it('is found by the worker without anyone re-checking, and owes a refund once', async () => {
    const o = await cancelledByExpiry();
    const before = await owed();
    await dueAgain(o.attemptId);
    sent.length = 0;
    lookup = { status: 'Completed' };
    await reconcile().expect(200);
    expect(lookups()).toBe(1);
    expect((await o.attempts())[0]).toMatchObject({ status: 'completed' });
    expect(await o.seen()).toMatchObject({ status: 'cancelled', payment: { status: 'paid' } });
    expect((await orderPayments(a.owner, o.id)).refunds).toMatchObject([
      { amount: npr(TOTAL), canSend: true },
    ]);

    // Asking again changes nothing.
    await reconcile().expect(200);
    must(await back(o.attemptId), 303);
    expect(await count('app.refund where order_id = $1', o.id)).toBe(1);
    expect(await stockOf(o.variantId)).toBe(5);

    const view = await owed();
    expect(view.count).toBe(before.count + 1);
    expect(view.late).toBe(before.late + 1);
    expect(view.items.length).toBeLessThanOrEqual(10);
    // Oldest first: this one is listed only while fewer than ten wait before it.
    const mine = view.items.find((i: { orderId: string }) => i.orderId === o.id);
    if (mine) expect(mine).toMatchObject({ amount: npr(TOTAL), late: true });
    expect(view.amount.currency).toBe('NPR');
  });

  it('works for eSewa too', async () => {
    const o = await cancelledByExpiry('esewa');
    await dueAgain(o.attemptId);
    esewaStatus = { status: 'COMPLETE' };
    await reconcile().expect(200);
    expect(await count('app.refund where order_id = $1', o.id)).toBe(1);
  });

  it('stops asking once the window has passed, and between rounds', async () => {
    const o = await cancelledByExpiry();
    sent.length = 0;
    lookup = { status: 'Completed' };
    // Asked a moment ago, and expired recently: not yet due.
    await env.sql(`update app.payment_attempt set checked_at = now() where id = $1`, [o.attemptId]);
    await reconcile().expect(200);
    expect(lookups()).toBe(0);
    // Long past the window.
    await dueAgain(o.attemptId, `${LATE_PAYMENT_WINDOW_DAYS + 1} days`);
    await reconcile().expect(200);
    expect(lookups()).toBe(0);
    expect(await count('app.refund where order_id = $1', o.id)).toBe(0);
    // Inside it, but past the first day: asked, though only hourly.
    await dueAgain(o.attemptId, '3 days');
    await env.sql(
      `update app.payment_attempt set checked_at = now() - interval '30 minutes' where id = $1`,
      [o.attemptId],
    );
    await reconcile().expect(200);
    expect(lookups()).toBe(0);
    await env.sql(
      `update app.payment_attempt set checked_at = now() - interval '2 hours' where id = $1`,
      [o.attemptId],
    );
    await reconcile().expect(200);
    expect(lookups()).toBe(1);
    expect(await count('app.refund where order_id = $1', o.id)).toBe(1);
  });

  it('does not reopen a closed attempt of a cancelled order', async () => {
    const o = await cancelledByExpiry();
    await dueAgain(o.attemptId);
    lookup = { status: 'Pending' };
    await reconcile().expect(200);
    expect((await o.attempts())[0]).toMatchObject({ status: 'closed' });
    expect(await count('app.refund where order_id = $1', o.id)).toBe(0);
  });

  it('records one refund when the callback, the worker and staff all find the money at once', async () => {
    const o = await cancelledByExpiry();
    await dueAgain(o.attemptId);
    lookup = { status: 'Completed' };
    const results = await Promise.all([
      reconcile(),
      reconcile(),
      back(o.attemptId),
      back(o.attemptId),
      api(env, a.owner, 'POST', `/payments/${o.attemptId}/check`),
      api(env, a.manager, 'POST', `/payments/${o.attemptId}/check`),
    ]);
    for (const r of results) expect([200, 303]).toContain(r.status);
    expect(await count('app.refund where order_id = $1', o.id)).toBe(1);
    expect(
      await count(`app.order_event where order_id = $1 and type = 'payment_confirmed'`, o.id),
    ).toBe(1);
    expect((await o.attempts())[0]).toMatchObject({ status: 'completed' });
  });

  it('shows the refunds owed only to those who may send them, and only for their store', async () => {
    const o = await cancelledByExpiry();
    await dueAgain(o.attemptId);
    lookup = { status: 'Completed' };
    await reconcile().expect(200);
    must(await api(env, a.manager, 'GET', '/overview/refunds-owed'), 200);
    must(await api(env, a.staff, 'GET', '/overview/refunds-owed'), 403);
    expect(await owed(b)).toMatchObject({ count: 0, late: 0, items: [] });
    // Once sent, it is no longer owed.
    const before = (await owed()).count;
    const [r] = await env.sql<{ id: string }>('select id from app.refund where order_id = $1', [
      o.id,
    ]);
    must(
      await api(env, a.owner, 'POST', `/orders/${o.id}/refund/paid`, { reference: 'BANK1' }),
      200,
    );
    expect(r).toBeDefined();
    expect((await owed()).count).toBe(before - 1);
  });
});

describe('refunds', () => {
  async function paid() {
    const o = await place('khalti');
    must(await o.pay(), 200);
    lookup = { status: 'Completed' };
    const [attempt] = await o.attempts();
    must(await back(attempt!.id), 303);
    return o;
  }
  const refundOf = (actor: Actor, id: string, amount: number) =>
    api(
      env,
      actor,
      'POST',
      `/orders/${id}/refunds`,
      { amount },
      {
        'idempotency-key': crypto.randomUUID(),
      },
    );
  const send = (actor: Actor, id: string, refundId: string) =>
    api(
      env,
      actor,
      'POST',
      `/orders/${id}/refunds/${refundId}/send`,
      {},
      {
        'idempotency-key': crypto.randomUUID(),
      },
    );

  it('never adds up to more than was paid, also when asked at once', async () => {
    const o = await paid();
    must(await refundOf(a.staff, o.id, 100), 403);
    must(await refundOf(b, o.id, 100), 404);
    const results = await Promise.all(
      Array.from({ length: 4 }, () => refundOf(a.manager, o.id, 100000)),
    );
    expect(results.map((r) => r.status).sort()).toEqual([201, 201, 422, 422]);
    expect((await orderPayments(a.owner, o.id)).refundable).toEqual(npr(TOTAL - 200000));
    // Cancelling owes only the rest.
    const gone = must(await api(env, a.owner, 'POST', `/orders/${o.id}/cancel`, {}), 200).body;
    expect(gone.refund.amount).toEqual(npr(TOTAL));
  });

  it('sends a part through Khalti once', async () => {
    const o = await paid();
    const made = must(await refundOf(a.owner, o.id, 5000), 201).body;
    const id = made.refunds[0].id as string;
    must(await send(a.staff, o.id, id), 403);
    must(await send(b, o.id, id), 404);
    sent.length = 0;
    const done = must(await send(a.manager, o.id, id), 200).body;
    expect(sent).toMatchObject([
      {
        url: expect.stringMatching(
          /^https:\/\/dev\.khalti\.com\/api\/merchant-transaction\/txn-pidx-\d+\/refund\/$/,
        ),
        body: { amount: 5000 },
      },
    ]);
    expect(done.refunds[0]).toMatchObject({ paidAt: expect.any(String), canSend: false });
    expect(must(await send(a.manager, o.id, id), 409).body.code).toBe('REFUND_NOT_SENDABLE');
  });

  it('sends a return’s refund through Khalti, within what was paid', async () => {
    must(await api(env, a.owner, 'PUT', '/returns/policy', { enabled: true, windowDays: 7 }), 200);
    const o = await paid();
    for (const step of ['confirm', 'ship', 'deliver']) {
      must(await api(env, a.owner, 'POST', `/orders/${o.id}/${step}`, {}), 200);
    }
    const link = (verb: string, body?: unknown) =>
      env.call(verb, `/api/v1/store/orders/${o.id}/returns`, {
        host,
        origin: `https://${host}`,
        ip: nextIp(),
        headers: o.token,
        ...(body ? { body } : {}),
      });
    const line = must(await link('GET'), 200).body.items[0];
    const asked = must(
      await link('POST', {
        reason: 'damaged',
        items: [{ orderLineId: line.orderLineId, quantity: 2 }],
      }),
      201,
    ).body;
    const returnId = asked.returns[0].id as string;
    const act = async (path: string, body: unknown = {}) =>
      must(await api(env, a.owner, 'POST', `/returns/${returnId}/${path}`, body), 200).body;
    await act('approve');
    const found = must(await api(env, a.owner, 'GET', `/returns/${returnId}`), 200).body;
    await act('receive', { items: [{ itemId: found.items[0].id, disposition: 'restock' }] });

    // What staff already gave back counts against what the return may refund.
    must(await refundOf(a.owner, o.id, 100000), 201);
    must(
      await api(env, a.owner, 'POST', `/returns/${returnId}/refund`, {
        amount: npr(TOTAL - 100000 + 1),
      }),
      422,
    );
    await act('refund', { amount: npr(TOTAL - 100000) });
    const state = await orderPayments(a.owner, o.id);
    expect(state.refundable).toEqual(npr(0));
    must(await refundOf(a.owner, o.id, 1), 422);
    const mine = state.refunds.find((r: { reason: string }) => r.reason === 'Return');
    expect(mine).toMatchObject({ amount: npr(TOTAL - 100000), canSend: true });
    must(await send(a.owner, o.id, mine.id), 200);
    const after = must(await api(env, a.owner, 'GET', `/returns/${returnId}`), 200).body;
    expect(after.refund).toMatchObject({ paidAt: expect.any(String) });
    must(await api(env, a.owner, 'POST', `/returns/${returnId}/refund/paid`, {}), 409);
    expect(
      await count(
        `app.outbox o join app."order" r on r.tenant_id = o.tenant_id
          where r.id = $1 and o.kind = 'return-update' and o.payload->'returned'->>'step' = 'refund_sent'`,
        o.id,
      ),
    ).toBe(1);
  });

  it('never sends again after an unclear answer; staff record it instead', async () => {
    const o = await paid();
    const id = must(await refundOf(a.owner, o.id, TOTAL), 201).body.refunds[0].id as string;
    refundReply = { http: 400, body: { detail: 'Insufficient balance' } };
    expect(must(await send(a.owner, o.id, id), 200).body.refunds[0]).toMatchObject({
      providerState: 'failed',
      providerMessage: 'Insufficient balance',
      canSend: true,
    });
    refundReply = 'timeout';
    expect(must(await send(a.owner, o.id, id), 200).body.refunds[0]).toMatchObject({
      providerState: 'unknown',
      canSend: false,
      paidAt: null,
    });
    // The whole payment goes without an amount.
    expect(sent.at(-1)!.body).toEqual({});
    must(await send(a.owner, o.id, id), 409);
    const after = must(
      await api(env, a.owner, 'POST', `/orders/${o.id}/refund/paid`, { reference: 'by hand' }),
      200,
    ).body;
    expect(after.refund).toMatchObject({ reference: 'by hand', paidAt: expect.any(String) });
  });
});

describe('a payment that needs a person', () => {
  it('is closed by staff with a note, once, and only by their own store', async () => {
    const o = await place('khalti');
    must(await o.pay(), 200);
    const [attempt] = await o.attempts();
    lookup = { status: 'Completed', amount: TOTAL - 1 };
    must(await back(attempt!.id), 303);
    expect((await o.attempts())[0]).toMatchObject({ status: 'review' });

    const resolve = (actor: Actor, body: unknown = { note: 'Sent back from Khalti' }) =>
      api(env, actor, 'POST', `/payments/${attempt!.id}/resolve`, body);
    must(await resolve(a.staff), 403);
    must(await resolve(b), 404);
    must(await resolve(a.manager, {}), 422);
    const done = must(await resolve(a.manager), 200).body;
    expect(done).toMatchObject({ status: 'resolved' });
    expect(done.note).toContain('Sent back from Khalti');
    must(await resolve(a.manager), 409);
    expect(
      await count(`app.audit_log where entity_id = $1 and action = 'payment.resolve'`, o.id),
    ).toBe(1);

    // A later callback does not reopen it, and the unpaid order no longer waits on it.
    lookup = { status: 'Completed' };
    must(await back(attempt!.id), 303);
    expect((await o.attempts())[0]).toMatchObject({ status: 'resolved' });
    await age(o.id);
    await reconcile().expect(200);
    expect((await o.seen()).status).toBe('cancelled');
  });
});

describe('a shopper who signed in by phone', () => {
  const store = (method: string, path: string, o: Record<string, unknown> = {}) =>
    env.call(method, `/api/v1/store${path}`, {
      host,
      origin: `https://${host}`,
      ip: nextIp(),
      ...o,
    });
  const codeFor = async (to: string) =>
    (
      await env.sql<{ code: string }>(
        `select payload->>'code' as code from app.outbox where payload->>'to' = $1
          order by id desc limit 1`,
        [to],
      )
    )[0]!.code;

  it('pays an order, and cannot delete the account while a payment is under way', async () => {
    const number = '+9779801555001';
    must(await store('POST', '/auth/phone/code', { body: { phone: number } }), 202);
    const signedIn = must(
      await store('POST', '/auth/phone/verify', {
        body: { phone: number, code: await codeFor(number) },
      }),
      200,
    );
    const session = signedIn.setCookies
      .find((c) => c.startsWith(`${SHOPPER_SESSION_COOKIE}=`))!
      .split(';')[0]!;
    const o = await place('khalti', 5, session);
    must(
      await store('POST', `/me/orders/${o.id}/pay`, {
        cookie: session,
        headers: { 'idempotency-key': crypto.randomUUID() },
      }),
      200,
    );
    // Cancelled while the shopper may still be paying: nothing is owed yet, money may come.
    must(await api(env, a.owner, 'POST', `/orders/${o.id}/cancel`, {}), 200);

    const remove = async () => {
      await env.sql('delete from app.rate_limit');
      const asked = await store('POST', '/me/deletion/code', { cookie: session });
      // Refused already here while something is open.
      if (asked.status !== 202) return asked;
      return store('POST', '/me/deletion', {
        cookie: session,
        body: { code: await codeFor(number) },
      });
    };
    must(await remove(), 409);

    const [attempt] = await o.attempts();
    // Waiting for staff to look holds the account as well.
    lookup = { status: 'Completed', amount: 1 };
    must(await back(attempt!.id), 303);
    must(await remove(), 409);
    lookup = { status: 'Completed' };
    must(await back(attempt!.id), 303);
    // Paid late: now a refund is owed, which holds the account too.
    must(await remove(), 409);
    must(await api(env, a.owner, 'POST', `/orders/${o.id}/refund/paid`, {}), 200);
    must(await remove(), 204);
  });
});
