import { Injectable, type OnModuleInit } from '@nestjs/common';
import { order, payment, paymentAttempt, refund, type TenantTx } from '@storeforge/db';
import { and, eq, inArray, isNull, or, sql } from 'drizzle-orm';
import { randomBytes } from 'node:crypto';
import { ShopperErasureHooks, type Shopper } from '../customers/index.js';
import { ERASED_EMAIL } from '../notifications/index.js';
import { ReturnErasure } from '../returns/index.js';
import { SupportErasure } from '../support/index.js';
import * as problems from './problems.js';

/** What stands where a contact detail was, on the orders of a deleted account. */
export const ERASED = {
  email: ERASED_EMAIL,
  name: 'Deleted customer',
  removed: '-',
} as const;

/**
 * Orders on account deletion. They are the shop's accounting record, so numbers, dates, lines,
 * amounts, payments, province and district stay; who ordered and where to is removed. An order
 * not yet delivered or not yet paid for, an open return,
 * a payment under way, or a refund still owed, needs those details, so deletion
 * waits for it.
 */
@Injectable()
export class OrderErasure implements OnModuleInit {
  constructor(
    private readonly erasures: ShopperErasureHooks,
    private readonly returns: ReturnErasure,
    private readonly support: SupportErasure,
  ) {}

  onModuleInit(): void {
    this.erasures.register({
      check: (tx, shopper) => this.check(tx, shopper),
      erase: (tx, shopper) => this.erase(tx, shopper),
    });
  }

  private async check(tx: TenantTx, shopper: Shopper): Promise<void> {
    // Locked, so staff cannot move an order on while it is being erased.
    const orders = await tx
      .select({ id: order.id, status: order.status })
      .from(order)
      .where(this.theirs(shopper))
      .for('update');
    if (orders.length === 0) return;
    // A shipped order stays `confirmed` until its parcel is delivered.
    if (orders.some((o) => o.status === 'pending' || o.status === 'confirmed')) {
      throw problems.openOrders();
    }
    // Delivered, with the money still to come in, for example cash not yet recorded.
    const unpaid = await tx
      .select({ id: payment.id })
      .from(payment)
      .where(
        and(
          inArray(
            payment.orderId,
            orders.filter((o) => o.status !== 'cancelled').map((o) => o.id),
          ),
          eq(payment.status, 'pending'),
        ),
      )
      .limit(1);
    if (unpaid.length > 0) throw problems.openOrders();
    const owed = await tx
      .select({ id: refund.id })
      .from(refund)
      .where(
        and(
          inArray(
            refund.orderId,
            orders.map((o) => o.id),
          ),
          isNull(refund.paidAt),
        ),
      )
      .limit(1);
    if (owed.length > 0) throw problems.openOrders();
    // A payment still under way, or one waiting for staff, may mean money owed back, even on a
    // cancelled order.
    const paying = await tx
      .select({ id: paymentAttempt.id })
      .from(paymentAttempt)
      .where(
        and(
          inArray(
            paymentAttempt.orderId,
            orders.map((o) => o.id),
          ),
          inArray(paymentAttempt.status, ['open', 'review']),
        ),
      )
      .limit(1);
    if (paying.length > 0) throw problems.openOrders();
    if (
      await this.returns.hasOpen(
        tx,
        orders.map((o) => o.id),
      )
    ) {
      throw problems.openOrders();
    }
  }

  private async erase(tx: TenantTx, shopper: Shopper) {
    // First: once the orders are blanked they are no longer found as the shopper's.
    const orders = await tx.select({ id: order.id }).from(order).where(this.theirs(shopper));
    await this.support.erase(
      tx,
      orders.map((o) => o.id),
    );
    const cleanUp = await this.returns.erase(
      tx,
      shopper.tenantId,
      orders.map((o) => o.id),
    );
    await tx
      .update(order)
      .set({
        customerId: null,
        email: ERASED.email,
        name: ERASED.name,
        phone: ERASED.removed,
        municipality: ERASED.removed,
        street: ERASED.removed,
        landmark: null,
        // The emailed status link stops working: nothing hashes to this.
        accessTokenHash: sql`encode(sha256(${randomBytes(32)}), 'hex')`,
        updatedAt: new Date(),
      })
      .where(this.theirs(shopper));
    return cleanUp;
  }

  /** Orders on the account, and guest orders placed with its address. */
  private theirs({ tenantId, customerId, email }: Shopper) {
    return and(
      eq(order.tenantId, tenantId),
      or(
        eq(order.customerId, customerId),
        email ? and(isNull(order.customerId), eq(sql`lower(${order.email})`, email)) : undefined,
      ),
    );
  }
}
