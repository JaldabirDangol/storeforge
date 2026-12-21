import { Inject, Injectable } from '@nestjs/common';
import { MAX_PUSH_TOKENS, type PushTokenRegister } from '@storeforge/contracts';
import { createTenantDb, customer, customerPushToken, type TenantDb } from '@storeforge/db';
import { and, desc, eq, notInArray } from 'drizzle-orm';
import type pg from 'pg';
import { PG_POOL } from '../../platform/db/index.js';
import * as problems from './problems.js';
import type { Shopper } from './shopper-sessions.service.js';

/**
 * The shopper app's devices (Expo push tokens) of the signed-in shopper. The owner always comes
 * from the session; a token of another store is another row (row-level security keeps them apart).
 */
@Injectable()
export class PushTokensService {
  private readonly tenantDb: TenantDb;

  constructor(@Inject(PG_POOL) pool: pg.Pool) {
    this.tenantDb = createTenantDb(pool);
  }

  /**
   * Registers a device for the shopper, or renews it. A token another customer of this store
   * registered moves to this one: the device changed hands. Past {@link MAX_PUSH_TOKENS}, the
   * tokens registered longest ago are dropped.
   */
  async register({ tenantId, customerId }: Shopper, input: PushTokenRegister): Promise<void> {
    await this.tenantDb.run({ tenantId }, async (tx) => {
      // One change at a time per shopper, so the limit holds under concurrent registrations.
      const locked = await tx
        .select({ id: customer.id })
        .from(customer)
        .where(and(eq(customer.tenantId, tenantId), eq(customer.id, customerId)))
        .for('update');
      if (!locked[0]) throw problems.accountNotFound();
      const now = new Date();
      await tx
        .insert(customerPushToken)
        .values({
          tenantId,
          customerId,
          token: input.token,
          platform: input.platform,
          createdAt: now,
          updatedAt: now,
        })
        .onConflictDoUpdate({
          target: [customerPushToken.tenantId, customerPushToken.token],
          set: { customerId, platform: input.platform, updatedAt: now },
        });
      const kept = tx
        .select({ id: customerPushToken.id })
        .from(customerPushToken)
        .where(
          and(
            eq(customerPushToken.tenantId, tenantId),
            eq(customerPushToken.customerId, customerId),
          ),
        )
        .orderBy(desc(customerPushToken.updatedAt), desc(customerPushToken.id))
        .limit(MAX_PUSH_TOKENS);
      await tx
        .delete(customerPushToken)
        .where(
          and(
            eq(customerPushToken.tenantId, tenantId),
            eq(customerPushToken.customerId, customerId),
            notInArray(customerPushToken.id, kept),
          ),
        );
    });
  }

  /** Forgets one of the shopper's devices; a token that is not theirs changes nothing. */
  async remove({ tenantId, customerId }: Shopper, token: string): Promise<void> {
    await this.tenantDb.run({ tenantId }, (tx) =>
      tx
        .delete(customerPushToken)
        .where(
          and(
            eq(customerPushToken.tenantId, tenantId),
            eq(customerPushToken.customerId, customerId),
            eq(customerPushToken.token, token),
          ),
        ),
    );
  }
}
