import { Inject, Injectable } from '@nestjs/common';
import type { ShopperProfile } from '@storeforge/contracts';
import {
  createTenantDb,
  customer,
  customerSession,
  customerToken,
  enqueueOutbox,
  tenantSettings,
  type AccountChange,
  type TenantDb,
  type TenantTx,
} from '@storeforge/db';
import { and, eq, ne } from 'drizzle-orm';
import type { Request } from 'express';
import type pg from 'pg';
import { APP_CONFIG, type AppConfig } from '../../platform/config/index.js';
import { PG_POOL } from '../../platform/db/index.js';
import { takeSmsBudget } from '../../platform/sms/index.js';
import { auditCustomer } from './audit.js';
import { ShopperClock } from './clock.js';
import {
  CODES_PER_EMAIL,
  FRESH_SIGN_IN_MS,
  LINK_CODES_PER_ACCOUNT,
  TRIES_PER_EMAIL,
} from './limits.js';
import { PhoneCodeLimits } from './phone-limits.js';
import * as problems from './problems.js';
import { toProfile } from './profile.js';
import { ShopperRateLimits, type RateResult } from './rate-limits.js';
import { cookieOf } from './request-tokens.js';
import { codeKey, keyDigest } from './secrets.js';
import { ShopperCodes } from './shopper-codes.js';
import type { Shopper } from './shopper-sessions.service.js';
import { ShopperSignInHooks } from './sign-in-hooks.js';

type Row = typeof customer.$inferSelect;
type Outcome = ShopperProfile | 'invalid_code' | 'in_use';

/**
 * Adding a phone number or email address to an account, or taking the number off.
 *
 * The rules that keep an account from being taken over (authentication.md, "Phone numbers"):
 * the request needs a sign-in from the last 10 minutes; the new identifier proves itself with a
 * code that only the asking account can use; an identifier another account holds is never moved
 * or merged, and only its proven owner is told that it is held; every other session ends; and the
 * account's earlier address or number is told.
 */
@Injectable()
export class ShopperIdentityService {
  private readonly tenantDb: TenantDb;
  private readonly key: Buffer;

  constructor(
    @Inject(PG_POOL) pool: pg.Pool,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
    private readonly clock: ShopperClock,
    private readonly codes: ShopperCodes,
    private readonly limits: ShopperRateLimits,
    private readonly phoneLimits: PhoneCodeLimits,
    private readonly signIns: ShopperSignInHooks,
  ) {
    this.tenantDb = createTenantDb(pool);
    this.key = codeKey(config.authSecret);
  }

  async requestPhoneCode(shopper: Shopper, phone: string, ip: string): Promise<RateResult> {
    this.phoneLimits.assertEnabled();
    await this.assertFresh(shopper);
    const { tenantId, customerId } = shopper;
    const account = await this.limits.consume(
      `shopper-link:${tenantId}:${customerId}`,
      LINK_CODES_PER_ACCOUNT,
    );
    if (!account.allowed) return account;
    const taken = await this.phoneLimits.take(tenantId, phone, ip);
    if (!taken.ip.allowed || !taken.send) return taken.ip;
    const sent = await this.tenantDb.run({ tenantId }, (tx) =>
      this.codes.issue(tx, tenantId, phone, 'link_phone', customerId),
    );
    if (!sent) throw problems.smsBusy();
    return taken.ip;
  }

  async requestEmailCode(shopper: Shopper, email: string): Promise<RateResult> {
    if (shopper.email) throw problems.emailAlreadySet();
    await this.assertFresh(shopper);
    const { tenantId, customerId } = shopper;
    const account = await this.limits.consume(
      `shopper-link:${tenantId}:${customerId}`,
      LINK_CODES_PER_ACCOUNT,
    );
    if (!account.allowed) return account;
    const perEmail = await this.limits.consume(
      `shopper-code:${tenantId}:${keyDigest(this.key, email)}`,
      CODES_PER_EMAIL,
    );
    if (!perEmail.allowed) return account;
    await this.tenantDb.run({ tenantId }, (tx) =>
      this.codes.issue(tx, tenantId, email, 'link_email', customerId),
    );
    return account;
  }

  /** Makes the number the one the account signs in with, replacing any earlier one. */
  async confirmPhone(shopper: Shopper, phone: string, code: string): Promise<ShopperProfile> {
    this.phoneLimits.assertEnabled();
    return this.confirm(shopper, phone, code, 'link_phone', async (tx, row) => {
      const now = new Date(this.clock.now());
      const [updated] = await tx
        .update(customer)
        .set({ loginPhone: phone, phoneVerifiedAt: now, updatedAt: now })
        .where(and(eq(customer.tenantId, row.tenantId), eq(customer.id, row.id)))
        .returning();
      if (row.loginPhone && row.loginPhone !== phone) {
        await this.forgetCodes(tx, row.tenantId, row.loginPhone);
        await this.notifyPhone(tx, row.tenantId, row.loginPhone, 'phone_removed');
      }
      await this.notifyEmail(tx, row.tenantId, row.email, 'phone_added');
      await auditCustomer(tx, row.tenantId, 'customer.phone_linked', row.id);
      return updated!;
    });
  }

  /** Adds an email address to an account made with a phone number. */
  async confirmEmail(
    shopper: Shopper,
    email: string,
    code: string,
    req: Pick<Request, 'headers'>,
  ): Promise<ShopperProfile> {
    return this.confirm(shopper, email, code, 'link_email', async (tx, row) => {
      if (row.email) throw problems.emailAlreadySet();
      const now = new Date(this.clock.now());
      const [updated] = await tx
        .update(customer)
        .set({ email, emailVerifiedAt: now, updatedAt: now })
        .where(and(eq(customer.tenantId, row.tenantId), eq(customer.id, row.id)))
        .returning();
      if (row.loginPhone) {
        await this.notifyPhone(tx, row.tenantId, row.loginPhone, 'email_added');
      }
      // The address is proven now, so what a sign-in with it would do happens here.
      await this.signIns.run(tx, {
        tenantId: row.tenantId,
        customerId: row.id,
        email,
        cookie: (name) => cookieOf(req, name),
      });
      await auditCustomer(tx, row.tenantId, 'customer.email_linked', row.id);
      return updated!;
    });
  }

  /** Takes the sign-in number off an account that can still sign in by email. */
  async removePhone(shopper: Shopper): Promise<ShopperProfile> {
    await this.assertFresh(shopper);
    const { tenantId } = shopper;
    return this.tenantDb.run({ tenantId }, async (tx) => {
      const row = await this.lock(tx, shopper);
      if (!row.loginPhone) return toProfile(row);
      if (!row.email) throw problems.lastSignInMethod();
      const [updated] = await tx
        .update(customer)
        .set({ loginPhone: null, phoneVerifiedAt: null, updatedAt: new Date(this.clock.now()) })
        .where(and(eq(customer.tenantId, tenantId), eq(customer.id, row.id)))
        .returning();
      await this.forgetCodes(tx, tenantId, row.loginPhone);
      await this.endOtherSessions(tx, shopper);
      await this.notifyEmail(tx, tenantId, row.email, 'phone_removed');
      await auditCustomer(tx, tenantId, 'customer.phone_removed', row.id);
      return toProfile(updated!);
    });
  }

  private async confirm(
    shopper: Shopper,
    identifier: string,
    code: string,
    purpose: 'link_phone' | 'link_email',
    apply: (tx: TenantTx, row: Row) => Promise<Row>,
  ): Promise<ShopperProfile> {
    await this.assertFresh(shopper);
    const { tenantId, customerId } = shopper;
    const budget = await this.limits.consume(
      `shopper-link-try:${tenantId}:${customerId}`,
      TRIES_PER_EMAIL,
    );
    if (!budget.allowed) throw problems.tooManyTries();
    const column = purpose === 'link_phone' ? customer.loginPhone : customer.email;
    // A wrong code or a held identifier returns rather than throws, so the code's use commits.
    const outcome = await this.tenantDb
      .run({ tenantId }, async (tx): Promise<Outcome> => {
        const row = await this.lock(tx, shopper);
        if (!(await this.codes.use(tx, tenantId, identifier, code, purpose, customerId))) {
          return 'invalid_code';
        }
        const holders = await tx
          .select({ id: customer.id })
          .from(customer)
          .where(
            and(eq(customer.tenantId, tenantId), eq(column, identifier), ne(customer.id, row.id)),
          );
        if (holders.length > 0) return 'in_use';
        const updated = await apply(tx, row);
        await this.endOtherSessions(tx, shopper);
        return toProfile(updated);
      })
      .catch((err: unknown): Outcome => {
        // Another account took it between the check and the write: the unique index said no.
        const code = (err as { cause?: { code?: string }; code?: string } | null) ?? {};
        if (code.code === '23505' || code.cause?.code === '23505') return 'in_use';
        throw err;
      });
    if (outcome === 'invalid_code') throw problems.invalidCode();
    if (outcome === 'in_use') throw problems.identifierInUse();
    return outcome;
  }

  private async lock(tx: TenantTx, { tenantId, customerId }: Shopper): Promise<Row> {
    const [row] = await tx
      .select()
      .from(customer)
      .where(and(eq(customer.tenantId, tenantId), eq(customer.id, customerId)))
      .for('update');
    if (!row) throw problems.accountNotFound();
    return row;
  }

  /** A borrowed or stolen older session must not be able to add a way in. */
  private async assertFresh({ tenantId, sessionId }: Shopper): Promise<void> {
    const [session] = await this.tenantDb.run({ tenantId }, (tx) =>
      tx
        .select({ createdAt: customerSession.createdAt })
        .from(customerSession)
        .where(and(eq(customerSession.tenantId, tenantId), eq(customerSession.id, sessionId))),
    );
    if (!session || session.createdAt.getTime() <= this.clock.now() - FRESH_SIGN_IN_MS) {
      throw problems.signInAgain();
    }
  }

  private async endOtherSessions(tx: TenantTx, { tenantId, customerId, sessionId }: Shopper) {
    await tx
      .update(customerSession)
      .set({ revokedAt: new Date(this.clock.now()) })
      .where(
        and(
          eq(customerSession.tenantId, tenantId),
          eq(customerSession.customerId, customerId),
          ne(customerSession.id, sessionId),
        ),
      );
  }

  private async forgetCodes(tx: TenantTx, tenantId: string, identifier: string): Promise<void> {
    await tx
      .delete(customerToken)
      .where(and(eq(customerToken.tenantId, tenantId), eq(customerToken.identifier, identifier)));
  }

  private async storeName(tx: TenantTx): Promise<{ businessName?: string }> {
    const [row] = await tx.select({ name: tenantSettings.storeName }).from(tenantSettings).limit(1);
    return row ? { businessName: row.name } : {};
  }

  private async notifyEmail(
    tx: TenantTx,
    tenantId: string,
    email: string | null,
    change: AccountChange,
  ): Promise<void> {
    if (!email) return;
    await enqueueOutbox(tx, {
      kind: 'shopper-account-notice',
      tenantId,
      payload: { to: email, change, ...(await this.storeName(tx)) },
    });
  }

  /** Best effort: with SMS off or the budget used up the change still happens. */
  private async notifyPhone(
    tx: TenantTx,
    tenantId: string,
    phone: string,
    change: AccountChange,
  ): Promise<void> {
    if (!this.config.sms) return;
    if (!(await takeSmsBudget(tx, tenantId, this.config.sms, this.clock.now()))) return;
    await enqueueOutbox(tx, {
      kind: 'sms-notice',
      tenantId,
      payload: { to: phone, change, ...(await this.storeName(tx)) },
    });
  }
}
