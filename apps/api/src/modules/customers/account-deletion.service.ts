import { Inject, Injectable } from '@nestjs/common';
import { createTenantDb, customer, customerToken, type TenantDb } from '@storeforge/db';
import { and, eq, inArray } from 'drizzle-orm';
import type pg from 'pg';
import { PG_POOL } from '../../platform/db/index.js';
import { auditCustomer } from './audit.js';
import { ShopperErasureHooks } from './erasure-hooks.js';
import { CODES_PER_EMAIL, TRIES_PER_EMAIL } from './limits.js';
import { PhoneCodeLimits } from './phone-limits.js';
import * as problems from './problems.js';
import { ShopperRateLimits, type RateResult } from './rate-limits.js';
import { isPhone, ShopperCodes } from './shopper-codes.js';
import type { Shopper } from './shopper-sessions.service.js';

/**
 * A shopper deletes their own account, confirmed by a code mailed to its address, or texted to
 * the sign-in number of an account without one.
 */
@Injectable()
export class AccountDeletionService {
  private readonly tenantDb: TenantDb;

  constructor(
    @Inject(PG_POOL) pool: pg.Pool,
    private readonly codes: ShopperCodes,
    private readonly limits: ShopperRateLimits,
    private readonly erasure: ShopperErasureHooks,
    private readonly phoneLimits: PhoneCodeLimits,
  ) {
    this.tenantDb = createTenantDb(pool);
  }

  /** Sends the confirmation code, unless the account cannot be deleted now. */
  async requestCode(shopper: Shopper, ip: string): Promise<RateResult> {
    const { tenantId, customerId } = shopper;
    const identifier = await this.tenantDb.run({ tenantId }, async (tx) => {
      await this.erasure.check(tx, shopper);
      const [row] = await tx
        .select({ email: customer.email, phone: customer.loginPhone })
        .from(customer)
        .where(and(eq(customer.tenantId, tenantId), eq(customer.id, customerId)));
      if (!row) throw problems.accountNotFound();
      return (row.email ?? row.phone)!;
    });
    const budget = await this.limits.consume(
      `shopper-delete-code:${tenantId}:${customerId}`,
      CODES_PER_EMAIL,
    );
    if (!budget.allowed) return budget;
    if (isPhone(identifier)) {
      this.phoneLimits.assertEnabled();
      const taken = await this.phoneLimits.take(tenantId, identifier, ip);
      if (!taken.ip.allowed || !taken.send) return taken.ip;
    }
    const sent = await this.tenantDb.run({ tenantId }, (tx) =>
      this.codes.issue(tx, tenantId, identifier, 'delete_account'),
    );
    if (!sent) throw problems.smsBusy();
    return budget;
  }

  /**
   * Erases personal data and removes the account, all or nothing. Sessions, addresses, the
   * wishlist, reviews and the activity profile go with the account row; orders stay, without
   * contact details (the hooks).
   */
  async delete(shopper: Shopper, code: string): Promise<void> {
    const { tenantId, customerId } = shopper;
    const budget = await this.limits.consume(
      `shopper-delete:${tenantId}:${customerId}`,
      TRIES_PER_EMAIL,
    );
    if (!budget.allowed) throw problems.tooManyTries();
    const after = await this.tenantDb.run({ tenantId }, async (tx) => {
      const rows = await tx
        .select({ email: customer.email, phone: customer.loginPhone })
        .from(customer)
        .where(and(eq(customer.tenantId, tenantId), eq(customer.id, customerId)))
        .for('update');
      if (!rows[0]) throw problems.accountNotFound();
      const { email, phone } = rows[0];
      if (!(await this.codes.use(tx, tenantId, (email ?? phone)!, code, 'delete_account'))) {
        return null;
      }
      await this.erasure.check(tx, shopper);
      const cleanUp = await this.erasure.erase(tx, shopper);
      // Codes of its address and number; the `link_*` ones it asked for go with the row.
      await tx.delete(customerToken).where(
        and(
          eq(customerToken.tenantId, tenantId),
          inArray(
            customerToken.identifier,
            [email, phone].filter((v): v is string => v !== null),
          ),
        ),
      );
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
