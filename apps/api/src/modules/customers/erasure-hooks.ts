import { Injectable } from '@nestjs/common';
import type { TenantTx } from '@storeforge/db';
import type { Shopper } from './shopper-sessions.service.js';

/** What a module holding a shopper's personal data does when the account is deleted. */
export interface ShopperErasureHook {
  /** Throws a problem when the account cannot be deleted yet. */
  check(tx: TenantTx, shopper: Shopper): Promise<void>;
  /**
   * Removes or blanks the personal data, after {@link check} passed in the same transaction. What
   * cannot be rolled back, such as deleting files, is returned and runs after the commit.
   */
  erase(tx: TenantTx, shopper: Shopper): Promise<void | AfterErasure>;
}

export type AfterErasure = () => Promise<void>;

/**
 * The seam for account deletion, like `ShopperSignInHooks` for sign-in. Rows that reference the
 * customer with `ON DELETE CASCADE` need no hook. Register from the module's `onModuleInit`.
 */
@Injectable()
export class ShopperErasureHooks {
  private readonly hooks: ShopperErasureHook[] = [];

  register(hook: ShopperErasureHook): void {
    this.hooks.push(hook);
  }

  async check(tx: TenantTx, shopper: Shopper): Promise<void> {
    for (const hook of this.hooks) await hook.check(tx, shopper);
  }

  async erase(tx: TenantTx, shopper: Shopper): Promise<AfterErasure[]> {
    const after: AfterErasure[] = [];
    for (const hook of this.hooks) {
      const run = await hook.erase(tx, shopper);
      if (run) after.push(run);
    }
    return after;
  }
}
