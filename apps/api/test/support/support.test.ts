/**
 * Customer support: the contact form and ticket links, staff threads with internal notes, live
 * chat by polling with its offline fallback, spam controls, product questions, the FAQ,
 * permissions, another store, account deletion and pruning of rate limit counters.
 */
import { randomUUID } from 'node:crypto';
import pg from 'pg';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { SHOPPER_SESSION_COOKIE } from '../../src/modules/customers/index.js';
import { renderOutboxMail } from '../../src/modules/notifications/index.js';
import { RateLimitPruner } from '../../src/platform/rate-limit/index.js';
import { AuthTestEnv, nextIp, type CallOptions } from '../support/auth.js';
import { api, createTeam, must, npr, simpleProduct, type Team } from '../support/catalog.js';

const env = new AuthTestEnv();
const host = 'a-support.test.example';
const hostB = 'b-support.test.example';
let a: Team;
let b: Team;
let product: { slug: string; variant: string };

beforeAll(async () => {
  await env.start('multi');
  a = await createTeam(env, 'support-a');
  b = await createTeam(env, 'support-b');
  for (const [h, team] of [
    [host, a],
    [hostB, b],
  ] as const) {
    await env.sql(
      'insert into app.tenant_domain (tenant_id, host, verified_at) values ($1, $2, now())',
      [team.owner.businessId, h],
    );
  }
  must(await api(env, a.owner, 'PATCH', '/settings', { contactEmail: 'shop@support.test' }), 200);
  const p = must(await api(env, a.owner, 'POST', '/products', simpleProduct()), 201).body;
  must(await api(env, a.owner, 'POST', `/products/${p.id}/publish`), 200);
  product = { slug: p.slug, variant: p.variants[0].id };
}, 240_000);

afterAll(async () => {
  await env.stop();
});

beforeEach(async () => {
  await env.sql('delete from app.rate_limit');
});

const store = (method: string, path: string, o: CallOptions = {}, on = host) =>
  env.call(method, `/api/v1/store${path}`, {
    host: on,
    origin: `https://${on}`,
    ip: nextIp(),
    ...o,
  });
const staff = (method: string, path: string, body?: unknown, team = a) =>
  api(env, team.staff, method, `/support${path}`, body);

let seq = 0;
const address = () => `buyer${++seq}@support.test`;

interface Made {
  id: string;
  number: number;
  token: string;
}

const send = (email: string, extra: Record<string, unknown> = {}) =>
  store('POST', '/support/tickets', {
    body: { name: 'Sita', email, subject: 'Where is it?', message: 'My parcel', ...extra },
  });

/** A guest's form message; the token is only in the mail, so that is where it is taken from. */
async function open(email: string, extra: Record<string, unknown> = {}): Promise<Made> {
  const made = must(await send(email, extra), 201).body as Omit<Made, 'token'>;
  const url = (await mails(email)).find((m) => m.url?.includes(made.id))!.url!;
  return { ...made, token: url.split('#')[1]! };
}
const link = (t: Made): CallOptions => ({ headers: { 'x-ticket-token': t.token } });
const read = (t: Made, after = 0) =>
  store('GET', `/support/tickets/${t.id}?after=${after}`, link(t));
const say = (t: Made, body: string) =>
  store('POST', `/support/tickets/${t.id}/messages`, { ...link(t), body: { body } });

const mails = (to: string) =>
  env.sql<{ kind: string; step: string; url: string | null; message: string | null }>(
    `select kind, payload->'support'->>'step' as step, payload->>'url' as url,
            payload->'support'->>'message' as message
       from app.outbox where payload->>'to' = $1 and kind like 'support-%' order by id`,
    [to],
  );

async function signIn(email: string): Promise<string> {
  must(await store('POST', '/auth/code', { body: { email } }), 202);
  const code = async (kind: string) =>
    (
      await env.sql<{ code: string }>(
        `select payload->>'code' as code from app.outbox
          where kind = $2 and payload->>'to' = $1 order by id desc limit 1`,
        [email, kind],
      )
    )[0]!.code;
  const r = must(
    await store('POST', '/auth/verify', { body: { email, code: await code('shopper-code') } }),
    200,
  );
  return r.setCookies.find((c) => c.startsWith(`${SHOPPER_SESSION_COOKIE}=`))!.split(';')[0]!;
}

describe('the contact form and its thread', () => {
  it('opens a ticket with a private link and mails nobody the shopper’s words', async () => {
    const email = address();
    const t = await open(email, { message: 'Visit my page' });
    const [received] = await mails(email);
    expect(received).toMatchObject({ kind: 'support-shopper', step: 'received', message: null });
    expect(received!.url).toBe(`https://${host}/support/tickets/${t.id}#${t.token}`);
    const rendered = renderOutboxMail('support-shopper', {
      to: email,
      url: received!.url!,
      support: { storeName: 'S', number: t.number, step: 'received' },
    });
    expect(rendered.text).not.toContain('Visit my page');
    expect((await mails('shop@support.test')).at(-1)).toMatchObject({ step: 'new' });

    const thread = must(await read(t), 200).body;
    expect(thread).toMatchObject({ status: 'open', subject: 'Where is it?' });
    expect(thread.messages).toMatchObject([{ seq: 1, author: 'shopper', body: 'Visit my page' }]);
    must(await store('GET', `/support/tickets/${t.id}`), 404);
    must(
      await store('GET', `/support/tickets/${t.id}`, link({ ...t, token: 'x'.repeat(43) })),
      404,
    );
    must(await store('GET', `/support/tickets/${t.id}`, link(t), hostB), 404);
  });

  it('keeps internal notes from the shopper and mails staff replies', async () => {
    const email = address();
    const t = await open(email);
    must(await staff('POST', `/tickets/${t.id}/messages`, { body: 'secret', internal: true }), 200);
    let thread = must(await read(t), 200).body;
    expect(thread.status).toBe('open');
    expect(JSON.stringify(thread)).not.toContain('secret');

    const answered = must(
      await staff('POST', `/tickets/${t.id}/messages`, { body: 'It left today' }),
      200,
    ).body;
    expect(answered.messages.map((m: { internal: boolean }) => m.internal)).toEqual([
      false,
      true,
      false,
    ]);
    expect(answered.status).toBe('pending');
    expect((await mails(email)).at(-1)).toMatchObject({
      step: 'replied',
      message: 'It left today',
      url: `https://${host}/support/tickets/${t.id}#${t.token}`,
    });
    // Polling: only what is new.
    thread = must(await read(t, 1), 200).body;
    expect(thread.messages).toMatchObject([{ author: 'staff', body: 'It left today' }]);

    const before = (await mails('shop@support.test')).length;
    must(await say(t, 'Thank you'), 200);
    must(await say(t, 'One more thing'), 200);
    expect((await mails('shop@support.test')).length).toBe(before + 1);
  });

  it('has priority, assignment, filters and a status that closes the thread', async () => {
    const email = address();
    const t = await open(email);
    must(await staff('PATCH', `/tickets/${t.id}`, { assigneeUserId: b.staff.userId }), 422);
    const updated = must(
      await staff('PATCH', `/tickets/${t.id}`, {
        priority: 'urgent',
        assigneeUserId: a.manager.userId,
      }),
      200,
    ).body;
    expect(updated).toMatchObject({ priority: 'urgent', assigneeUserId: a.manager.userId });
    expect((await mails('manager@support-a.test')).at(-1)).toMatchObject({ step: 'assigned' });
    const list = must(await staff('GET', '/tickets?priority=urgent&status=open'), 200).body.data;
    expect(list.map((x: { id: string }) => x.id)).toEqual([t.id]);
    expect(
      must(await api(env, a.manager, 'GET', '/support/tickets?assignee=me'), 200).body.data,
    ).toHaveLength(1);
    const people = must(await staff('GET', '/assignees'), 200).body.items;
    expect(people.length).toBe(4);

    must(await staff('PATCH', `/tickets/${t.id}`, { status: 'resolved' }), 200);
    expect((await mails(email)).at(-1)).toMatchObject({ step: 'resolved' });
    expect(must(await say(t, 'Not solved'), 200).body.status).toBe('open');
    must(await staff('PATCH', `/tickets/${t.id}`, { status: 'closed' }), 200);
    must(await say(t, 'Hello?'), 409);
  });

  it('links an order only when it is the sender’s own', async () => {
    const zone = must(
      await api(env, a.owner, 'POST', '/shipping-zones', {
        name: 'All',
        regions: [],
        rates: [{ name: 'Standard', amount: npr(100) }],
      }),
      201,
    ).body;
    must(
      await api(env, a.owner, 'POST', `/inventory/variants/${product.variant}/adjustments`, {
        delta: 5,
        reason: 'received',
      }),
      201,
    );
    const ip = nextIp();
    const added = must(
      await store('POST', '/cart/items', {
        ip,
        body: { variantId: product.variant, quantity: 1 },
      }),
      201,
    );
    const buyer = address();
    const placed = must(
      await store('POST', '/checkout', {
        ip,
        cookie: added.setCookies.find((c) => c.startsWith('__Host-store_cart='))!.split(';')[0]!,
        headers: { 'idempotency-key': randomUUID() },
        body: {
          email: buyer,
          name: 'Sita Sharma',
          phone: '9800000002',
          province: 'Bagmati',
          district: 'Kathmandu',
          municipality: 'Kathmandu',
          street: 'Ward 4',
          rateId: zone.rates[0].id,
          paymentMethod: 'cod',
        },
      }),
      201,
    ).body;
    const [order] = await env.sql<{ number: number }>(
      'select number from app."order" where id = $1',
      [placed.orderId],
    );
    const sent = must(await send(buyer, { orderNumber: order!.number }), 201).body;
    const unmatched = must(await send(address(), { orderNumber: order!.number }), 201).body;
    // Matched or not, the answer is the same, and neither hands out the link.
    expect(Object.keys(sent).sort()).toEqual(['id', 'number', 'verified']);
    expect(Object.keys(unmatched).sort()).toEqual(['id', 'number', 'verified']);
    const mine = await open(buyer, { orderNumber: order!.number });
    // A link holder is not told which address placed which order; staff are warned.
    expect(must(await read(mine), 200).body.orderNumber).toBeNull();
    expect(must(await say(mine, 'Any news?'), 200).body.orderNumber).toBeNull();
    expect(must(await staff('GET', `/tickets/${mine.id}`), 200).body).toMatchObject({
      orderNumber: order!.number,
      senderVerified: false,
    });
    const cookie = await signIn(buyer);
    expect(
      must(await store('GET', `/support/tickets/${mine.id}`, { cookie }), 200).body.orderNumber,
    ).toBe(order!.number);
    const own = must(
      await store('POST', '/support/tickets', {
        cookie,
        body: { name: 'Sita', message: 'Signed in' },
      }),
      201,
    ).body;
    expect(own.token).toEqual(expect.any(String));
    expect(must(await staff('GET', `/tickets/${own.id}`), 200).body.senderVerified).toBe(true);
    const other = await open(address(), { orderNumber: order!.number });
    expect(must(await read(other), 200).body.orderNumber).toBeNull();
    const seen = must(await staff('GET', `/tickets/${other.id}`), 200).body;
    expect(seen.messages.at(-1)).toMatchObject({ author: 'system', internal: true });
    must(await staff('PATCH', `/tickets/${other.id}`, { orderNumber: 999_999 }), 422);
    expect(
      must(await staff('PATCH', `/tickets/${other.id}`, { orderNumber: order!.number }), 200).body
        .orderId,
    ).toBe(placed.orderId);
  });
});

describe('spam controls', () => {
  const count = async () =>
    (await env.sql<{ n: number }>('select count(*)::int as n from app.support_ticket'))[0]!.n;

  it('drops a filled honeypot, refuses link spam and a missing address', async () => {
    const before = await count();
    const dropped = must(
      await store('POST', '/support/tickets', {
        body: { name: 'Bot', email: 'bot@x.test', message: 'hi', website: 'http://spam' },
      }),
      201,
    );
    expect(Object.keys(dropped.body as object).sort()).toEqual(['id', 'number', 'verified']);
    expect(await count()).toBe(before);
    const links = Array.from({ length: 6 }, (_, i) => `http://spam${i}.test`).join(' ');
    must(
      await store('POST', '/support/tickets', {
        body: { name: 'Bot', email: 'bot@x.test', message: links },
      }),
      422,
    );
    must(await store('POST', '/support/tickets', { body: { name: 'N', message: 'hi' } }), 422);
    must(
      await store('POST', '/support/tickets', {
        origin: 'https://evil.example',
        body: { name: 'N', email: 'n@x.test', message: 'hi' },
      }),
      403,
    );
  });

  it('limits one address and one caller', async () => {
    const ip = nextIp();
    const email = address();
    const send = () =>
      store('POST', '/support/tickets', { ip, body: { name: 'N', email, message: 'hi' } });
    for (let i = 0; i < 5; i += 1) must(await send(), 201);
    expect(must(await send(), 429).headers['retry-after']).toBeDefined();
    await env.sql('delete from app.rate_limit');
    for (let i = 0; i < 5; i += 1) must(await send(), 201);
    await env.sql('delete from app.rate_limit');
    // Ten are open now.
    expect(must(await send(), 409).body.code).toBe('TOO_MANY_OPEN_TICKETS');
  });
});

/** The code mailed for a guest chat. */
const codeOf = async (to: string) =>
  (
    await env.sql<{ code: string }>(
      `select payload->'support'->>'message' as code from app.outbox
        where payload->>'to' = $1 and payload->'support'->>'step' = 'verify' order by id desc limit 1`,
      [to],
    )
  )[0]!.code;
const confirm = async (t: Made, to: string) =>
  must(
    await store('POST', `/support/tickets/${t.id}/verify`, {
      ...link(t),
      body: { code: await codeOf(to) },
    }),
    200,
  );

describe('live chat', () => {
  const chat = () =>
    store('POST', '/support/tickets', {
      body: { channel: 'chat', name: 'N', email: 'chat@support.test', message: 'Anyone?' },
    });

  it('is off until switched on, offline without staff, and falls back to the form', async () => {
    expect(must(await store('GET', '/support/status'), 200).body).toEqual({ chat: 'off' });
    must(await chat(), 409);
    must(await staff('PUT', '/settings', { chatEnabled: true }), 403);
    must(await api(env, a.owner, 'PUT', '/support/settings', { chatEnabled: true }), 200);
    expect(must(await store('GET', '/support/status'), 200).body).toEqual({ chat: 'offline' });
    expect(must(await chat(), 409).body.code).toBe('CHAT_OFFLINE');
    await open('chat@support.test');

    must(await staff('POST', '/presence'), 204);
    expect(must(await store('GET', '/support/status'), 200).body).toEqual({ chat: 'online' });
    expect(must(await store('GET', '/support/status', {}, hostB), 200).body).toEqual({
      chat: 'off',
    });
    await env.sql(`update app.support_presence set seen_at = now() - interval '2 minutes'`);
    expect(must(await store('GET', '/support/status'), 200).body.chat).toBe('offline');
    must(await staff('POST', '/presence'), 204);
    must(await staff('DELETE', '/presence'), 204);
    expect(must(await store('GET', '/support/status'), 200).body.chat).toBe('offline');
  });

  it('mails a reply only once the shopper has stopped reading', async () => {
    must(await api(env, a.owner, 'PUT', '/support/settings', { chatEnabled: true }), 200);
    must(await staff('POST', '/presence'), 204);
    const t = must(await chat(), 201).body as Made;
    // The caller holds a chat's token, so staff are told the address is unproven.
    expect(must(await staff('GET', `/tickets/${t.id}`), 200).body.senderVerified).toBe(false);
    expect(must(await read(t), 200).body.orderNumber).toBeNull();
    must(await staff('POST', `/tickets/${t.id}/verify`), 404);
    await confirm(t, 'chat@support.test');
    const before = (await mails('chat@support.test')).length;
    must(await staff('POST', `/tickets/${t.id}/messages`, { body: 'Yes, hello' }), 200);
    expect(await mails('chat@support.test')).toHaveLength(before);
    expect(must(await read(t, 1), 200).body.messages).toMatchObject([{ body: 'Yes, hello' }]);
    await env.sql(
      `update app.support_ticket set shopper_seen_at = now() - interval '5 minutes' where id = $1`,
      [t.id],
    );
    must(await staff('POST', `/tickets/${t.id}/messages`, { body: 'Still there?' }), 200);
    expect((await mails('chat@support.test')).at(-1)).toMatchObject({ message: 'Still there?' });
  });
});

describe('guest chat address proof', () => {
  const guest = 'victim@support.test';
  beforeAll(async () => {
    must(await api(env, a.owner, 'PUT', '/support/settings', { chatEnabled: true }), 200);
    must(await staff('POST', '/presence'), 204);
  });
  const start = async (email: string) =>
    must(
      await store('POST', '/support/tickets', {
        body: { channel: 'chat', name: 'Mallory', email, message: 'hi' },
      }),
      201,
    ).body as Made & { verified: boolean };

  it('holds staff replies and the account list back until the emailed code is sent', async () => {
    const t = await start(guest);
    expect(t.verified).toBe(false);
    expect((await mails(guest)).at(-1)).toMatchObject({ kind: 'support-shopper', step: 'verify' });
    must(await staff('POST', `/tickets/${t.id}/messages`, { body: 'Your parcel is late' }), 200);
    // No reply is read, and none is mailed, while the address is unproven.
    const held = must(await read(t), 200).body;
    expect(held.verified).toBe(false);
    expect(held.messages.map((m: { author: string }) => m.author)).toEqual(['shopper']);
    expect((await mails(guest)).filter((m) => m.step === 'replied')).toHaveLength(0);
    // The real owner of the address signs in: the unproven chat is not on their account.
    const cookie = await signIn(guest);
    expect(must(await store('GET', '/me/tickets', { cookie }), 200).body.items).toEqual([]);
    must(await store('GET', `/support/tickets/${t.id}`, { cookie }), 404);

    const wrong = await store('POST', `/support/tickets/${t.id}/verify`, {
      ...link(t),
      body: { code: '000000' === (await codeOf(guest)) ? '111111' : '000000' },
    });
    expect(must(wrong, 422).body.code).toBe('CODE_INVALID');
    must(await store('POST', `/support/tickets/${t.id}/verify`, { body: { code: '123456' } }), 404);
    const done = await confirm(t, guest);
    expect(done.body.verified).toBe(true);
    expect(done.body.messages.map((m: { author: string }) => m.author)).toEqual([
      'shopper',
      'staff',
    ]);
    expect(must(await store('GET', '/me/tickets', { cookie }), 200).body.items).toHaveLength(1);
    expect(must(await staff('GET', `/tickets/${t.id}`), 200).body.senderVerified).toBe(true);
  });

  it('ends a code after five wrong tries and a resend gives a new one', async () => {
    const t = await start('five@support.test');
    const good = await codeOf('five@support.test');
    const bad = good === '999999' ? '999998' : '999999';
    for (let i = 0; i < 5; i += 1) {
      must(
        await store('POST', `/support/tickets/${t.id}/verify`, { ...link(t), body: { code: bad } }),
        422,
      );
    }
    must(
      await store('POST', `/support/tickets/${t.id}/verify`, { ...link(t), body: { code: good } }),
      422,
    );
    must(await store('POST', `/support/tickets/${t.id}/verify/resend`, link(t)), 204);
    expect((await confirm(t, 'five@support.test')).body.verified).toBe(true);
  });

  it('does not accept a code for a chat of another store', async () => {
    const t = await start('cross@support.test');
    const r = await store(
      'POST',
      `/support/tickets/${t.id}/verify`,
      { ...link(t), body: { code: await codeOf('cross@support.test') } },
      hostB,
    );
    must(r, 404);
  });

  it('keeps a signed-in shopper’s chat verified at once', async () => {
    const cookie = await signIn('member@support.test');
    const r = must(
      await store('POST', '/support/tickets', {
        cookie,
        body: { channel: 'chat', name: 'M', message: 'hello' },
      }),
      201,
    ).body;
    expect(r.verified).toBe(true);
  });
});

describe('product questions and the FAQ', () => {
  it('shows a question only once it is answered and published', async () => {
    const cookie = await signIn('asker@support.test');
    const ask = (o: CallOptions = {}) =>
      store('POST', `/me/questions/${product.slug}`, {
        cookie,
        body: { authorName: 'Sita', body: 'Does it shrink?' },
        ...o,
      });
    must(await store('POST', `/me/questions/${product.slug}`, { body: {} }), 401);
    must(await ask(), 204);
    const shown = async (on = host) => store('GET', `/support/questions/${product.slug}`, {}, on);
    expect(must(await shown(), 200).body.items).toEqual([]);
    must(await shown(hostB), 404);

    const [q] = must(await staff('GET', '/questions?status=pending'), 200).body.data;
    must(await staff('PATCH', `/questions/${q.id}`, { status: 'published' }), 422);
    must(await staff('PATCH', `/questions/${q.id}`, { status: 'published' }, b), 404);
    must(await staff('PATCH', `/questions/${q.id}`, { answer: 'No', status: 'published' }), 200);
    expect(must(await shown(), 200).body.items).toMatchObject([{ answer: 'No' }]);
    must(await staff('PATCH', `/questions/${q.id}`, { status: 'rejected' }), 200);
    expect(must(await shown(), 200).body.items).toEqual([]);
    for (let i = 0; i < 3; i += 1) must(await ask(), 204);
    must(await ask(), 409);
    must(await staff('DELETE', `/questions/${q.id}`), 204);
  });

  it('serves published FAQ entries in order and lets only settings:manage edit', async () => {
    const entry = { question: 'Do you deliver?', answer: 'Yes', position: 2, published: true };
    must(await staff('POST', '/faq', entry), 403);
    const made = must(await api(env, a.owner, 'POST', '/support/faq', entry), 201).body;
    must(await api(env, a.owner, 'POST', '/support/faq', { ...entry, position: 1 }), 201);
    must(await api(env, a.owner, 'POST', '/support/faq', { ...entry, published: false }), 201);
    const items = must(await store('GET', '/support/faq'), 200).body.items;
    expect(items.map((i: { position: number }) => i.position)).toEqual([1, 2]);
    expect(must(await store('GET', '/support/faq', {}, hostB), 200).body.items).toEqual([]);
    must(await api(env, b.owner, 'DELETE', `/support/faq/${made.id}`), 404);
    must(
      await api(env, a.owner, 'PUT', `/support/faq/${made.id}`, { ...entry, answer: 'Sure' }),
      200,
    );
    must(await api(env, a.owner, 'DELETE', `/support/faq/${made.id}`), 204);
  });
});

describe('another store and account deletion', () => {
  it('keeps one store’s tickets from another', async () => {
    const t = await open(address());
    must(await staff('GET', `/tickets/${t.id}`, undefined, b), 404);
    must(await staff('PATCH', `/tickets/${t.id}`, { status: 'closed' }, b), 404);
    must(await staff('POST', `/tickets/${t.id}/messages`, { body: 'x' }, b), 404);
    expect(must(await staff('GET', '/tickets', undefined, b), 200).body.data).toEqual([]);
  });

  it('erases a ticket staff linked to the account’s order from another address', async () => {
    const email = address();
    const cookie = await signIn(email);
    const [order] = await env.sql<{ id: string; number: number }>(
      `update app."order" set customer_id = c.id, email = c.email, status = 'cancelled'
         from app.customer c
        where c.email = $1 and app."order".tenant_id = c.tenant_id
          and app."order".id =
            (select o.id from app."order" o where o.tenant_id = c.tenant_id limit 1)
        returning app."order".id, app."order".number`,
      [email],
    );
    const linked = await open(address());
    const unrelated = await open(address());
    must(await staff('PATCH', `/tickets/${linked.id}`, { orderNumber: order!.number }), 200);

    must(await store('POST', '/me/deletion/code', { cookie }), 202);
    const [row] = await env.sql<{ code: string }>(
      `select payload->>'code' as code from app.outbox
        where kind = 'shopper-delete-code' and payload->>'to' = $1 order by id desc limit 1`,
      [email],
    );
    must(await store('POST', '/me/deletion', { cookie, body: { code: row!.code } }), 204);
    const left = await env.sql<{ id: string }>(
      'select id from app.support_ticket where id = any($1::uuid[])',
      [[linked.id, unrelated.id]],
    );
    expect(left).toEqual([{ id: unrelated.id }]);
  });

  it('lists a shopper’s tickets and erases them with the account', async () => {
    const email = address();
    const guest = await open(email);
    const cookie = await signIn(email);
    const own = must(
      await store('POST', '/support/tickets', {
        cookie,
        // Another address in the form is not used.
        body: { name: 'N', email: 'someone@else.test', message: 'Signed in' },
      }),
      201,
    ).body as Made;
    const mine = must(await store('GET', '/me/tickets', { cookie }), 200).body.items;
    expect(mine.map((x: { id: string }) => x.id).sort()).toEqual([guest.id, own.id].sort());
    must(await store('GET', `/support/tickets/${own.id}`, { cookie }), 200);
    const stranger = await signIn(address());
    must(await store('GET', `/support/tickets/${own.id}`, { cookie: stranger }), 404);
    must(
      await store('POST', `/me/questions/${product.slug}`, {
        cookie,
        body: { authorName: 'N', body: 'Mine?' },
      }),
      204,
    );

    must(await store('POST', '/me/deletion/code', { cookie }), 202);
    const [row] = await env.sql<{ code: string }>(
      `select payload->>'code' as code from app.outbox
        where kind = 'shopper-delete-code' and payload->>'to' = $1 order by id desc limit 1`,
      [email],
    );
    must(await store('POST', '/me/deletion', { cookie, body: { code: row!.code } }), 204);
    const left = await env.sql(
      `select 1 from app.support_ticket where id = any($1::uuid[])
       union all select 1 from app.support_message where ticket_id = any($1::uuid[])
       union all select 1 from app.product_question where body = 'Mine?'`,
      [[guest.id, own.id]],
    );
    expect(left).toEqual([]);
  });
});

describe('rate limit counters', () => {
  it('are removed by the worker once expired', async () => {
    const insert = (key: string, at: number) =>
      env.sql(
        'insert into app.rate_limit (id, key, count, last_request) values (gen_random_uuid(), $1, 1, $2)',
        [key, at],
      );
    await insert('old', Date.now() - 3 * 86_400_000);
    await insert('fresh', Date.now());
    const pool = new pg.Pool({ connectionString: env.workerUrl, max: 1 });
    try {
      await new RateLimitPruner(pool).runOnce();
    } finally {
      await pool.end();
    }
    expect(await env.sql('select key from app.rate_limit order by key')).toEqual([
      { key: 'fresh' },
    ]);
  });
});
