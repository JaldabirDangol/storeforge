import { rateLimit, uuidv7, type Db, type TenantTx } from '@storeforge/db';
import { sql } from 'drizzle-orm';

/** SMS_HOURLY_LIMIT and SMS_DAILY_LIMIT: the most texts one store may queue. */
export interface SmsLimits {
  hourlyLimit: number;
  dailyLimit: number;
}

async function count(tx: Db | TenantTx, key: string, seconds: number, now: number) {
  const windowStart = now - seconds * 1000;
  const rows = await tx
    .insert(rateLimit)
    .values({ id: uuidv7(), key, count: 1, lastRequest: now })
    .onConflictDoUpdate({
      target: rateLimit.key,
      set: {
        count: sql`case when ${rateLimit.lastRequest} <= ${windowStart} then 1 else ${rateLimit.count} + 1 end`,
        lastRequest: sql`case when ${rateLimit.lastRequest} <= ${windowStart} then ${now} else ${rateLimit.lastRequest} end`,
      },
    })
    .returning({ count: rateLimit.count });
  return rows[0]!.count;
}

/**
 * Takes one text from the store's budget, the cost ceiling against SMS pumping: every text the api
 * queues goes through here. False when the hour's or the day's is used up. Run it in the
 * transaction that queues the message.
 */
export async function takeSmsBudget(
  tx: Db | TenantTx,
  tenantId: string,
  limits: SmsLimits,
  now: number = Date.now(),
): Promise<boolean> {
  if ((await count(tx, `sms-hour:${tenantId}`, 60 * 60, now)) > limits.hourlyLimit) return false;
  return (await count(tx, `sms-day:${tenantId}`, 24 * 60 * 60, now)) <= limits.dailyLimit;
}
