import { Injectable } from '@nestjs/common';
import type { TenantTx } from '@storeforge/db';

export interface DiscountSourceContext {
  tenantId: string;
  currency: string;
  /** Null for a guest. */
  customerId: string | null;
  /** The quote or checkout request body, for the source's own fields. */
  request: object;
  /** What the items still cost after offers, the code and earlier sources. */
  amount: number;
}

/**
 * Another way to pay less (loyalty points, a referral credit). Registered by its own module; it is
 * asked after offers and the discount code, inside the caller's transaction.
 */
export interface DiscountSource {
  /** Stored as the `kind` of the order's discount entry. */
  key: string;
  /** What it would take off now; null when it does not apply. Reads only. */
  quote(tx: TenantTx, ctx: DiscountSourceContext): Promise<{ name: string; amount: number } | null>;
  /** Uses it for the order; `amount` is what was actually taken off. Throw to refuse the order. */
  redeem(
    tx: TenantTx,
    ctx: DiscountSourceContext & { orderId: string; amount: number },
  ): Promise<void>;
  /** The order was cancelled: give it back. Called once. */
  release(tx: TenantTx, orderId: string): Promise<void>;
}

@Injectable()
export class DiscountSources {
  private readonly sources: DiscountSource[] = [];

  register(source: DiscountSource): void {
    this.sources.push(source);
  }

  all(): readonly DiscountSource[] {
    return this.sources;
  }
}
