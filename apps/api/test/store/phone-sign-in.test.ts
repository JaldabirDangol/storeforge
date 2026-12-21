/**
 * Signing in by phone, adding a number or an address to an account, the text limits, order status
 * texts and deleting an account that has a number. Two stores on one install.
 */
import { createDb } from '@storeforge/db';
import { randomUUID } from 'node:crypto';
import pg from 'pg';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { SHOPPER_SESSION_COOKIE } from '../../src/modules/customers/index.js';
import { renderOutboxMail } from '../../src/modules/notifications/index.js';
import { OutboxWorker } from '../../src/platform/mail/index.js';
import { SmsError, type SmsMessage } from '../../src/platform/sms/index.js';
import { AuthTestEnv, nextIp, type CallOptions } from '../support/auth.js';
import { api, must, npr, simpleProduct, type Owner } from '../support/catalog.js';

const env = new AuthTestEnv();

interface Store {
  owner: Owner;
  host: string;
  rate: string;
  variant: string;
}
let A: Store;
let B: Store;

async function setUpStore(email: string, name: string, host: string): Promise<Store> {
  const owner = await env.createOwner(email, name);
  await env.sql(
    `insert into app.tenant_domain (tenant_id, host, verified_at) values ($1, $2, now())`,
    [owner.businessId, host],
  );
  const rate = must(
    await api(env, owner, 'POST', '/shipping-zones', {
      name: 'All',
      regions: [],
      rates: [{ name: 'Standard', amount: npr(100) }],
    }),
    201,
  ).body.rates[0].id as string;
  const product = must(await api(env, owner, 'POST', '/products', simpleProduct()), 201).body;
  must(await api(env, owner, 'POST', `/products/${product.id}/publish`), 200);
  const variant = product.variants[0].id as string;
  must(
    await api(env, owner, 'POST', `/inventory/variants/${variant}/adjustments`, {
      delta: 100,
      reason: 'received',
    }),
    201,
  );
  return { owner, host, rate, variant };
}

beforeAll(async () => {
  await env.start('multi', [], {
    config: { sms: { driver: 'log', hourlyLimit: 1000, dailyLimit: 1000 } },
  });
  A = await setUpStore('owner-a@phone.test', 'Phone Shop A', 'a-phone.test.example');
  B = await setUpStore('owner-b@phone.test', 'Phone Shop B', 'b-phone.test.example');
}, 180_000);

afterAll(async () => {
  await env.stop();
});

/** Each test starts with no limit used up and an empty outbox. */
beforeEach(async () => {
  await env.sql('delete from app.rate_limit');
  await env.sql('delete from app.outbox');
});

const store = (method: string, path: string, s: Store, o: CallOptions = {}) =>
  env.call(method, `/api/v1/store${path}`, {
    host: s.host,
    origin: `https://${s.host}`,
    ip: nextIp(),
    ...o,
  });

interface Queued {
  kind: string;
  payload: { to: string; code?: string; change?: string; orderSms?: { event: string } };
}
const queued = async (to: string): Promise<Queued[]> =>
  env.sql<Queued & pg.QueryResultRow>(
    `select kind, payload from app.outbox where payload->>'to' = $1 order by id`,
    [to],
  );
const codeFor = async (to: string) => (await queued(to)).at(-1)?.payload.code;

let numbers = 9_801_000_000;
const newNumber = () => `+977${++numbers}`;

const cookieFrom = (setCookies: string[]) =>
  setCookies.find((c) => c.startsWith(`${SHOPPER_SESSION_COOKIE}=`))!.split(';')[0]!;

async function byPhone(phone: string, s: Store) {
  await env.sql('delete from app.rate_limit');
  must(await store('POST', '/auth/phone/code', s, { body: { phone } }), 202);
  const code = await codeFor(phone);
  const r = must(await store('POST', '/auth/phone/verify', s, { body: { phone, code } }), 200);
  return {
    id: r.body.customer.id as string,
    cookie: cookieFrom(r.setCookies),
    me: r.body.customer,
  };
}

async function byEmail(email: string, s: Store) {
  await env.sql('delete from app.rate_limit');
  must(await store('POST', '/auth/code', s, { body: { email } }), 202);
  const code = await codeFor(email);
  const r = must(await store('POST', '/auth/verify', s, { body: { email, code } }), 200);
  return {
    id: r.body.customer.id as string,
    cookie: cookieFrom(r.setCookies),
    me: r.body.customer,
  };
}

async function addPhone(cookie: string, phone: string, s: Store) {
  await env.sql('delete from app.rate_limit');
  must(await store('POST', '/me/phone/code', s, { cookie, body: { phone } }), 202);
  return store('POST', '/me/phone', s, { cookie, body: { phone, code: await codeFor(phone) } });
}

async function order(s: Store, email: string, phone: string, cookie?: string) {
  const added = must(
    await store('POST', '/cart/items', s, { body: { variantId: s.variant, quantity: 1 } }),
    201,
  );
  const cart = added.setCookies.find((c) => c.startsWith('__Host-store_cart='))!.split(';')[0]!;
  const placed = must(
    await store('POST', '/checkout', s, {
      cookie: cookie ? `${cart}; ${cookie}` : cart,
      headers: { 'idempotency-key': randomUUID() },
      body: {
        email,
        name: 'Sita Sharma',
        phone,
        province: 'Bagmati',
        district: 'Kathmandu',
        municipality: 'Kathmandu',
        street: 'Ward 4',
        rateId: s.rate,
        paymentMethod: 'cod',
      },
    }),
    201,
  ).body;
  return placed.orderId as string;
}

describe('signing in by phone', () => {
  it('makes one account per number however it is written, with no email', async () => {
    expect(must(await store('GET', '/auth/methods', A), 200).body).toEqual({
      email: true,
      phone: true,
    });
    const phone = newNumber();
    const first = await byPhone(phone, A);
    expect(first.me).toMatchObject({ email: null, signInPhone: phone, phone: null });
    for (const spelled of [phone.slice(4), `977 ${phone.slice(4)}`, `00977-${phone.slice(4)}`]) {
      await env.sql('delete from app.rate_limit');
      must(await store('POST', '/auth/phone/code', A, { body: { phone: spelled } }), 202);
      const r = must(
        await store('POST', '/auth/phone/verify', A, {
          body: { phone: spelled, code: await codeFor(phone) },
        }),
        200,
      );
      expect(r.body.customer.id).toBe(first.id);
    }
  });

  it('refuses every number that is not a Nepali mobile, and queues nothing', async () => {
    for (const phone of ['+14155550100', '+919801000000', '014455667', '98010000', 'x9801000000']) {
      must(await store('POST', '/auth/phone/code', A, { body: { phone } }), 422);
    }
    expect(await env.sql('select 1 from app.outbox')).toHaveLength(0);
  });

  it('keeps each store’s numbers and codes apart', async () => {
    const phone = newNumber();
    must(await store('POST', '/auth/phone/code', A, { body: { phone } }), 202);
    const code = await codeFor(phone);
    must(await store('POST', '/auth/phone/verify', B, { body: { phone, code } }), 400);
    const atA = await byPhone(phone, A);
    const atB = await byPhone(phone, B);
    expect(atB.id).not.toBe(atA.id);
    must(await store('GET', '/me', B, { cookie: atA.cookie }), 401);
  });

  it('never signs a number into an account that only typed it', async () => {
    const phone = newNumber();
    const typed = await byEmail('typed@phone.test', A);
    must(await store('PATCH', '/me', A, { cookie: typed.cookie, body: { phone } }), 200);
    await order(A, 'typed@phone.test', phone.slice(4), typed.cookie);
    const owner = await byPhone(phone, A);
    expect(owner.id).not.toBe(typed.id);
    expect(
      must(await store('GET', '/me/orders', A, { cookie: owner.cookie }), 200).body.data,
    ).toEqual([]);
  });

  it('burns a code after 5 wrong tries', async () => {
    const phone = newNumber();
    must(await store('POST', '/auth/phone/code', A, { body: { phone } }), 202);
    const code = (await codeFor(phone))!;
    const wrong = code === '000000' ? '111111' : '000000';
    for (let i = 0; i < 5; i += 1) {
      must(await store('POST', '/auth/phone/verify', A, { body: { phone, code: wrong } }), 400);
    }
    must(await store('POST', '/auth/phone/verify', A, { body: { phone, code } }), 400);
  });
});

describe('limits against SMS pumping', () => {
  const ask = (phone: string, ip = nextIp()) =>
    store('POST', '/auth/phone/code', A, { ip, body: { phone } });

  it('sends one text a minute to a number, answering the same either way', async () => {
    const phone = newNumber();
    must(await ask(phone), 202);
    must(await ask(phone), 202);
    must(await ask(phone), 202);
    expect(await queued(phone)).toHaveLength(1);
  });

  it('refuses one address after 5 requests, whatever the numbers', async () => {
    const ip = nextIp();
    for (let i = 0; i < 5; i += 1) must(await ask(newNumber(), ip), 202);
    const r = must(await ask(newNumber(), ip), 429);
    expect(Number(r.headers['retry-after'])).toBeGreaterThan(0);
    expect(await env.sql('select 1 from app.outbox')).toHaveLength(5);
  });

  it('stops at the store’s hourly budget, whoever asks', async () => {
    env.config.sms!.hourlyLimit = 2;
    try {
      must(await ask(newNumber()), 202);
      must(await ask(newNumber()), 202);
      expect(must(await ask(newNumber()), 429).body.code).toBe('RATE_LIMITED');
      expect(await env.sql('select 1 from app.outbox')).toHaveLength(2);
    } finally {
      env.config.sms!.hourlyLimit = 1000;
    }
  });
});

describe('one account with an address and a number', () => {
  it('adds a number after a recent sign-in, ends other sessions and tells the address', async () => {
    const email = 'link@phone.test';
    const phone = newNumber();
    const elsewhere = await byEmail(email, A);
    const here = await byEmail(email, A);

    const linked = must(await addPhone(here.cookie, phone, A), 200);
    expect(linked.body).toMatchObject({ email, signInPhone: phone });
    must(await store('GET', '/me', A, { cookie: elsewhere.cookie }), 401);
    expect((await queued(email)).at(-1)).toMatchObject({
      kind: 'shopper-account-notice',
      payload: { change: 'phone_added' },
    });
    expect((await byPhone(phone, A)).id).toBe(here.id);
  });

  it('asks an older session to sign in again', async () => {
    const shopper = await byEmail('stale@phone.test', A);
    await env.sql(
      `update app.customer_session set created_at = now() - interval '11 minutes'
        where customer_id = $1`,
      [shopper.id],
    );
    const phone = newNumber();
    for (const [method, path, body] of [
      ['POST', '/me/phone/code', { phone }],
      ['POST', '/me/phone', { phone, code: '123456' }],
      ['DELETE', '/me/phone', undefined],
    ] as const) {
      const r = must(await store(method, path, A, { cookie: shopper.cookie, body }), 403);
      expect(r.body.code).toBe('SIGN_IN_AGAIN');
    }
    expect(await env.sql('select 1 from app.outbox where kind = $1', ['sms-code'])).toHaveLength(0);
  });

  it('lets only the account that asked use a linking code', async () => {
    const asker = await byEmail('asker@phone.test', A);
    const other = await byEmail('other@phone.test', A);
    const phone = newNumber();
    must(await store('POST', '/me/phone/code', A, { cookie: asker.cookie, body: { phone } }), 202);
    const code = await codeFor(phone);
    const body = { phone, code };
    must(await store('POST', '/me/phone', A, { cookie: other.cookie, body }), 400);
    // Nor does it sign anyone in.
    must(await store('POST', '/auth/phone/verify', A, { body }), 400);
    must(await store('POST', '/me/phone', A, { cookie: asker.cookie, body }), 200);
  });

  it('never takes a number or an address from the account that holds it', async () => {
    const phone = newNumber();
    const holder = await byPhone(phone, A);
    const taker = await byEmail('taker@phone.test', A);
    const refused = must(await addPhone(taker.cookie, phone, A), 409);
    expect(refused.body.code).toBe('IDENTIFIER_IN_USE');
    expect((await byPhone(phone, A)).id).toBe(holder.id);

    const fresh = await byPhone(phone, A);
    await env.sql('delete from app.rate_limit');
    const email = 'taker@phone.test';
    must(await store('POST', '/me/email/code', A, { cookie: fresh.cookie, body: { email } }), 202);
    const r = must(
      await store('POST', '/me/email', A, {
        cookie: fresh.cookie,
        body: { email, code: await codeFor(email) },
      }),
      409,
    );
    expect(r.body.code).toBe('IDENTIFIER_IN_USE');
  });

  it('claims guest orders once a phone account proves an address', async () => {
    const email = 'claim@phone.test';
    const phone = newNumber();
    await order(A, email, phone.slice(4));
    const shopper = await byPhone(phone, A);
    const mine = async () =>
      must(await store('GET', '/me/orders', A, { cookie: shopper.cookie }), 200).body.data;
    expect(await mine()).toEqual([]);

    must(
      await store('POST', '/me/email/code', A, { cookie: shopper.cookie, body: { email } }),
      202,
    );
    const added = must(
      await store('POST', '/me/email', A, {
        cookie: shopper.cookie,
        body: { email, code: await codeFor(email) },
      }),
      200,
    );
    expect(added.body).toMatchObject({ email, signInPhone: phone });
    expect(await mine()).toHaveLength(1);
    expect((await byEmail(email, A)).id).toBe(shopper.id);
  });

  it('removes a number only while an address is left', async () => {
    const only = await byPhone(newNumber(), A);
    const r = must(await store('DELETE', '/me/phone', A, { cookie: only.cookie }), 409);
    expect(r.body.code).toBe('LAST_SIGN_IN_METHOD');

    const both = await byEmail('unlink@phone.test', A);
    const phone = newNumber();
    must(await addPhone(both.cookie, phone, A), 200);
    const removed = must(await store('DELETE', '/me/phone', A, { cookie: both.cookie }), 200);
    expect(removed.body.signInPhone).toBeNull();
    expect((await byPhone(phone, A)).id).not.toBe(both.id);
  });

  it('needs a session of this store', async () => {
    const atB = await byEmail('at-b@phone.test', B);
    const phone = newNumber();
    const code = '123456';
    const email = 'x@phone.test';
    for (const [method, path, body] of [
      ['POST', '/me/phone/code', { phone }],
      ['POST', '/me/phone', { phone, code }],
      ['DELETE', '/me/phone', undefined],
      ['POST', '/me/email/code', { email }],
      ['POST', '/me/email', { email, code }],
    ] as const) {
      must(await store(method, path, A, { body }), 401);
      must(await store(method, path, A, { body, cookie: atB.cookie }), 401);
    }
  });
});

describe('deleting an account made with a number', () => {
  it('confirms by text and leaves no trace of the number', async () => {
    const phone = newNumber();
    const shopper = await byPhone(phone, A);
    const cookie = shopper.cookie;
    must(
      await store('POST', '/me/addresses', A, {
        cookie,
        body: {
          name: 'Sita Sharma',
          phone,
          province: 'Bagmati',
          district: 'Kathmandu',
          municipality: 'Kathmandu',
          street: 'Ward 4',
        },
      }),
      201,
    );
    const id = await order(A, 'typed-at-checkout@phone.test', phone.slice(4), cookie);
    must(await api(env, A.owner, 'POST', `/orders/${id}/cancel`, {}), 200);
    await env.sql('delete from app.rate_limit');
    await env.sql('delete from app.outbox');

    must(await store('POST', '/me/deletion/code', A, { cookie }), 202);
    const [text] = await queued(phone);
    expect(text).toMatchObject({ kind: 'sms-code', payload: { purpose: 'delete_account' } });
    must(
      await store('POST', '/me/deletion', A, { cookie, body: { code: text!.payload.code } }),
      204,
    );

    const left = await env.sql(
      `select 1 from app.customer where login_phone = $1
        union all select 1 from app.customer_token where email = $1
        union all select 1 from app.customer_address where phone = $1
        union all select 1 from app."order" where phone in ($1, $2)`,
      [phone, phone.slice(4)],
    );
    expect(left).toEqual([]);
  });
});

describe('order status texts', () => {
  const act = async (s: Store, id: string, action: string) =>
    must(
      await api(
        env,
        s.owner,
        'POST',
        `/orders/${id}/${action}`,
        action === 'ship' ? { courier: 'Upaya', trackingNumber: 'T-1' } : {},
      ),
      200,
    );
  const setting = async (s: Store, smsOrderUpdates: boolean) => {
    const current = must(await api(env, s.owner, 'GET', '/settings'), 200);
    expect(current.body.smsAvailable).toBe(true);
    must(
      await api(
        env,
        s.owner,
        'PATCH',
        '/settings',
        { smsOrderUpdates },
        { 'if-match': current.headers.etag as string },
      ),
      200,
    );
  };
  const events = async (to: string) =>
    (await queued(to)).filter((q) => q.kind === 'sms-order').map((q) => q.payload.orderSms!.event);

  it('are off until the store turns them on, and never sent for placing an order', async () => {
    const phone = newNumber();
    const off = await order(A, 'g1@phone.test', phone.slice(4));
    await act(A, off, 'confirm');
    expect(await events(phone)).toEqual([]);

    await setting(A, true);
    const id = await order(A, 'g2@phone.test', phone.slice(4));
    expect(await events(phone)).toEqual([]);
    await act(A, id, 'confirm');
    await act(A, id, 'ship');
    await act(A, id, 'deliver');
    expect(await events(phone)).toEqual(['confirmed', 'shipped', 'delivered']);
  });

  it('respect the shopper’s choice, and use the verified number', async () => {
    await setting(A, true);
    const phone = newNumber();
    const delivery = newNumber();
    const shopper = await byPhone(phone, A);
    const wanted = await order(A, 'w@phone.test', delivery.slice(4), shopper.cookie);
    await act(A, wanted, 'confirm');
    expect(await events(phone)).toEqual(['confirmed']);
    expect(await events(delivery)).toEqual([]);

    must(
      await store('PATCH', '/me', A, {
        cookie: shopper.cookie,
        body: { smsOrderUpdates: false },
      }),
      200,
    );
    await act(A, wanted, 'ship');
    expect(await events(phone)).toEqual(['confirmed']);
  });
});

describe('the worker sends texts', () => {
  async function deliver(send: (m: SmsMessage) => Promise<void>, now = () => new Date()) {
    const pool = new pg.Pool({ connectionString: env.workerUrl, max: 1 });
    const lines: unknown[] = [];
    const record = (line: unknown) => void lines.push(line);
    try {
      await new OutboxWorker(
        createDb(pool),
        { send: () => Promise.reject(new Error('not mail')), close: () => undefined },
        {
          render: renderOutboxMail,
          sms: { send },
          now,
          logger: { log: record, warn: record, error: record },
        },
      ).runOnce();
    } finally {
      await pool.end();
    }
    return JSON.stringify(lines);
  }
  const row = async () =>
    (await env.sql(`select status, attempts, payload, last_error from app.outbox`))[0]!;
  const request = async () => {
    const phone = newNumber();
    must(await store('POST', '/auth/phone/code', A, { body: { phone } }), 202);
    return phone;
  };

  it('renders the code as one plain text message and clears the row', async () => {
    const phone = await request();
    const code = await codeFor(phone);
    const sent: SmsMessage[] = [];
    await deliver(async (m) => void sent.push(m));
    expect(sent).toEqual([
      {
        to: phone,
        text: `${code} is your Phone Shop A sign-in code, valid 10 minutes. Do not share it.`,
      },
    ]);
    expect(await row()).toMatchObject({ status: 'sent', payload: null });
  });

  it('retries a failed send without keeping the number in the error', async () => {
    const phone = await request();
    const logged = await deliver(() =>
      Promise.reject(new SmsError(`no credit for ${phone.slice(4)}`)),
    );
    const failed = await row();
    expect(failed).toMatchObject({ status: 'pending', attempts: 1 });
    expect(`${failed.last_error}${logged}`).not.toContain(phone.slice(4));
  });

  it('gives up at once on a permanent refusal, an expired code, and after four tries', async () => {
    await request();
    await deliver(() => Promise.reject(new SmsError('invalid receiver', true)));
    expect(await row()).toMatchObject({ status: 'dead', payload: null });

    await env.sql('delete from app.outbox');
    await request();
    let calls = 0;
    const send = async () => void (calls += 1);
    await deliver(send, () => new Date(Date.now() + 11 * 60_000));
    expect(await row()).toMatchObject({ status: 'dead' });
    expect(calls).toBe(0);

    await env.sql('delete from app.outbox');
    await env.sql('delete from app.rate_limit');
    await request();
    await env.sql('update app.outbox set attempts = 3');
    await deliver(() => Promise.reject(new SmsError('down')));
    expect(await row()).toMatchObject({ status: 'dead', attempts: 4 });
  });
});
