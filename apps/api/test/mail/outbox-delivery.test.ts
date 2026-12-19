import { randomBytes } from 'node:crypto';
import { Logger } from '@nestjs/common';
import {
  createDb,
  createTenantDb,
  enqueueOutbox,
  uuidv7,
  type Db,
  type OrderMail,
  type OrderMailKind,
} from '@storeforge/db';
import pg from 'pg';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { renderOutboxMail } from '../../src/modules/notifications/index.js';
import { OutboxAuthMailer } from '../../src/platform/auth/index.js';
import { JsonLogger } from '../../src/platform/logging/index.js';
import {
  OutboxWorker,
  createSmtpTransport,
  type MailTransport,
  type OutboxWorkerOptions,
} from '../../src/platform/mail/index.js';
import { createMigratedTestDatabase, type MigratedTestDatabase } from '../support/database.js';
import { FakeSmtpServer, type FakeSmtpOptions } from '../support/fake-smtp.js';

// The api enqueues as app_user, the worker delivers as app_worker, to a fake SMTP server on
// 127.0.0.1. No mail leaves this machine.

// Far ahead of the real clock, so mail the api queued just now is due.
const T0 = new Date('2099-01-01T10:00:00.000Z');
const TOKEN = 'verification-token-0123456789abcdef';
const VERIFY_URL = `https://admin.test/api/v1/auth/verify-email?token=${TOKEN}&callbackURL=%2F`;

let db: MigratedTestDatabase;
let userPool: pg.Pool;
let workerPool: pg.Pool;
let workerDb: Db;
let mailer: OutboxAuthMailer;
let tenantA: string;
let tenantB: string;
let server: FakeSmtpServer | undefined;
let transport: MailTransport | undefined;
let now: Date;
let logLines: string[];

const sql = async (text: string, values: unknown[] = []) => {
  const client = new pg.Client({ connectionString: db.superuserUrl });
  await client.connect();
  try {
    return (await client.query(text, values)).rows;
  } finally {
    await client.end();
  }
};

beforeAll(async () => {
  // The api's own 'mail queued' lines; the worker's lines are captured below.
  Logger.overrideLogger(false);
  db = await createMigratedTestDatabase();
  tenantA = uuidv7();
  tenantB = uuidv7();
  await sql(
    `INSERT INTO app.organization (id, name, slug) VALUES ($1, 'Shop A', 'shop-a'), ($2, 'Shop B', 'shop-b')`,
    [tenantA, tenantB],
  );
  userPool = new pg.Pool({ connectionString: db.appUserUrl, max: 2 });
  workerPool = new pg.Pool({ connectionString: db.appWorkerUrl, max: 2 });
  workerDb = createDb(workerPool);
  mailer = new OutboxAuthMailer(userPool);
});

afterAll(async () => {
  await userPool?.end();
  await workerPool?.end();
  await db?.drop();
});

beforeEach(async () => {
  await sql('DELETE FROM app.outbox');
  now = T0;
  logLines = [];
});

afterEach(async () => {
  transport?.close();
  transport = undefined;
  await server?.stop();
  server = undefined;
});

async function smtp(options: FakeSmtpOptions = {}): Promise<FakeSmtpServer> {
  server = new FakeSmtpServer(options);
  const port = await server.start();
  transport = createSmtpTransport({
    host: '127.0.0.1',
    port,
    auth: undefined,
    from: 'Storeforge <no-reply@storeforge.test>',
    requireTls: false,
  });
  return server;
}

function worker(options: OutboxWorkerOptions = {}, using: MailTransport = transport!) {
  return new OutboxWorker(workerDb, using, {
    now: () => now,
    random: () => 1,
    retry: { maxAttempts: 3, baseDelayMs: 1_000, maxDelayMs: 60_000 },
    logger: new JsonLogger({ write: (line) => logLines.push(line) }),
    ...options,
  });
}

const rows = () =>
  sql(
    'SELECT kind, tenant_id, status, attempts, payload, last_error, next_attempt_at FROM app.outbox ORDER BY created_at, id',
  );

function expectNoSecretsLogged(...secrets: string[]) {
  const all = logLines.join('\n');
  for (const secret of secrets) expect(all).not.toContain(secret);
}

describe('auth mail through the outbox', () => {
  it('queues platform and tenant mail as app_user, and the worker delivers both', async () => {
    const fake = await smtp();
    await mailer.send({ kind: 'verify-email', to: 'erin@shop.test', url: VERIFY_URL });
    await mailer.send({
      kind: 'invitation',
      to: 'dave@shop.test',
      url: `https://admin.test/accept-invitation/${uuidv7()}`,
      businessName: 'Shop A',
      tenantId: tenantA,
    });
    expect(await rows()).toMatchObject([
      { kind: 'verify-email', tenant_id: null, status: 'pending' },
      { kind: 'invitation', tenant_id: tenantA, status: 'pending' },
    ]);

    expect(await worker().runOnce()).toBe(2);

    expect(fake.received.map((m) => m.to[0]).sort()).toEqual(['dave@shop.test', 'erin@shop.test']);
    const verify = fake.received.find((m) => m.to[0] === 'erin@shop.test')!;
    expect(FakeSmtpServer.textOf(verify)).toContain(VERIFY_URL);
    const invite = fake.received.find((m) => m.to[0] === 'dave@shop.test')!;
    expect(FakeSmtpServer.headerOf(invite, 'Subject')).toBe('You are invited to join Shop A');

    // Sent rows keep no address and no link.
    expect(await rows()).toMatchObject([
      { status: 'sent', attempts: 1, payload: null, last_error: null },
      { status: 'sent', attempts: 1, payload: null, last_error: null },
    ]);
    expect(logLines.filter((l) => l.includes('"mail sent"'))).toHaveLength(2);
    expectNoSecretsLogged('erin@shop.test', 'dave@shop.test', TOKEN, 'accept-invitation');
  });

  it('refuses an invitation that names no business', async () => {
    await expect(
      mailer.send({ kind: 'invitation', to: 'x@shop.test', url: 'https://admin.test/i/1' }),
    ).rejects.toThrow(/tenantId/);
    expect(await rows()).toEqual([]);
  });

  it('retries a temporary failure after the backoff delay', async () => {
    const fake = await smtp({ failDataTimes: 1 });
    await mailer.send({ kind: 'reset-password', to: 'erin@shop.test', url: VERIFY_URL });
    const w = worker();

    await w.runOnce();
    const [failed] = await rows();
    expect(failed).toMatchObject({ status: 'pending', attempts: 1 });
    expect(failed!.last_error).toMatch(/451/);
    expect(failed!.next_attempt_at).toEqual(new Date(T0.getTime() + 1_000));

    now = new Date(T0.getTime() + 999);
    expect(await w.runOnce()).toBe(0);
    now = new Date(T0.getTime() + 1_000);
    expect(await w.runOnce()).toBe(1);
    expect(await rows()).toMatchObject([{ status: 'sent', attempts: 2, payload: null }]);
    expect(fake.received).toHaveLength(1);
    expectNoSecretsLogged('erin@shop.test', TOKEN);
  });

  it('gives up after the last attempt and records the error', async () => {
    await smtp({ failDataTimes: 99 });
    await mailer.send({ kind: 'verify-email', to: 'erin@shop.test', url: VERIFY_URL });
    const w = worker();
    for (let i = 0; i < 3; i += 1) {
      now = new Date(T0.getTime() + i * 60_000);
      expect(await w.runOnce()).toBe(1);
    }
    now = new Date(T0.getTime() + 10 * 60_000);
    expect(await w.runOnce()).toBe(0);
    const [dead] = await rows();
    expect(dead).toMatchObject({ status: 'dead', attempts: 3, payload: null });
    expect(dead!.last_error).toMatch(/451/);
    expect(logLines.some((l) => l.includes('"mail given up"'))).toBe(true);
  });

  it('gives up at once when the server refuses the recipient, without logging the address', async () => {
    await smtp({ rejectRecipients: ['gone@shop.test'] });
    await mailer.send({ kind: 'verify-email', to: 'gone@shop.test', url: VERIFY_URL });
    await worker().runOnce();
    const [dead] = await rows();
    expect(dead).toMatchObject({ status: 'dead', attempts: 1, payload: null });
    expect(dead!.last_error).toMatch(/550/);
    expect(dead!.last_error).not.toContain('gone@shop.test');
    expectNoSecretsLogged('gone@shop.test', TOKEN);
  });

  it('delivers several tenants in one round without setting a tenant', async () => {
    const fake = await smtp();
    for (const [tenantId, to] of [
      [tenantA, 'a@shop.test'],
      [tenantB, 'b@shop.test'],
    ] as const) {
      await mailer.send({
        kind: 'invitation',
        to,
        url: `https://admin.test/accept-invitation/${uuidv7()}`,
        businessName: 'Shop',
        tenantId,
      });
    }
    await worker().runOnce();
    expect(fake.received.map((m) => m.to[0]).sort()).toEqual(['a@shop.test', 'b@shop.test']);
  });
});

// Made at test time, like checkout makes the real one, so no token-shaped value is committed.
const ORDER_TOKEN = randomBytes(32).toString('base64url');
const STATUS_URL = `https://shop-a.test/orders/${uuidv7()}#${ORDER_TOKEN}`;
const orderMail = (over: Partial<OrderMail> = {}): OrderMail => ({
  storeName: 'Shop A',
  storeEmail: 'hello@shop-a.test',
  storePhone: null,
  number: 1042,
  name: 'Sita Sharma',
  currency: 'NPR',
  lines: [{ title: 'Pashmina shawl', variant: 'Red', quantity: 2, lineTotal: 500_000 }],
  subtotal: 500_000,
  discountCode: null,
  discountAmount: 0,
  deliveryRateName: 'Valley',
  deliveryAmount: 10_000,
  total: 510_000,
  paymentMethod: 'cod',
  paymentStatus: 'pending',
  paymentInstructions: null,
  courier: null,
  trackingNumber: null,
  ...over,
});
const enqueueOrderMail = (kind: OrderMailKind, url?: string) =>
  createTenantDb(userPool).run({ tenantId: tenantA }, (tx) =>
    enqueueOutbox(
      tx,
      {
        kind,
        tenantId: tenantA,
        payload: { to: 'sita@buyer.test', ...(url ? { url } : {}), order: orderMail() },
      },
      now,
    ),
  );

describe('order mail through the outbox (task 26)', () => {
  it('becomes one mail to the shopper, with the order and its status link', async () => {
    const fake = await smtp();
    await enqueueOrderMail('order-placed', STATUS_URL);

    expect(await worker({ render: renderOutboxMail }).runOnce()).toBe(1);

    expect(fake.received).toHaveLength(1);
    const [mail] = fake.received;
    expect(mail!.to).toEqual(['sita@buyer.test']);
    expect(FakeSmtpServer.headerOf(mail!, 'Subject')).toBe('Order #1042 received | Shop A');
    const text = FakeSmtpServer.textOf(mail!).replace(/\r\n/g, '\n');
    expect(text).toContain('Hi Sita Sharma,');
    expect(text).toContain('- Pashmina shawl (Red) x 2: Rs 5,000');
    expect(text).toContain('Total: Rs 5,100');
    expect(text).toContain('Pay Rs 5,100 to the rider');
    expect(text).toContain(STATUS_URL);
    expect(text).toContain('Contact Shop A at hello@shop-a.test.');
    expect(await rows()).toMatchObject([{ status: 'sent', attempts: 1, payload: null }]);
    expectNoSecretsLogged('sita@buyer.test', ORDER_TOKEN, 'Sita Sharma');
  });

  it('gives a row up at once when nothing can render it, without sending', async () => {
    const fake = await smtp();
    await enqueueOrderMail('order-confirmed');
    // The platform renderer alone knows no order mail.
    await worker().runOnce();
    expect(fake.received).toHaveLength(0);
    const [dead] = await rows();
    expect(dead).toMatchObject({ status: 'dead', attempts: 1, payload: null });
    expect(dead!.last_error).toMatch(/no template for mail kind order-confirmed/);
    expect(logLines.some((l) => l.includes('"mail could not be rendered; given up"'))).toBe(true);
  });

  it('keeps the status link token out of the error and the logs when sending fails', async () => {
    await smtp({ rejectRecipients: ['sita@buyer.test'] });
    await enqueueOrderMail('order-placed', STATUS_URL);
    await worker({ render: renderOutboxMail }).runOnce();
    const [dead] = await rows();
    expect(dead).toMatchObject({ status: 'dead', payload: null });
    expect(dead!.last_error).not.toContain('sita@buyer.test');
    expectNoSecretsLogged('sita@buyer.test', ORDER_TOKEN);
  });
});

describe('worker lifecycle', () => {
  it('polls until stopped, then stops promptly while idle', async () => {
    const fake = await smtp();
    const w = worker({ pollIntervalMs: 20, now: () => new Date() });
    w.start();
    await mailer.send({ kind: 'verify-email', to: 'erin@shop.test', url: VERIFY_URL });
    for (let i = 0; i < 100 && fake.received.length === 0; i += 1) {
      await new Promise((r) => setTimeout(r, 20));
    }
    expect(fake.received).toHaveLength(1);
    const started = Date.now();
    await w.stop();
    expect(Date.now() - started).toBeLessThan(1_000);
  });

  it('finishes the mail being sent and hands the rest of its batch back', async () => {
    const fake = await smtp();
    for (const to of ['1@shop.test', '2@shop.test', '3@shop.test']) {
      await mailer.send({ kind: 'verify-email', to, url: VERIFY_URL });
    }
    let stopping: Promise<void> | undefined;
    const stopDuringFirstSend: MailTransport = {
      send: async (message) => {
        stopping ??= w.stop();
        await transport!.send(message);
      },
      close: () => undefined,
    };
    const w = worker({ batchSize: 3 }, stopDuringFirstSend);
    expect(await w.runOnce()).toBe(3);
    await stopping;
    expect(fake.received).toHaveLength(1);
    const statuses = (await rows()).map((r) => `${r.status}:${r.attempts}`).sort();
    expect(statuses).toEqual(['pending:0', 'pending:0', 'sent:1']);
  });

  it('keeps running when a round fails, and logs no connection secret', async () => {
    await smtp();
    const broken = new pg.Pool({
      connectionString: db.appWorkerUrl.replace(/:[^:@/]+@/, ':wrong-password@'),
      max: 1,
    });
    broken.on('error', () => undefined);
    const w = new OutboxWorker(createDb(broken), transport!, {
      pollIntervalMs: 10,
      logger: new JsonLogger({ write: (line) => logLines.push(line) }),
    });
    w.start();
    for (let i = 0; i < 100 && logLines.length < 2; i += 1) {
      await new Promise((r) => setTimeout(r, 20));
    }
    await w.stop();
    await broken.end();
    expect(logLines.filter((l) => l.includes('"outbox round failed"')).length).toBeGreaterThan(1);
    expectNoSecretsLogged('wrong-password');
  });
});
