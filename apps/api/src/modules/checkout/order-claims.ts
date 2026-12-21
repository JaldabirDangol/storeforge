import { Injectable, type OnModuleInit } from '@nestjs/common';
import { order, type TenantTx } from '@storeforge/db';
import { and, eq, isNull, sql } from 'drizzle-orm';
import { ShopperSignInHooks, type VerifiedShopper } from '../customers/index.js';

/**
 * Claiming guest orders at sign-in (roadmap task 22; authentication.md, Issue 5). Runs inside the
 * sign-in transaction, after the code was verified, with the store's tenant set.
 */
@Injectable()
export class OrderClaims implements OnModuleInit {
  constructor(private readonly signIns: ShopperSignInHooks) {}

  onModuleInit(): void {
    this.signIns.register((tx, shopper) => this.claim(tx, shopper));
  }

  /**
   * Gives the shopper this store's orders that have no customer and their email in any letter
   * case. An order that already has a customer is never moved. Row-level security keeps it to the
   * store; the tenant filter says so again. The runtime role may change only `customer_id` and
   * `updated_at` of an order (migration 0020).
   */
  async claim(tx: TenantTx, { tenantId, customerId, email }: VerifiedShopper): Promise<void> {
    // A phone sign-in proves no address. Orders are never claimed by the number typed on them.
    if (!email) return;
    await tx
      .update(order)
      .set({ customerId, updatedAt: new Date() })
      .where(
        and(
          eq(order.tenantId, tenantId),
          isNull(order.customerId),
          eq(sql`lower(${order.email})`, email),
        ),
      );
  }
}
