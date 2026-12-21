import { Inject, Injectable } from '@nestjs/common';
import {
  customerToken,
  enqueueOutbox,
  tenantSettings,
  uuidv7,
  type CustomerCodePurpose,
  type TenantTx,
} from '@storeforge/db';
import { and, eq } from 'drizzle-orm';
import { APP_CONFIG, type AppConfig } from '../../platform/config/index.js';
import { ShopperClock } from './clock.js';
import { CODE_MAX_ATTEMPTS, CODE_TTL_MS } from './limits.js';
import { codeKey, codeMac, macEquals, newCode } from './secrets.js';

const MAIL_KIND = { sign_in: 'shopper-code', delete_account: 'shopper-delete-code' } as const;

/**
 * The 6-digit codes mailed to shoppers. One live code per address and purpose; only its HMAC is
 * stored. The callers count requests and tries (rate limits), this only keeps the code itself.
 */
@Injectable()
export class ShopperCodes {
  private readonly key: Buffer;

  constructor(
    @Inject(APP_CONFIG) config: AppConfig,
    private readonly clock: ShopperClock,
  ) {
    this.key = codeKey(config.authSecret);
  }

  /** Replaces the address's code of this purpose and queues the mail, in the caller's transaction. */
  async issue(
    tx: TenantTx,
    tenantId: string,
    email: string,
    purpose: CustomerCodePurpose,
  ): Promise<void> {
    const code = newCode();
    const id = uuidv7();
    const now = this.clock.now();
    const fresh = {
      id,
      codeMac: codeMac(this.key, tenantId, id, code),
      expiresAt: new Date(now + CODE_TTL_MS),
      attempts: 0,
      consumedAt: null,
      createdAt: new Date(now),
    };
    await tx
      .insert(customerToken)
      .values({ tenantId, email, purpose, ...fresh })
      .onConflictDoUpdate({
        target: [customerToken.tenantId, customerToken.email, customerToken.purpose],
        set: fresh,
      });
    const settings = await tx
      .select({ storeName: tenantSettings.storeName })
      .from(tenantSettings)
      .limit(1);
    await enqueueOutbox(tx, {
      kind: MAIL_KIND[purpose],
      tenantId,
      payload: {
        to: email,
        code,
        ...(settings[0] ? { businessName: settings[0].storeName } : {}),
      },
    });
  }

  /**
   * True when the code is the live one of this address and purpose; a code works once. A wrong
   * try returns rather than throws, so that the caller can commit its count.
   */
  async use(
    tx: TenantTx,
    tenantId: string,
    email: string,
    code: string,
    purpose: CustomerCodePurpose,
  ): Promise<boolean> {
    const now = this.clock.now();
    // Locked: concurrent tries are counted one after another.
    const rows = await tx
      .select()
      .from(customerToken)
      .where(
        and(
          eq(customerToken.tenantId, tenantId),
          eq(customerToken.email, email),
          eq(customerToken.purpose, purpose),
        ),
      )
      .for('update');
    const live = rows[0];
    if (
      !live ||
      live.consumedAt ||
      live.expiresAt.getTime() <= now ||
      live.attempts >= CODE_MAX_ATTEMPTS
    ) {
      return false;
    }
    const right = macEquals(live.codeMac, codeMac(this.key, tenantId, live.id, code));
    const attempts = right ? live.attempts : live.attempts + 1;
    await tx
      .update(customerToken)
      .set({
        attempts,
        consumedAt: right || attempts >= CODE_MAX_ATTEMPTS ? new Date(now) : null,
      })
      .where(and(eq(customerToken.tenantId, tenantId), eq(customerToken.id, live.id)));
    return right;
  }
}
