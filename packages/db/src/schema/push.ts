import { sql } from 'drizzle-orm';
import {
  check,
  foreignKey,
  index,
  primaryKey,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';
import { uuidv7 } from '../uuidv7.js';
import { customer } from './customers.js';
import { tenantTable } from './tenant-table.js';

export const PUSH_PLATFORMS = ['ios', 'android'] as const;
export type PushPlatform = (typeof PUSH_PLATFORMS)[number];

const at = (name: string) => timestamp(name, { withTimezone: true, mode: 'date' });

/**
 * The Expo push tokens of a shopper's devices (migration 0048): where order updates are pushed
 * when the shopper app is installed. A token belongs to one customer of a store at a time
 * (`customer_push_token_token_key`): registering it again from another account of the same store
 * moves it, since the device changed hands. Deleting the customer deletes their tokens.
 *
 * The api reads and writes them for the signed-in shopper; the worker reads them to send a push
 * and deletes those Expo reports as `DeviceNotRegistered`, always with the row's tenant set.
 */
export const customerPushToken = tenantTable(
  'customer_push_token',
  {
    id: uuid('id')
      .notNull()
      .$defaultFn(() => uuidv7()),
    customerId: uuid('customer_id').notNull(),
    /** `ExponentPushToken[...]` or `ExpoPushToken[...]`, as the app got it from Expo. */
    token: text('token').notNull(),
    platform: text('platform').$type<PushPlatform>().notNull(),
    createdAt: at('created_at').notNull().defaultNow(),
    /** Set again by every registration; the oldest token of a shopper goes first at the limit. */
    updatedAt: at('updated_at').notNull().defaultNow(),
  },
  (t) => [
    primaryKey({ name: 'customer_push_token_pkey', columns: [t.tenantId, t.id] }),
    uniqueIndex('customer_push_token_token_key').on(t.tenantId, t.token),
    index('customer_push_token_customer_idx').on(t.tenantId, t.customerId),
    foreignKey({
      name: 'customer_push_token_customer_fk',
      columns: [t.tenantId, t.customerId],
      foreignColumns: [customer.tenantId, customer.id],
    }).onDelete('cascade'),
    check(
      'customer_push_token_token_check',
      sql`${t.token} ~ '^(ExponentPushToken|ExpoPushToken)\\[[A-Za-z0-9_-]+\\]$' AND char_length(${t.token}) <= 200`,
    ),
    check('customer_push_token_platform_check', sql`${t.platform} IN ('ios', 'android')`),
  ],
);
