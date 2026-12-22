import { Logger, type LoggerService } from '@nestjs/common';
import { createTenantDb, customerPushToken, type OutboxPayload } from '@storeforge/db';
import { and, eq, inArray } from 'drizzle-orm';
import type pg from 'pg';
import type { PushClient, PushDeliverer } from '../../platform/push/index.js';

/** Expo's answer for a token that no longer reaches an installed app. */
const GONE = 'DeviceNotRegistered';

/**
 * The worker's side of `push-order` rows: finds the devices of the row's customer (`to`) under the
 * row's tenant, sends the notice to each, and deletes the tokens Expo reports as
 * `DeviceNotRegistered`. A customer with no device left gets nothing, which is not a failure.
 * Other refusals of single messages are logged, not retried: the others were delivered. `pool`
 * connects as app_worker.
 */
export function createPushDelivery(
  pool: pg.Pool,
  client: PushClient,
  logger: Pick<LoggerService, 'log' | 'warn'> = new Logger('Push'),
): PushDeliverer {
  const tenantDb = createTenantDb(pool);
  return {
    async deliver(tenantId: string, payload: OutboxPayload): Promise<void> {
      const notice = payload.push;
      if (!notice) throw new Error('a push row without its notice');
      const devices = await tenantDb.run({ tenantId }, (tx) =>
        tx
          .select({ token: customerPushToken.token })
          .from(customerPushToken)
          .where(
            and(
              eq(customerPushToken.tenantId, tenantId),
              eq(customerPushToken.customerId, payload.to),
            ),
          ),
      );
      if (devices.length === 0) return;
      const tickets = await client.send(devices.map(({ token }) => ({ to: token, ...notice })));
      const gone = devices.filter((_, i) => {
        const ticket = tickets[i];
        return ticket !== undefined && !ticket.ok && ticket.error === GONE;
      });
      const refused = tickets.filter((t) => !t.ok).length - gone.length;
      if (gone.length > 0) {
        await tenantDb.run({ tenantId }, (tx) =>
          tx.delete(customerPushToken).where(
            and(
              eq(customerPushToken.tenantId, tenantId),
              inArray(
                customerPushToken.token,
                gone.map((d) => d.token),
              ),
            ),
          ),
        );
      }
      const fields = { tenantId, devices: devices.length, removed: gone.length, refused };
      if (refused > 0) logger.warn({ msg: 'push partly refused', ...fields });
      else logger.log({ msg: 'push handed to expo', ...fields });
    },
  };
}
