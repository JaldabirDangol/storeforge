import 'reflect-metadata';
import { Controller, Get, Inject, Param, Post, type Type } from '@nestjs/common';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { Test } from '@nestjs/testing';
import { createDb, createTenantDb, tenantSettings } from '@storeforge/db';
import { applyMigrations, applyRoles } from '@storeforge/db/migrate';
import { eq } from 'drizzle-orm';
import { randomBytes } from 'node:crypto';
import pg from 'pg';
import request from 'supertest';
import { z } from 'zod';
import { AppModule } from '../../src/app.module.js';
import {
  AUTH_MAILER,
  CurrentTenant,
  InMemoryAuthMailer,
  RequirePermission,
  STAFF_AUTH,
  StaffStore,
  createFirstOwner,
  createStaffAuth,
  type StaffAuth,
  type TenantContextOf,
} from '../../src/platform/auth/index.js';
import type { AppConfig } from '../../src/platform/config/index.js';
import { PG_POOL } from '../../src/platform/db/index.js';
import { ProblemException, configureApp } from '../../src/platform/http/index.js';
import { Idempotent } from '../../src/platform/idempotency/index.js';
import { testConfig } from './config.js';

const ADMIN_URL =
  process.env.TEST_DATABASE_ADMIN_URL ?? 'postgres://postgres@127.0.0.1:5432/postgres';

/** Same defaults as packages/db's tests: roles are cluster-wide, so both suites agree. */
const PASSWORDS = {
  appMigrate: process.env.TEST_APP_MIGRATE_PASSWORD ?? 'test-app-migrate',
  appUser: process.env.TEST_APP_USER_PASSWORD ?? 'test-app-user',
  appWorker: process.env.TEST_APP_WORKER_PASSWORD ?? 'test-app-worker',
  appBackup: process.env.TEST_APP_BACKUP_PASSWORD ?? 'test-app-backup',
};

export const PASSWORD = 'correct horse battery 9';

function urlFor(database: string, user?: string, password?: string): string {
  const url = new URL(ADMIN_URL);
  url.pathname = `/${database}`;
  if (user) {
    url.username = user;
    url.password = password ?? '';
  }
  return url.toString();
}

async function admin<T>(url: string, fn: (c: pg.Client) => Promise<T>): Promise<T> {
  const client = new pg.Client({ connectionString: url });
  await client.connect();
  try {
    return await fn(client);
  } finally {
    await client.end();
  }
}

// Another suite may be granting to the same cluster-wide roles right now.
async function withRetry<T>(fn: () => Promise<T>, attempts = 5): Promise<T> {
  for (let i = 1; ; i += 1) {
    try {
      return await fn();
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      if (!/concurrently|deadlock|could not serialize/i.test(msg) || i >= attempts) throw err;
      await new Promise((r) => setTimeout(r, 200 * i));
    }
  }
}

/** How many times the capture handler ran, across the test file. */
export let captureRuns = 0;

/** Routes that exist only in tests: stand-ins for Phase 2's permission-checked routes. */
@Controller('admin/__test')
class PermissionTestController {
  constructor(@Inject(PG_POOL) private readonly pool: pg.Pool) {}

  @Get('orders')
  @RequirePermission('orders:read')
  orders(@CurrentTenant() tenant: TenantContextOf) {
    return { orgId: tenant.tenantId, role: tenant.role, items: [] };
  }

  @Post('orders/:id/refund')
  @RequirePermission('orders:refund')
  refund(@Param('id') id: string, @CurrentTenant() tenant: TenantContextOf) {
    return { refunded: id, orgId: tenant.tenantId };
  }

  /** A retry-safe write behind the permission guard: the guard supplies the tenant for its key. */
  @Post('orders/:id/capture')
  @RequirePermission('orders:refund')
  @Idempotent()
  capture(@Param('id') id: string, @CurrentTenant() tenant: TenantContextOf) {
    captureRuns += 1;
    return { captured: id, orgId: tenant.tenantId, run: captureRuns };
  }

  /** The IDOR pattern every Phase 2 route follows: look up by id inside TenantDb, 404 if absent. */
  @Get('settings/:businessId')
  @RequirePermission('orders:read')
  async settings(
    @Param('businessId', { schema: z.uuid() } as never) businessId: string,
    @CurrentTenant() tenant: TenantContextOf,
  ) {
    const rows = await createTenantDb(this.pool).run(tenant, (tx) =>
      tx.select().from(tenantSettings).where(eq(tenantSettings.tenantId, businessId)),
    );
    if (!rows[0]) throw new ProblemException({ status: 404, code: 'NOT_FOUND' });
    return { storeName: rows[0].storeName };
  }
}

export interface Actor {
  email: string;
  userId: string;
  cookie: string;
  token: string;
  ip: string;
}

let ipCounter = 0;
/** A fresh client address, so per-IP rate limits do not couple unrelated test steps. */
export const nextIp = () => {
  ipCounter += 1;
  return `10.${(ipCounter >> 16) & 255}.${(ipCounter >> 8) & 255}.${ipCounter & 255}`;
};

export interface CallOptions {
  body?: unknown;
  cookie?: string;
  bearer?: string;
  /** Defaults to the dashboard origin; null sends none. */
  origin?: string | null;
  ip?: string;
  host?: string;
  headers?: Record<string, string>;
}

/**
 * A parsed JSON response body. `any` on purpose: tests read Better Auth's and our own bodies of
 * many shapes and assert on them; a wrong field fails the assertion.
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type JsonBody = Record<string, any>;

export interface CallResult {
  status: number;
  body: JsonBody;
  /** The raw response body (CSV downloads). */
  text?: string;
  headers: Record<string, string | string[] | undefined>;
  setCookies: string[];
}

export class AuthTestEnv {
  readonly mailer = new InMemoryAuthMailer();
  app!: NestExpressApplication;
  auth!: StaffAuth;
  config!: AppConfig;
  private dbName = '';
  private outboxMail = false;

  /** Superuser access to the test database (bypasses RLS): for checking what was stored. */
  async sql<R extends pg.QueryResultRow = pg.QueryResultRow>(
    text: string,
    values: unknown[] = [],
  ): Promise<R[]> {
    return admin(urlFor(this.dbName), async (c) => (await c.query<R>(text, values)).rows);
  }

  /** The worker's login (`app_worker`) on this test database. */
  get workerUrl(): string {
    return urlFor(this.dbName, 'app_worker', PASSWORDS.appWorker);
  }

  /**
   * Starts the api on a fresh database. Auth mail goes to the in-memory {@link mailer}, unless
   * `outboxMail` is set: then the api's real mailer writes it to the outbox.
   */
  async start(
    mode: AppConfig['deploymentMode'],
    controllers: Type[] = [PermissionTestController],
    { outboxMail = false, config = {} }: { outboxMail?: boolean; config?: Partial<AppConfig> } = {},
  ): Promise<this> {
    this.outboxMail = outboxMail;
    this.dbName = `sf_api_test_${randomBytes(6).toString('hex')}`;
    await admin(ADMIN_URL, (c) => c.query(`create database "${this.dbName}"`));
    await withRetry(() => applyRoles(urlFor(this.dbName), PASSWORDS));
    await applyMigrations(urlFor(this.dbName, 'app_migrate', PASSWORDS.appMigrate));
    this.config = testConfig({
      deploymentMode: mode,
      databaseUrl: urlFor(this.dbName, 'app_user', PASSWORDS.appUser),
      ...config,
    });
    const builder = Test.createTestingModule({
      imports: [AppModule.forRoot(this.config)],
      controllers,
    });
    const moduleRef = await (
      outboxMail ? builder : builder.overrideProvider(AUTH_MAILER).useValue(this.mailer)
    ).compile();
    this.app = moduleRef.createNestApplication<NestExpressApplication>({
      bodyParser: false,
      logger: false,
    });
    configureApp(this.app, this.config);
    await this.app.init();
    this.auth = this.app.get(STAFF_AUTH);
    return this;
  }

  async stop(): Promise<void> {
    await this.app?.close();
    if (this.dbName) {
      await admin(ADMIN_URL, (c) =>
        c.query(`drop database if exists "${this.dbName}" with (force)`),
      );
    }
  }

  async call(method: string, path: string, o: CallOptions = {}): Promise<CallResult> {
    const agent = request(this.app.getHttpServer());
    let req = agent[method.toLowerCase() as 'get' | 'post'](path)
      .set('Host', o.host ?? this.config.adminHost)
      .set('X-Forwarded-For', o.ip ?? nextIp())
      .redirects(0);
    const origin = o.origin === undefined ? this.config.adminOrigin : o.origin;
    if (origin) req = req.set('Origin', origin);
    if (o.cookie) req = req.set('Cookie', o.cookie);
    if (o.bearer) req = req.set('Authorization', `Bearer ${o.bearer}`);
    for (const [k, v] of Object.entries(o.headers ?? {})) req = req.set(k, v);
    const res = o.body === undefined ? await req : await req.send(o.body as object);
    const raw = res.headers['set-cookie'] as unknown;
    return {
      status: res.status,
      text: res.text,
      body: (res.body ?? {}) as JsonBody,
      headers: res.headers as Record<string, string>,
      setCookies: Array.isArray(raw) ? (raw as string[]) : raw ? [String(raw)] : [],
    };
  }

  /** Follows an emailed Better Auth link (verification or reset) on the dashboard host. */
  follow(url: string, o: CallOptions = {}): Promise<CallResult> {
    const u = new URL(url);
    return this.call('GET', u.pathname + u.search, o);
  }

  async signIn(email: string, password = PASSWORD, ip = nextIp()): Promise<Actor> {
    const r = await this.call('POST', '/api/v1/auth/sign-in/email', {
      body: { email, password },
      ip,
    });
    if (r.status !== 200)
      throw new Error(`sign-in ${email}: ${r.status} ${JSON.stringify(r.body)}`);
    return {
      email,
      userId: r.body.user.id as string,
      cookie: sessionCookie(r.setCookies)!,
      token: String(r.headers['set-auth-token']),
      ip,
    };
  }

  /** Sign-up, open the verification link, sign in. */
  async signUpVerifyIn(email: string, invitationId?: string): Promise<Actor> {
    const up = await this.call('POST', '/api/v1/auth/sign-up/email', {
      body: {
        email,
        password: PASSWORD,
        name: email.split('@')[0],
        // Single-store installs only sign up the holder of an invitation link.
        ...(invitationId ? { invitationId } : {}),
      },
    });
    if (up.status !== 200)
      throw new Error(`sign-up ${email}: ${up.status} ${JSON.stringify(up.body)}`);
    const mail = this.mailer.last('verify-email', email);
    if (!mail) throw new Error(`no verification mail for ${email}`);
    const v = await this.follow(mail.url);
    if (![200, 302].includes(v.status)) throw new Error(`verify ${email}: ${v.status}`);
    return this.signIn(email);
  }

  /** First-owner setup, then the owner sets a password through the emailed link and signs in. */
  async createOwner(email: string, businessName: string): Promise<Actor & { businessId: string }> {
    const pool = this.app.get<pg.Pool>(PG_POOL);
    const db = createDb(pool);
    // Like the create-admin command: its own Better Auth with the in-memory mailer, so the
    // set-password link comes back to the caller even when the api's mail goes to the outbox.
    const auth = this.outboxMail
      ? createStaffAuth({
          config: this.config,
          db,
          store: new StaffStore(db, pool),
          mailer: this.mailer,
        })
      : this.auth;
    const result = await createFirstOwner(
      {
        db,
        auth,
        mailer: this.mailer,
        config: this.config,
      },
      { email, name: businessName + ' owner', businessName },
    );
    await this.setPassword(result.setPasswordUrl, PASSWORD);
    const actor = await this.signIn(email);
    await this.call('POST', '/api/v1/auth/organization/set-active', {
      cookie: actor.cookie,
      body: { organizationId: result.businessId },
    });
    return { ...actor, businessId: result.businessId };
  }

  /** Opens a reset link and posts the new password with its token. */
  async setPassword(url: string, newPassword: string): Promise<CallResult> {
    const opened = await this.follow(url);
    const location = String(opened.headers.location ?? '');
    const token = new URL(location, this.config.adminOrigin).searchParams.get('token');
    if (!token) throw new Error(`reset link did not redirect with a token: ${opened.status}`);
    return this.call('POST', '/api/v1/auth/reset-password', { body: { newPassword, token } });
  }

  async invite(by: Actor, email: string, role: string, organizationId: string) {
    return this.call('POST', '/api/v1/auth/organization/invite-member', {
      cookie: by.cookie,
      body: { email, role, organizationId },
    });
  }

  /** Invite, sign up and verify the invitee, accept and switch to the business. */
  async join(by: Actor, email: string, role: string, organizationId: string): Promise<Actor> {
    const inv = await this.invite(by, email, role, organizationId);
    if (inv.status !== 200)
      throw new Error(`invite ${email}: ${inv.status} ${JSON.stringify(inv.body)}`);
    const actor = await this.signUpVerifyIn(email, inv.body.id as string);
    const acc = await this.call('POST', '/api/v1/auth/organization/accept-invitation', {
      cookie: actor.cookie,
      body: { invitationId: inv.body.id },
    });
    if (acc.status !== 200)
      throw new Error(`accept ${email}: ${acc.status} ${JSON.stringify(acc.body)}`);
    await this.call('POST', '/api/v1/auth/organization/set-active', {
      cookie: actor.cookie,
      body: { organizationId },
    });
    return actor;
  }
}

export function sessionCookie(setCookies: string[]): string | undefined {
  const c = setCookies.find((s) => s.startsWith('__Host-staff_session='));
  return c ? c.split(';')[0] : undefined;
}
