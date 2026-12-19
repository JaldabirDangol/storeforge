import 'reflect-metadata';
import {
  Body,
  type CanActivate,
  Controller,
  type ExecutionContext,
  Injectable,
  Param,
  Post,
  UseGuards,
} from '@nestjs/common';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { Test } from '@nestjs/testing';
import { ProblemDetails } from '@storeforge/contracts';
import { uuidv7 } from '@storeforge/db';
import type { Request } from 'express';
import pg from 'pg';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { z } from 'zod';
import { AppModule } from '../src/app.module.js';
import { Public } from '../src/platform/auth/decorators.js';
import { configureApp, setRequestTenant } from '../src/platform/http/index.js';
import {
  CLOCK,
  Idempotent,
  canonicalJson,
  hashIdempotentRequest,
} from '../src/platform/idempotency/index.js';
import { testConfig } from './support/config.js';
import { createMigratedTestDatabase, type MigratedTestDatabase } from './support/database.js';

/** Stands in for the tenancy layer: the tenant comes from a test header. */
@Injectable()
class TestTenantGuard implements CanActivate {
  canActivate(context: ExecutionContext): boolean {
    const req = context.switchToHttp().getRequest<Request>();
    const tenant = req.headers['x-test-tenant'];
    if (typeof tenant === 'string') setRequestTenant(req, tenant);
    return true;
  }
}

const OrderBody = z.object({ items: z.array(z.object({ sku: z.string(), quantity: z.number() })) });

const calls = { orders: 0, refunds: 0, failures: 0 };
let gate: Promise<void> | undefined;

@UseGuards(TestTenantGuard)
/** Test-only routes, public: they exercise the platform layer without a staff session. */
@Public()
@Controller('__test/idem')
class IdempotentTestController {
  @Post('orders')
  @Idempotent()
  async order(@Body({ schema: OrderBody }) body: z.infer<typeof OrderBody>) {
    calls.orders += 1;
    if (gate) await gate;
    return { orderNumber: 1000 + calls.orders, lines: body.items.length, zeta: 'z', alpha: 'a' };
  }

  @Post('orders/:id/refund')
  @Idempotent()
  refund(@Param('id') id: string) {
    calls.refunds += 1;
    return { refunded: id };
  }

  @Post('flaky')
  @Idempotent()
  flaky() {
    calls.failures += 1;
    if (calls.failures === 1) throw new Error('database went away');
    return { ok: true };
  }

  @Post('plain')
  plain() {
    return { ok: true };
  }
}

const clock = { now: () => new Date() };
let db: MigratedTestDatabase;
let app: NestExpressApplication;
const tenants = { a: uuidv7(), b: uuidv7() };
const http = () => request(app.getHttpServer());
const body = { items: [{ sku: 'TEA-1', quantity: 2 }] };
let n = 0;
const freshKey = () => `test-key-${Date.now()}-${(n += 1)}`;

const order = (key: string | undefined, sent: unknown = body, tenant = tenants.a) => {
  const req = http().post('/api/v1/__test/idem/orders').set('X-Test-Tenant', tenant);
  if (key !== undefined) req.set('Idempotency-Key', key);
  return req.send(sent as object);
};

function expectProblem(res: request.Response, status: number, code: string): ProblemDetails {
  expect(res.status).toBe(status);
  const problem = ProblemDetails.parse(res.body);
  expect(problem.code).toBe(code);
  return problem;
}

beforeAll(async () => {
  db = await createMigratedTestDatabase();
  const client = new pg.Client({ connectionString: db.superuserUrl });
  await client.connect();
  try {
    await client.query(
      'INSERT INTO app.organization (id, name, slug) VALUES ($1, $2, $3), ($4, $5, $6)',
      [tenants.a, 'Store A', `a-${tenants.a}`, tenants.b, 'Store B', `b-${tenants.b}`],
    );
  } finally {
    await client.end();
  }
  const config = testConfig({ databaseUrl: db.appUserUrl });
  const moduleRef = await Test.createTestingModule({
    imports: [AppModule.forRoot(config)],
    controllers: [IdempotentTestController],
  })
    .overrideProvider(CLOCK)
    .useValue(clock)
    .compile();
  app = moduleRef.createNestApplication<NestExpressApplication>({
    bodyParser: false,
    logger: false,
  });
  configureApp(app, config);
  await app.init();
});

afterAll(async () => {
  await app?.close();
  await db?.drop();
});

beforeEach(() => {
  clock.now = () => new Date();
  gate = undefined;
});

describe('Idempotency-Key header', () => {
  it('is required on an @Idempotent route', async () => {
    const before = calls.orders;
    expectProblem(await order(undefined), 400, 'IDEMPOTENCY_KEY_REQUIRED');
    expect(calls.orders).toBe(before);
  });

  it('must be 1 to 255 visible ASCII characters', async () => {
    for (const bad of ['has space', 'k'.repeat(256), 'tab\tkey']) {
      expectProblem(await order(bad), 400, 'IDEMPOTENCY_KEY_INVALID');
    }
  });

  it('is not needed on other routes', async () => {
    await http().post('/api/v1/__test/idem/plain').expect(201, { ok: true });
  });

  it('is documented on the route in OpenAPI', async () => {
    const { buildOpenApiDocument } = await import('../src/platform/http/index.js');
    const doc = buildOpenApiDocument(app);
    const op = doc.paths['/api/v1/__test/idem/orders']?.post;
    expect(op?.parameters).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ name: 'Idempotency-Key', in: 'header', required: true }),
      ]),
    );
    expect(Object.keys(op?.responses ?? {})).toEqual(expect.arrayContaining(['409', '422']));
  });
});

describe('repeats', () => {
  it('runs the handler once and replays the stored response byte for byte', async () => {
    const key = freshKey();
    const before = calls.orders;
    const first = await order(key).expect(201);
    expect(first.headers['idempotent-replayed']).toBeUndefined();

    const again = await order(key).expect(201);
    expect(again.headers['idempotent-replayed']).toBe('true');
    expect(again.text).toBe(first.text);
    expect(calls.orders).toBe(before + 1);
  });

  it('treats the same body with other key order or spacing as the same request', async () => {
    const key = freshKey();
    await order(key, { items: [{ sku: 'TEA-1', quantity: 2 }] }).expect(201);
    const res = await http()
      .post('/api/v1/__test/idem/orders')
      .set('X-Test-Tenant', tenants.a)
      .set('Idempotency-Key', key)
      .set('Content-Type', 'application/json')
      .send('{ "items": [ { "quantity": 2, "sku": "TEA-1" } ] }');
    expect(res.status).toBe(201);
    expect(res.headers['idempotent-replayed']).toBe('true');
  });

  it('SEC-INPUT-07 refuses the same key with a different body (422), and does not run the handler', async () => {
    const key = freshKey();
    await order(key).expect(201);
    const before = calls.orders;
    expectProblem(
      await order(key, { items: [{ sku: 'TEA-1', quantity: 3 }] }),
      422,
      'IDEMPOTENCY_KEY_REUSED',
    );
    expect(calls.orders).toBe(before);
  });

  it('refuses the same key on another resource or endpoint (422)', async () => {
    const key = freshKey();
    const refund = (id: string) =>
      http()
        .post(`/api/v1/__test/idem/orders/${id}/refund`)
        .set('X-Test-Tenant', tenants.a)
        .set('Idempotency-Key', key);
    await refund('o-1').expect(201, { refunded: 'o-1' });
    expectProblem(await refund('o-2'), 422, 'IDEMPOTENCY_KEY_REUSED');
    expectProblem(await order(key), 422, 'IDEMPOTENCY_KEY_REUSED');
  });

  it('answers a repeat that arrives while the first still runs with 409', async () => {
    const key = freshKey();
    let open!: () => void;
    gate = new Promise((resolve) => (open = resolve));
    const first = order(key).then((r) => r);
    // Wait until the first request is inside the handler.
    const deadline = Date.now() + 5_000;
    const start = calls.orders;
    while (calls.orders === start && Date.now() < deadline) {
      await new Promise((r) => setTimeout(r, 10));
    }
    const second = await order(key);
    expectProblem(second, 409, 'IDEMPOTENCY_KEY_IN_PROGRESS');
    expect(second.headers['retry-after']).toBe('1');
    open();
    expect((await first).status).toBe(201);
    expect((await order(key)).headers['idempotent-replayed']).toBe('true');
  });

  it('does not store errors: after a failure the same key runs again', async () => {
    const key = freshKey();
    const flaky = () =>
      http()
        .post('/api/v1/__test/idem/flaky')
        .set('X-Test-Tenant', tenants.a)
        .set('Idempotency-Key', key);
    const failed = await flaky();
    expectProblem(failed, 500, 'INTERNAL_ERROR');
    expect(failed.text).not.toContain('database went away');
    await flaky().expect(201, { ok: true });
    expect((await flaky()).headers['idempotent-replayed']).toBe('true');
  });

  it('does not store validation failures: the client can fix the body and reuse the key', async () => {
    const key = freshKey();
    expectProblem(await order(key, { items: 'nope' }), 422, 'VALIDATION_FAILED');
    await order(key).expect(201);
  });

  it('forgets a key after 24 hours', async () => {
    const key = freshKey();
    const t0 = Date.now();
    clock.now = () => new Date(t0);
    await order(key).expect(201);
    clock.now = () => new Date(t0 + 24 * 60 * 60 * 1000 - 1);
    expect((await order(key)).headers['idempotent-replayed']).toBe('true');
    clock.now = () => new Date(t0 + 24 * 60 * 60 * 1000);
    const before = calls.orders;
    const fresh = await order(key).expect(201);
    expect(fresh.headers['idempotent-replayed']).toBeUndefined();
    expect(calls.orders).toBe(before + 1);
  });
});

describe('tenancy', () => {
  it('keeps keys per tenant: the same key in tenant B is a new request', async () => {
    const key = freshKey();
    await order(key, body, tenants.a).expect(201);
    const before = calls.orders;
    const b = await order(key, { items: [] }, tenants.b).expect(201);
    expect(b.headers['idempotent-replayed']).toBeUndefined();
    expect(calls.orders).toBe(before + 1);
  });

  it('fails closed with a 500 when an @Idempotent route has no tenant', async () => {
    const res = await http()
      .post('/api/v1/__test/idem/orders')
      .set('Idempotency-Key', freshKey())
      .send(body);
    expectProblem(res, 500, 'INTERNAL_ERROR');
    expect(res.text).not.toContain('without a tenant');
  });

  it('stores rows only under the caller tenant', async () => {
    const key = freshKey();
    await order(key, body, tenants.b).expect(201);
    const client = new pg.Client({ connectionString: db.superuserUrl });
    await client.connect();
    try {
      const r = await client.query<{ tenant_id: string; status: string }>(
        'SELECT tenant_id, status FROM app.idempotency_key WHERE key = $1',
        [key],
      );
      expect(r.rows).toEqual([{ tenant_id: tenants.b, status: 'completed' }]);
    } finally {
      await client.end();
    }
  });
});

describe('request hash', () => {
  it('canonical JSON sorts keys at every depth and keeps array order', () => {
    expect(canonicalJson({ b: 1, a: { d: [3, { z: 1, y: 2 }], c: null } })).toBe(
      '{"a":{"c":null,"d":[3,{"y":2,"z":1}]},"b":1}',
    );
    expect(canonicalJson(undefined)).toBe('null');
  });

  it('depends on method, URL and body, not on key order', () => {
    const h = hashIdempotentRequest('post', '/api/v1/x', { a: 1, b: 2 });
    expect(h).toMatch(/^[0-9a-f]{64}$/);
    expect(hashIdempotentRequest('POST', '/api/v1/x', { b: 2, a: 1 })).toBe(h);
    expect(hashIdempotentRequest('PUT', '/api/v1/x', { a: 1, b: 2 })).not.toBe(h);
    expect(hashIdempotentRequest('POST', '/api/v1/y', { a: 1, b: 2 })).not.toBe(h);
    expect(hashIdempotentRequest('POST', '/api/v1/x', { a: 1, b: 3 })).not.toBe(h);
    expect(hashIdempotentRequest('POST', '/api/v1/x', [1, 2])).not.toBe(
      hashIdempotentRequest('POST', '/api/v1/x', [2, 1]),
    );
  });
});
