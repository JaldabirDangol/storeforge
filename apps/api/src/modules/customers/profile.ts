import type { ShopperProfile } from '@storeforge/contracts';
import type { customer } from '@storeforge/db';

export function toProfile(row: typeof customer.$inferSelect): ShopperProfile {
  return {
    id: row.id,
    email: row.email,
    name: row.name,
    phone: row.phone,
    signInPhone: row.loginPhone,
    smsOrderUpdates: row.smsOrderUpdates,
    createdAt: row.createdAt.toISOString(),
  };
}
