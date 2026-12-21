import { Inject, Injectable } from '@nestjs/common';
import type { ShopperProfile, ShopperVerifyRequest } from '@storeforge/contracts';
import {
  createTenantDb,
  customer,
  customerSession,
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
  CODE_REQUESTS_PER_IP,
  CODES_PER_EMAIL,
  SESSION_ABSOLUTE_MS,
  TRIES_PER_EMAIL,
} from './limits.js';
import { toProfile } from './profile.js';
import { ShopperRateLimits, type RateResult } from './rate-limits.js';
import { cookieOf, sessionTokensOf } from './request-tokens.js';
import { codeKey, keyDigest, newSessionToken, tokenHash } from './secrets.js';
import { ShopperCodes } from './shopper-codes.js';
import { ShopperSignInHooks } from './sign-in-hooks.js';

/** As the browser says it, cut to a sensible length; it is only ever shown back to the shopper. */
function userAgentOf(req: Pick<Request, 'headers'>): string | null {
  // eslint-disable-next-line no-control-regex
  const value = req.headers['user-agent']?.replace(/[\u0000-\u001f\u007f]+/g, ' ').trim();
  return value ? value.slice(0, 300) : null;
}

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
    private readonly codes: ShopperCodes,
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

    await this.tenantDb.run({ tenantId }, (tx) => this.codes.issue(tx, tenantId, email, 'sign_in'));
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
      if (!(await this.codes.use(tx, tenantId, email, code, 'sign_in'))) {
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
      userAgent: userAgentOf(req),
      expiresAt: new Date(now + SESSION_ABSOLUTE_MS),
    });
    return token;
  }
}
