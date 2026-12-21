import { Inject, Injectable } from '@nestjs/common';
import { APP_CONFIG, type AppConfig } from '../../platform/config/index.js';
import { SMS_PER_IP, SMS_PER_NUMBER } from './limits.js';
import * as problems from './problems.js';
import { ShopperRateLimits, type RateResult } from './rate-limits.js';
import { codeKey, keyDigest } from './secrets.js';

/**
 * The limits on who may make the store text a number, checked before anything is queued (the
 * store-wide budget is checked when it is queued).
 */
@Injectable()
export class PhoneCodeLimits {
  private readonly key: Buffer;

  constructor(
    @Inject(APP_CONFIG) private readonly config: AppConfig,
    private readonly limits: ShopperRateLimits,
  ) {
    this.key = codeKey(config.authSecret);
  }

  /** Text messages are off on this server: phone sign-in does not exist. */
  assertEnabled(): void {
    if (!this.config.sms) throw problems.smsNotAvailable();
  }

  /**
   * `ip.allowed` false means answer 429. `send` false means answer as usual but send nothing: the
   * number had its share, and saying so would help nobody but an abuser.
   */
  async take(
    tenantId: string,
    phone: string,
    ip: string,
  ): Promise<{ ip: RateResult; send: boolean }> {
    const address = keyDigest(this.key, ip);
    let perIp: RateResult = { allowed: true, retryAfterSeconds: 0 };
    for (const { id, rule } of SMS_PER_IP) {
      perIp = await this.limits.consume(`sms-ip-${id}:${address}`, rule);
      if (!perIp.allowed) return { ip: perIp, send: false };
    }
    const number = keyDigest(this.key, phone);
    for (const { id, rule } of SMS_PER_NUMBER) {
      const result = await this.limits.consume(`sms-number-${id}:${tenantId}:${number}`, rule);
      if (!result.allowed) return { ip: perIp, send: false };
    }
    return { ip: perIp, send: true };
  }
}
