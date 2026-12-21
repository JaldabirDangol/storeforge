/**
 * Push notifications to the shopper app: registering and removing a device's Expo token, the
 * limit per shopper, two stores apart, erasure, the outbox row a staff action queues and the
 * worker that sends it through Expo (faked at `fetch`) and forgets dead tokens.
 */
import { MAX_PUSH_TOKENS, STORE_ID_HEADER } from '@storeforge/contracts';
import { createDb } from '@storeforge/db';
import { randomUUID } from 'node:crypto';
import pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createPushDelivery, renderOutboxMail } from '../../src/modules/notifications/index.js';
import { loadConfig, loadWorkerConfig } from '../../src/platform/config/index.js';
import { OutboxWorker } from '../../src/platform/mail/index.js';
import { EXPO_PUSH_URL, createExpoPushClient } from '../../src/platform/push/index.js';
import { AuthTestEnv, nextIp, type CallOptions } from '../support/auth.js';
import { api, must, npr, simpleProduct, type Owner } from '../support/catalog.js';

const API_HOST = 'api.push.test.example';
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
  await env.start('multi', [], { config: { apiHost: API_HOST, push: { driver: 'expo' } } });
  A = await setUpStore('owner-a@push.test', 'Push Shop A', 'a-push.test.example');
  B = await setUpStore('owner-b@push.test', 'Push Shop B', 'b-push.test.example');
}, 180_000);

afterAll(async () => {
  await env.stop();
});

/** The shopper app: api host, the store id, a bearer token, no cookie or Origin. */
const app = (method: string, path: string, s: Store, o: CallOptions = {}) =>
  env.call(method, `/api/v1/store${path}`, {
    host: API_HOST,
    origin: null,
    ip: nextIp(),
    ...o,
    headers: { [STORE_ID_HEADER]: s.owner.businessId, ...o.headers },
  });

async function signIn(email: string, s: Store): Promise<{ id: string; token: string }> {
  must(await app('POST', '/auth/code', s, { body: { email } }), 202);
  const [row] = await env.sql<{ code: string }>(
    `select payload->>'code' as code from app.outbox
      where kind = 'shopper-code' and payload->>'to' = $1 order by id desc limit 1`,
    [email],
  );
  const r = must(
    await app('POST', '/auth/verify', s, {
      body: { email, code: row!.code },
      headers: { 'X-Client': 'native' },
    }),
    200,
  );
  return { id: r.body.customer.id as string, token: r.body.token as string };
}

let device = 0;
const newToken = (prefix = 'ExponentPushToken') => `${prefix}[dev${++device}-${randomUUID()}]`;

const register = (s: Store, bearer: string, token: string, platform = 'ios') =>
  app('PUT', '/me/push-tokens', s, { bearer, body: { token, platform } });
const unregister = (s: Store, bearer: string, token: string) =>
  app('DELETE', '/me/push-tokens', s, { bearer, body: { token } });

const tokensOf = async (customerId: string) =>
  (
    await env.sql<{ token: string; platform: string }>(
      `select token, platform from app.customer_push_token where customer_id = $1
        order by updated_at, id`,
      [customerId],
    )
  ).map((r) => r.token);

describe('registering a device', () => {
  it('registers, renews and removes a token, idempotently', async () => {
    const me = await signIn('one@push.test', A);
    const token = newToken();
    expect(must(await register(A, me.token, token), 204).text).toBe('');
    must(await register(A, me.token, token, 'android'), 204);
    expect(
      await env.sql(`select platform from app.customer_push_token where customer_id = $1`, [me.id]),
    ).toEqual([{ platform: 'android' }]);
    const legacy = newToken('ExpoPushToken');
    must(await register(A, me.token, legacy), 204);
    expect(await tokensOf(me.id)).toEqual([token, legacy]);

    must(await unregister(A, me.token, token), 204);
    must(await unregister(A, me.token, token), 204);
    must(await unregister(A, me.token, newToken()), 204);
    expect(await tokensOf(me.id)).toEqual([legacy]);
  });

  it('needs a session and refuses what is not an Expo token', async () => {
    const me = await signIn('two@push.test', A);
    must(
      await app('PUT', '/me/push-tokens', A, { body: { token: newToken(), platform: 'ios' } }),
      401,
    );
    must(await app('DELETE', '/me/push-tokens', A, { body: { token: newToken() } }), 401);
    for (const body of [
      { token: 'not-a-token', platform: 'ios' },
      { token: 'ExponentPushToken[]', platform: 'ios' },
      { token: 'ExponentPushToken[a b]', platform: 'ios' },
      { token: `ExponentPushToken[${'a'.repeat(190)}]`, platform: 'ios' },
      { token: newToken(), platform: 'windows' },
      { token: newToken() },
      { token: newToken(), platform: 'ios', customerId: randomUUID() },
    ]) {
      const r = await app('PUT', '/me/push-tokens', A, { bearer: me.token, body });
      expect(r.status, JSON.stringify(body)).toBe(422);
    }
    expect(await tokensOf(me.id)).toEqual([]);
  });

  it(`keeps at most ${MAX_PUSH_TOKENS} devices per shopper, dropping the oldest`, async () => {
    const me = await signIn('many@push.test', A);
    const tokens = Array.from({ length: MAX_PUSH_TOKENS + 2 }, () => newToken());
    for (const token of tokens) must(await register(A, me.token, token), 204);
    expect(await tokensOf(me.id)).toEqual(tokens.slice(2));
    // Registering again renews: the next new one drops the oldest other.
    must(await register(A, me.token, tokens[2]!), 204);
    const latest = newToken();
    must(await register(A, me.token, latest), 204);
    expect(await tokensOf(me.id)).toEqual([...tokens.slice(4), tokens[2], latest]);
  });

  it('moves a token to the account that registers it last (the device changed hands)', async () => {
    const first = await signIn('first-owner@push.test', A);
    const second = await signIn('second-owner@push.test', A);
    const token = newToken();
    must(await register(A, first.token, token), 204);
    must(await register(A, second.token, token, 'android'), 204);
    expect(await tokensOf(first.id)).toEqual([]);
    expect(await tokensOf(second.id)).toEqual([token]);
    // The earlier owner cannot remove it any more.
    must(await unregister(A, first.token, token), 204);
    expect(await tokensOf(second.id)).toEqual([token]);
  });
});

describe('two stores', () => {
  it('keep their devices apart, and a session of one is no session at the other', async () => {
    const atA = await signIn('both@push.test', A);
    const atB = await signIn('both@push.test', B);
    const token = newToken();
    const onlyA = newToken();
    must(await register(A, atA.token, token), 204);
    must(await register(A, atA.token, onlyA), 204);
    // The same device registered at B is B's own row; A's stays A's.
    must(await register(B, atB.token, token), 204);
    expect(await tokensOf(atA.id)).toEqual([token, onlyA]);
    expect(await tokensOf(atB.id)).toEqual([token]);
    // B's shopper cannot remove A's device.
    must(await unregister(B, atB.token, onlyA), 204);
    must(await unregister(B, atB.token, token), 204);
    expect(await tokensOf(atA.id)).toEqual([token, onlyA]);
    expect(await tokensOf(atB.id)).toEqual([]);
    // A's token sent to B is refused before anything is read or written.
    must(await register(B, atA.token, newToken()), 401);
    must(await unregister(B, atA.token, onlyA), 401);
    expect(await tokensOf(atA.id)).toEqual([token, onlyA]);
    const rows = await env.sql<{ tenant_id: string; n: number }>(
      `select tenant_id, count(*)::int as n from app.customer_push_token
        where token = $1 group by tenant_id order by tenant_id`,
      [token],
    );
    expect(rows).toEqual([{ tenant_id: A.owner.businessId, n: 1 }]);
  });
});

describe('deleting the account', () => {
  it('removes its devices', async () => {
    const email = 'leaving@push.test';
    const me = await signIn(email, A);
    must(await register(A, me.token, newToken()), 204);
    must(await register(A, me.token, newToken()), 204);
    must(await app('POST', '/me/deletion/code', A, { bearer: me.token }), 202);
    const [row] = await env.sql<{ code: string }>(
      `select payload->>'code' as code from app.outbox
        where kind = 'shopper-delete-code' and payload->>'to' = $1 order by id desc limit 1`,
      [email],
    );
    must(
      await app('POST', '/me/deletion', A, { bearer: me.token, body: { code: row!.code } }),
      204,
    );
    expect(await tokensOf(me.id)).toEqual([]);
  });
});

describe('order updates', () => {
  let phone = 9_850_000_000;

  async function placeOrder(s: Store, email: string, bearer?: string) {
    const added = must(
      await app('POST', '/cart/items', s, {
        body: { variantId: s.variant },
        ...(bearer ? { bearer } : {}),
      }),
      201,
    );
    return must(
      await app('POST', '/checkout', s, {
        ...(bearer ? { bearer } : {}),
        headers: {
          'X-Cart-Token': added.headers['x-cart-token'] as string,
          'idempotency-key': randomUUID(),
        },
        body: {
          email,
          name: 'Sita Sharma',
          phone: String(++phone),
          province: 'Bagmati',
          district: 'Kathmandu',
          municipality: 'Kathmandu',
          street: 'Ward 4',
          rateId: s.rate,
          paymentMethod: 'cod',
        },
      }),
      201,
    ).body as { orderId: string; number: number };
  }

  const pushRows = (orderId: string) =>
    env.sql<{ id: string; tenant_id: string; payload: Record<string, unknown> }>(
      `select id, tenant_id, payload from app.outbox
        where kind = 'push-order' and payload->'push'->'data'->>'orderId' = $1 order by id`,
      [orderId],
    );

  it('queue a push for staff actions, with no personal data, only for an account with devices', async () => {
    const me = await signIn('buyer@push.test', A);
    const tokens = [newToken(), newToken()];
    for (const t of tokens) must(await register(A, me.token, t), 204);
    const order = await placeOrder(A, 'buyer@push.test', me.token);
    // Placing an order is the shopper's own act: no push.
    expect(await pushRows(order.orderId)).toEqual([]);

    must(await api(env, A.owner, 'POST', `/orders/${order.orderId}/confirm`), 200);
    must(
      await api(env, A.owner, 'POST', `/orders/${order.orderId}/ship`, { courier: 'Upaya' }),
      200,
    );
    must(await api(env, A.owner, 'POST', `/orders/${order.orderId}/deliver`), 200);
    const rows = await pushRows(order.orderId);
    expect(rows.map((r) => r.payload)).toEqual(
      ['confirmed', 'shipped', 'delivered'].map((verb) => ({
        to: me.id,
        push: {
          title: `Order #${order.number} ${verb}`,
          body: expect.any(String),
          data: { orderId: order.orderId },
        },
      })),
    );
    const text = JSON.stringify(rows);
    for (const secret of ['buyer@push.test', 'Sita', 'Ward 4', ...tokens]) {
      expect(text).not.toContain(secret);
    }
    expect(rows.every((r) => r.tenant_id === A.owner.businessId)).toBe(true);

    // Cancelled by staff: pushed too.
    const cancelled = await placeOrder(A, 'buyer@push.test', me.token);
    must(await api(env, A.owner, 'POST', `/orders/${cancelled.orderId}/cancel`, {}), 200);
    expect((await pushRows(cancelled.orderId)).map((r) => r.payload.push)).toMatchObject([
      { title: `Order #${cancelled.number} cancelled` },
    ]);

    // A guest order, and an account without a device, get none.
    const guest = await placeOrder(A, 'guest@push.test');
    must(await api(env, A.owner, 'POST', `/orders/${guest.orderId}/confirm`), 200);
    expect(await pushRows(guest.orderId)).toEqual([]);
    const plain = await signIn('no-device@push.test', A);
    const theirs = await placeOrder(A, 'no-device@push.test', plain.token);
    must(await api(env, A.owner, 'POST', `/orders/${theirs.orderId}/confirm`), 200);
    expect(await pushRows(theirs.orderId)).toEqual([]);
  });

  it('are sent by the worker through Expo, which forgets devices Expo no longer knows', async () => {
    const me = await signIn('worker@push.test', A);
    const [alive, gone, refused] = [newToken(), newToken(), newToken()];
    for (const t of [alive, gone, refused]) must(await register(A, me.token, t), 204);
    // The same device at store B is not touched by store A's push.
    const atB = await signIn('worker@push.test', B);
    must(await register(B, atB.token, gone), 204);
    const order = await placeOrder(A, 'worker@push.test', me.token);
    must(await api(env, A.owner, 'POST', `/orders/${order.orderId}/confirm`), 200);
    const [row] = await pushRows(order.orderId);

    const calls: { url: string; init: RequestInit }[] = [];
    const fakeFetch = (async (url: string, init: RequestInit) => {
      calls.push({ url, init });
      const messages = JSON.parse(init.body as string) as { to: string }[];
      return Response.json({
        data: messages.map((m) =>
          m.to === gone
            ? {
                status: 'error',
                message: `"${m.to}" is not a registered push notification recipient`,
                details: { error: 'DeviceNotRegistered' },
              }
            : m.to === refused
              ? { status: 'error', message: 'too big', details: { error: 'MessageTooBig' } }
              : { status: 'ok', id: randomUUID() },
        ),
      });
    }) as typeof fetch;

    const pool = new pg.Pool({ connectionString: env.workerUrl, max: 1 });
    const lines: unknown[] = [];
    const record = (line: unknown) => void lines.push(line);
    try {
      const client = createExpoPushClient(
        { accessToken: 'expo-access-secret' },
        { fetch: fakeFetch },
      );
      const worker = new OutboxWorker(
        createDb(pool),
        { send: () => Promise.resolve(), close: () => undefined },
        {
          batchSize: 100,
          render: renderOutboxMail,
          push: createPushDelivery(pool, client, { log: record, warn: record }),
          logger: { log: record, warn: record, error: record },
        },
      );
      while ((await worker.runOnce()) > 0);
    } finally {
      await pool.end();
    }

    const ours = calls.filter((c) =>
      (JSON.parse(c.init.body as string) as { to: string }[]).some((m) => m.to === alive),
    );
    expect(ours).toHaveLength(1);
    const { url, init } = ours[0]!;
    expect(url).toBe(EXPO_PUSH_URL);
    expect(init.method).toBe('POST');
    expect(init.headers).toMatchObject({
      authorization: 'Bearer expo-access-secret',
      'content-type': 'application/json',
    });
    const sentMessages = JSON.parse(init.body as string) as Record<string, unknown>[];
    expect(sentMessages).toHaveLength(3);
    expect(sentMessages.map((m) => m.to).sort()).toEqual([alive, gone, refused].sort());
    expect(sentMessages[0]).toEqual({
      to: expect.any(String),
      title: `Order #${order.number} confirmed`,
      body: expect.any(String),
      data: { orderId: order.orderId },
      sound: 'default',
    });

    // The dead token is gone at A only; a refusal of another kind keeps the device.
    expect((await tokensOf(me.id)).sort()).toEqual([alive, refused].sort());
    expect(await tokensOf(atB.id)).toEqual([gone]);
    const [done] = await env.sql<{ status: string; payload: unknown }>(
      `select status, payload from app.outbox where id = $1`,
      [row!.id],
    );
    expect(done).toEqual({ status: 'sent', payload: null });
    const logged = JSON.stringify(lines);
    for (const secret of [alive, gone, refused, 'expo-access-secret']) {
      expect(logged).not.toContain(secret);
    }
    expect(lines).toContainEqual(
      expect.objectContaining({ msg: 'push partly refused', devices: 3, removed: 1, refused: 1 }),
    );
  });

  it('are given up, not sent, when the worker has push off, and retried when Expo fails', async () => {
    const me = await signIn('later@push.test', A);
    must(await register(A, me.token, newToken()), 204);
    const order = await placeOrder(A, 'later@push.test', me.token);
    must(await api(env, A.owner, 'POST', `/orders/${order.orderId}/confirm`), 200);
    must(await api(env, A.owner, 'POST', `/orders/${order.orderId}/ship`, {}), 200);
    const [first, second] = await pushRows(order.orderId);

    const pool = new pg.Pool({ connectionString: env.workerUrl, max: 1 });
    const quiet = { log: () => undefined, warn: () => undefined, error: () => undefined };
    const mail = { send: () => Promise.resolve(), close: () => undefined };
    try {
      const failing = createExpoPushClient(
        { accessToken: undefined },
        { fetch: (async () => Response.json({ errors: [] }, { status: 503 })) as typeof fetch },
      );
      await drain(
        new OutboxWorker(createDb(pool), mail, {
          batchSize: 100,
          render: renderOutboxMail,
          push: createPushDelivery(pool, failing, quiet),
          logger: quiet,
        }),
      );
      const retried = await env.sql<{ status: string; attempts: number }>(
        `select status, attempts from app.outbox where id = any($1) order by id`,
        [[first!.id, second!.id]],
      );
      expect(retried).toEqual([
        { status: 'pending', attempts: 1 },
        { status: 'pending', attempts: 1 },
      ]);
      await env.sql(`update app.outbox set next_attempt_at = now() where id = any($1)`, [
        [first!.id, second!.id],
      ]);
      await drain(
        new OutboxWorker(createDb(pool), mail, {
          batchSize: 100,
          render: renderOutboxMail,
          logger: quiet,
        }),
      );
    } finally {
      await pool.end();
    }
    const after = await env.sql<{ status: string; last_error: string }>(
      `select status, last_error from app.outbox where id = any($1) order by id`,
      [[first!.id, second!.id]],
    );
    expect(after.map((r) => r.status)).toEqual(['dead', 'dead']);
    expect(after[0]!.last_error).toContain('PUSH_DRIVER');
  });

  it('are off unless PUSH_DRIVER is set, in the api and in the worker', () => {
    const base = {
      DATABASE_URL: 'postgres://app_user@db/x',
      ADMIN_HOST: 'admin.example.com',
      STORE_HOST: 'shop.example.com',
      BETTER_AUTH_SECRET: 'x'.repeat(32),
    };
    expect(loadConfig(base).push).toBeUndefined();
    expect(loadConfig({ ...base, PUSH_DRIVER: '' }).push).toBeUndefined();
    expect(loadConfig({ ...base, PUSH_DRIVER: 'expo' }).push).toEqual({ driver: 'expo' });
    expect(() => loadConfig({ ...base, PUSH_DRIVER: 'fcm' })).toThrow(/PUSH_DRIVER/);
    const worker = { DATABASE_URL: 'postgres://app_worker@db/x' };
    expect(loadWorkerConfig(worker).push).toBeUndefined();
    expect(loadWorkerConfig({ ...worker, PUSH_DRIVER: 'expo' }).push).toEqual({
      driver: 'expo',
      accessToken: undefined,
    });
    expect(
      loadWorkerConfig({ ...worker, PUSH_DRIVER: 'expo', EXPO_ACCESS_TOKEN: 'expo-token-1234' })
        .push,
    ).toEqual({ driver: 'expo', accessToken: 'expo-token-1234' });
  });
});

describe('the Expo client', () => {
  it('sends at most 100 messages a request and keeps the tickets in order', async () => {
    const sizes: number[] = [];
    const client = createExpoPushClient(
      { accessToken: undefined },
      {
        fetch: (async (_url: string, init: RequestInit) => {
          const batch = JSON.parse(init.body as string) as unknown[];
          sizes.push(batch.length);
          expect(init.headers).not.toHaveProperty('authorization');
          return Response.json({
            data: batch.map((_, i) =>
              i === 0
                ? { status: 'error', details: { error: 'DeviceNotRegistered' } }
                : { status: 'ok' },
            ),
          });
        }) as typeof fetch,
      },
    );
    const messages = Array.from({ length: 205 }, (_, i) => ({
      to: `ExponentPushToken[t${i}]`,
      title: 't',
      body: 'b',
      data: { orderId: 'o' },
    }));
    const tickets = await client.send(messages);
    expect(sizes).toEqual([100, 100, 5]);
    expect(tickets).toHaveLength(205);
    expect([tickets[0], tickets[1], tickets[100], tickets[200]]).toEqual([
      { ok: false, error: 'DeviceNotRegistered' },
      { ok: true },
      { ok: false, error: 'DeviceNotRegistered' },
      { ok: false, error: 'DeviceNotRegistered' },
    ]);
  });

  it('fails the whole request on an error answer, permanently only for a refusal', async () => {
    const answering = (status: number, body: unknown) =>
      createExpoPushClient(
        { accessToken: undefined },
        { fetch: (async () => Response.json(body, { status })) as typeof fetch },
      );
    const one = [{ to: 'ExponentPushToken[x]', title: 't', body: 'b', data: {} }];
    await expect(answering(400, { errors: [] }).send(one)).rejects.toMatchObject({
      name: 'PushError',
      permanent: true,
    });
    for (const status of [429, 500, 503]) {
      await expect(answering(status, { errors: [] }).send(one)).rejects.toMatchObject({
        permanent: false,
      });
    }
    await expect(answering(200, 'nonsense').send(one)).rejects.toThrow('expo');
  });
});

async function drain(worker: OutboxWorker): Promise<void> {
  while ((await worker.runOnce()) > 0);
}
