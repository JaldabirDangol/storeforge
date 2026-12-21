import { Inject, Injectable, Logger } from '@nestjs/common';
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
import { takeSmsBudget } from '../../platform/sms/index.js';
import { ShopperClock } from './clock.js';
import { CODE_MAX_ATTEMPTS, CODE_TTL_MS } from './limits.js';
import { codeKey, codeMac, macEquals, newCode } from './secrets.js';

/** A `+977` mobile number; anything else is an email address. */
export const isPhone = (identifier: string) => identifier.startsWith('+');

/**
 * The 6-digit codes mailed or texted to shoppers. One live code per identifier and purpose; only
 * its HMAC is stored. The callers count requests and tries (rate limits), this only keeps the code
 * itself and the store's text message budget.
 */
@Injectable()
export class ShopperCodes {
  private readonly key: Buffer;
  private readonly logger = new Logger('ShopperCodes');

  constructor(
    @Inject(APP_CONFIG) private readonly config: AppConfig,
    private readonly clock: ShopperClock,
  ) {
    this.key = codeKey(config.authSecret);
  }

  /**
   * Replaces the identifier's code of this purpose and queues the mail or text, in the caller's
   * transaction. `customerId` binds a `link_*` code to the account that asked. False when the
   * store's text budget is used up (or SMS is off): nothing is stored or sent.
   */
  async issue(
    tx: TenantTx,
    tenantId: string,
    identifier: string,
    purpose: CustomerCodePurpose,
    customerId: string | null = null,
  ): Promise<boolean> {
    const now = this.clock.now();
    const sms = isPhone(identifier);
    if (sms) {
      if (!this.config.sms) return false;
      if (!(await takeSmsBudget(tx, tenantId, this.config.sms, now))) {
        this.logger.warn({ msg: 'text message budget used up; code not sent', tenantId });
        return false;
      }
    }
    const code = newCode();
    const id = uuidv7();
    const expiresAt = new Date(now + CODE_TTL_MS);
    const fresh = {
      id,
      customerId,
      codeMac: codeMac(this.key, tenantId, id, code),
      expiresAt,
      attempts: 0,
      consumedAt: null,
      createdAt: new Date(now),
    };
    await tx
      .insert(customerToken)
      .values({ tenantId, identifier, purpose, ...fresh })
      .onConflictDoUpdate({
        target: [customerToken.tenantId, customerToken.identifier, customerToken.purpose],
        set: fresh,
      });
    const settings = await tx
      .select({ storeName: tenantSettings.storeName })
      .from(tenantSettings)
      .limit(1);
    const payload = {
      to: identifier,
      code,
      ...(settings[0] ? { businessName: settings[0].storeName } : {}),
    };
    if (sms) {
      await enqueueOutbox(tx, {
        kind: 'sms-code',
        tenantId,
        payload: {
          ...payload,
          purpose: purpose === 'link_email' ? 'sign_in' : purpose,
          expiresAt: expiresAt.toISOString(),
        },
      });
      return true;
    }
    await enqueueOutbox(tx, {
      kind: purpose === 'delete_account' ? 'shopper-delete-code' : 'shopper-code',
      tenantId,
      payload: { ...payload, ...(purpose === 'link_email' ? { purpose } : {}) },
    });
    return true;
  }

  /**
   * True when the code is the live one of this identifier and purpose (and, for a `link_*` code,
   * of this account); a code works once. A wrong try returns rather than throws, so that the
   * caller can commit its count.
   */
  async use(
    tx: TenantTx,
    tenantId: string,
    identifier: string,
    code: string,
    purpose: CustomerCodePurpose,
    customerId: string | null = null,
  ): Promise<boolean> {
    const now = this.clock.now();
    // Locked: concurrent tries are counted one after another.
    const rows = await tx
      .select()
      .from(customerToken)
      .where(
        and(
          eq(customerToken.tenantId, tenantId),
          eq(customerToken.identifier, identifier),
          eq(customerToken.purpose, purpose),
        ),
      )
      .for('update');
    const live = rows[0];
    if (
      !live ||
      live.customerId !== customerId ||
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
