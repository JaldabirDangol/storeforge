import { Inject, Injectable } from '@nestjs/common';
import { createTenantDb, customer, customerToken, type TenantDb } from '@storeforge/db';
import { and, eq } from 'drizzle-orm';
import type pg from 'pg';
import { PG_POOL } from '../../platform/db/index.js';
import { auditCustomer } from './audit.js';
import { ShopperErasureHooks } from './erasure-hooks.js';
import { CODES_PER_EMAIL, TRIES_PER_EMAIL } from './limits.js';
import * as problems from './problems.js';
import { ShopperRateLimits, type RateResult } from './rate-limits.js';
import { ShopperCodes } from './shopper-codes.js';
import type { Shopper } from './shopper-sessions.service.js';

/** A shopper deletes their own account, confirmed by a code mailed to its address. */
@Injectable()
export class AccountDeletionService {
  private readonly tenantDb: TenantDb;

  constructor(
    @Inject(PG_POOL) pool: pg.Pool,
    private readonly codes: ShopperCodes,
    private readonly limits: ShopperRateLimits,
    private readonly erasure: ShopperErasureHooks,
  ) {
    this.tenantDb = createTenantDb(pool);
  }

  /** Mails the confirmation code, unless the account cannot be deleted now. */
  async requestCode(shopper: Shopper): Promise<RateResult> {
    const { tenantId, customerId, email } = shopper;
    await this.tenantDb.run({ tenantId }, (tx) => this.erasure.check(tx, shopper));
    const budget = await this.limits.consume(
      `shopper-delete-code:${tenantId}:${customerId}`,
      CODES_PER_EMAIL,
    );
    if (!budget.allowed) return budget;
    await this.tenantDb.run({ tenantId }, (tx) =>
      this.codes.issue(tx, tenantId, email, 'delete_account'),
    );
    return budget;
  }

  /**
   * Erases personal data and removes the account, all or nothing. Sessions, addresses, the
   * wishlist, reviews and the activity profile go with the account row; orders stay, without
   * contact details (the hooks).
   */
  async delete(shopper: Shopper, code: string): Promise<void> {
    const { tenantId, customerId, email } = shopper;
    const budget = await this.limits.consume(
      `shopper-delete:${tenantId}:${customerId}`,
      TRIES_PER_EMAIL,
    );
    if (!budget.allowed) throw problems.tooManyTries();
    const after = await this.tenantDb.run({ tenantId }, async (tx) => {
      const rows = await tx
        .select({ id: customer.id })
        .from(customer)
        .where(and(eq(customer.tenantId, tenantId), eq(customer.id, customerId)))
        .for('update');
      if (!rows[0]) throw problems.accountNotFound();
      if (!(await this.codes.use(tx, tenantId, email, code, 'delete_account'))) return null;
      await this.erasure.check(tx, shopper);
      const cleanUp = await this.erasure.erase(tx, shopper);
      await tx
        .delete(customerToken)
        .where(and(eq(customerToken.tenantId, tenantId), eq(customerToken.email, email)));
      await tx
        .delete(customer)
        .where(and(eq(customer.tenantId, tenantId), eq(customer.id, customerId)));
      await auditCustomer(tx, tenantId, 'customer.deleted', customerId);
      return cleanUp;
    });
    if (!after) throw problems.invalidCode();
    for (const run of after) await run();
  }
}
