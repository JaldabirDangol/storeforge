import { Injectable } from '@nestjs/common';
import type { TenantTx } from '@storeforge/db';

/** A shopper who has just proved who they are, in the store they signed in to. */
export interface VerifiedShopper {
  tenantId: string;
  customerId: string;
  /** The address just proven, lower-case; null when a phone number was what was proven. */
  email: string | null;
  /** A cookie of the sign-in request, for example the guest cart's. */
  cookie(name: string): string | undefined;
}

/**
 * Work a module does when a shopper signs in. It runs inside the sign-in transaction, with the
 * store's tenant set: if it throws, nothing happens and the code stays usable.
 */
export type ShopperSignInHook = (tx: TenantTx, shopper: VerifiedShopper) => Promise<void>;

/**
 * The seam for claiming guest orders (the checkout module's `OrderClaims`) and merging a guest
 * cart (task 20). Register from the module's `onModuleInit`; this module knows nothing about
 * orders or carts.
 *
 * ```ts
 * constructor(private readonly signIns: ShopperSignInHooks) {}
 *
 * onModuleInit() {
 *   this.signIns.register(async (tx, { customerId, email }) => {
 *     await tx.update(order).set({ customerId })
 *       .where(and(isNull(order.customerId), eq(sql`lower(${order.email})`, email)));
 *   });
 * }
 * ```
 *
 * Claim rules (docs/security/authentication.md): only orders with no customer, only the same
 * email in any letter case, only this store (row-level security sees to that). A hook only ever
 * runs after a code was verified, so nothing is claimed before that.
 *
 * Order history is the checkout module's own route (`store/me/orders`): `@ShopperRoute()` with
 * `@CurrentShopper()`, filtering by `customerId`.
 */
@Injectable()
export class ShopperSignInHooks {
  private readonly hooks: ShopperSignInHook[] = [];

  register(hook: ShopperSignInHook): void {
    this.hooks.push(hook);
  }

  async run(tx: TenantTx, shopper: VerifiedShopper): Promise<void> {
    for (const hook of this.hooks) await hook(tx, shopper);
  }
}
