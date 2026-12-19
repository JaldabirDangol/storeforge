import { Inject, Injectable } from '@nestjs/common';
import type { ShopperProfile, ShopperVerifyRequest } from '@storeforge/contracts';
import {
  createTenantDb,
  customer,
  customerSession,
  customerToken,
  enqueueOutbox,
  tenantSettings,
  uuidv7,
  type TenantDb,
  type TenantTx,
} from '@storeforge/db';
import { and, eq, inArray, isNull } from 'drizzle-orm';
import type { Request } from 'express';
import type pg from 'pg';
import { APP_CONFIG, type AppConfig } from '../../platform/config/index.js';
import { PG_POOL } from '../../platform/db/index.js';
import { auditCustomer } from './audit.js';
import { ShopperClock } from './clock.js';
import {
  CODE_MAX_ATTEMPTS,
  CODE_REQUESTS_PER_IP,
  CODE_TTL_MS,
  CODES_PER_EMAIL,
  SESSION_ABSOLUTE_MS,
  TRIES_PER_EMAIL,
} from './limits.js';
import { toProfile } from './profile.js';
import { ShopperRateLimits, type RateResult } from './rate-limits.js';
import { cookieOf, sessionTokensOf } from './request-tokens.js';
import {
  codeKey,
  codeMac,
  keyDigest,
  macEquals,
  newCode,
  newSessionToken,
  tokenHash,
} from './secrets.js';
import { ShopperSignInHooks } from './sign-in-hooks.js';

export type VerifyOutcome =
  | { ok: true; customer: ShopperProfile; token: string }
  | { ok: false; reason: 'invalid_code' }
  | { ok: false; reason: 'too_many_tries'; retryAfterSeconds: number };

/**
 * Sign-up and sign-in are one flow (docs/security/authentication.md, Issue 5): ask for a code,
 * enter it. Nothing here tells whether an address has an account.
 */
@Injectable()
export class ShopperAuthService {
  private readonly tenantDb: TenantDb;
  private readonly key: Buffer;

  constructor(
    @Inject(PG_POOL) pool: pg.Pool,
    @Inject(APP_CONFIG) config: AppConfig,
    private readonly clock: ShopperClock,
    private readonly limits: ShopperRateLimits,
    private readonly signIns: ShopperSignInHooks,
  ) {
    this.tenantDb = createTenantDb(pool);
    this.key = codeKey(config.authSecret);
  }

  /**
   * Mails a new code that replaces the old one. The same work runs for every address: the
   * customer table is never read. Over the per-address limit nothing is sent and the caller
   * cannot tell; over the per-IP limit the result says so (it reveals nothing about the address).
   */
  async requestCode(tenantId: string, email: string, ip: string): Promise<RateResult> {
    const perIp = await this.limits.consume(
      `shopper-code-ip:${keyDigest(this.key, ip)}`,
      CODE_REQUESTS_PER_IP,
    );
    if (!perIp.allowed) return perIp;
    const perEmail = await this.limits.consume(
      `shopper-code:${tenantId}:${keyDigest(this.key, email)}`,
      CODES_PER_EMAIL,
    );
    if (!perEmail.allowed) return perIp;

    const code = newCode();
    const id = uuidv7();
    const now = this.clock.now();
    const fresh = {
      id,
      codeMac: codeMac(this.key, tenantId, id, code),
      expiresAt: new Date(now + CODE_TTL_MS),
      attempts: 0,
      consumedAt: null,
      createdAt: new Date(now),
    };
    await this.tenantDb.run({ tenantId }, async (tx) => {
      await tx
        .insert(customerToken)
        .values({ tenantId, email, ...fresh })
        .onConflictDoUpdate({
          target: [customerToken.tenantId, customerToken.email],
          set: fresh,
        });
      const settings = await tx
        .select({ storeName: tenantSettings.storeName })
        .from(tenantSettings)
        .limit(1);
      await enqueueOutbox(tx, {
        kind: 'shopper-code',
        tenantId,
        payload: {
          to: email,
          code,
          ...(settings[0] ? { businessName: settings[0].storeName } : {}),
        },
      });
    });
    return perIp;
  }

  /**
   * Checks a code. Success creates the customer if new, runs the sign-in hooks, revokes any
   * session the request sent and issues a new one, all in one transaction.
   */
  async verify(
    tenantId: string,
    { email, code }: ShopperVerifyRequest,
    req: Pick<Request, 'headers'>,
  ): Promise<VerifyOutcome> {
    // Counted before the code is looked at, so parallel guesses cannot outrun the limit.
    const budgetKey = `shopper-verify:${tenantId}:${keyDigest(this.key, email)}`;
    const budget = await this.limits.consume(budgetKey, TRIES_PER_EMAIL);
    if (!budget.allowed) {
      return { ok: false, reason: 'too_many_tries', retryAfterSeconds: budget.retryAfterSeconds };
    }

    // A wrong try returns rather than throws, so its count commits.
    const outcome = await this.tenantDb.run({ tenantId }, async (tx): Promise<VerifyOutcome> => {
      if (!(await this.useCode(tx, tenantId, email, code))) {
        return { ok: false, reason: 'invalid_code' };
      }
      const profile = await this.findOrCreateCustomer(tx, tenantId, email);
      await this.signIns.run(tx, {
        tenantId,
        customerId: profile.id,
        email,
        cookie: (name) => cookieOf(req, name),
      });
      const token = await this.startSession(tx, tenantId, profile.id, req);
      await auditCustomer(tx, tenantId, 'customer.signed_in', profile.id);
      return { ok: true, customer: profile, token };
    });
    if (outcome.ok) await this.limits.reset(budgetKey);
    return outcome;
  }

  /** True when the code is the live one of this address; a code works once. */
  private async useCode(
    tx: TenantTx,
    tenantId: string,
    email: string,
    code: string,
  ): Promise<boolean> {
    const now = this.clock.now();
    // Locked: concurrent tries are counted one after another.
    const rows = await tx
      .select()
      .from(customerToken)
      .where(and(eq(customerToken.tenantId, tenantId), eq(customerToken.email, email)))
      .for('update');
    const live = rows[0];
    if (
      !live ||
      live.consumedAt ||
      live.expiresAt.getTime() <= now ||
      live.attempts >= CODE_MAX_ATTEMPTS
    ) {
      return false;
    }
    const right = macEquals(live.codeMac, codeMac(this.key, tenantId, live.id, code));
    const attempts = right ? live.attempts : live.attempts + 1;
    await tx
      .update(customerToken)
      .set({
        attempts,
        consumedAt: right || attempts >= CODE_MAX_ATTEMPTS ? new Date(now) : null,
      })
      .where(and(eq(customerToken.tenantId, tenantId), eq(customerToken.id, live.id)));
    return right;
  }

  private async findOrCreateCustomer(
    tx: TenantTx,
    tenantId: string,
    email: string,
  ): Promise<ShopperProfile> {
    const now = new Date(this.clock.now());
    const created = await tx
      .insert(customer)
      .values({ tenantId, email, emailVerifiedAt: now, createdAt: now, updatedAt: now })
      .onConflictDoNothing({ target: [customer.tenantId, customer.email] })
      .returning();
    if (created[0]) {
      await auditCustomer(tx, tenantId, 'customer.registered', created[0].id);
      return toProfile(created[0]);
    }
    const rows = await tx
      .select()
      .from(customer)
      .where(and(eq(customer.tenantId, tenantId), eq(customer.email, email)))
      .limit(1);
    return toProfile(rows[0]!);
  }

  /** Session fixation: whatever session came with the request stops working here. */
  private async startSession(
    tx: TenantTx,
    tenantId: string,
    customerId: string,
    req: Pick<Request, 'headers'>,
  ): Promise<string> {
    const now = this.clock.now();
    const sent = sessionTokensOf(req).map(tokenHash);
    if (sent.length > 0) {
      await tx
        .update(customerSession)
        .set({ revokedAt: new Date(now) })
        .where(
          and(
            eq(customerSession.tenantId, tenantId),
            inArray(customerSession.tokenHash, sent),
            isNull(customerSession.revokedAt),
          ),
        );
    }
    const token = newSessionToken();
    await tx.insert(customerSession).values({
      tenantId,
      customerId,
      tokenHash: tokenHash(token),
      createdAt: new Date(now),
      lastSeenAt: new Date(now),
      expiresAt: new Date(now + SESSION_ABSOLUTE_MS),
    });
    return token;
  }
}
