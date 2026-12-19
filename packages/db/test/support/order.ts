import { order } from '../../src/schema/index.js';
import type { TenantTx } from '../../src/tenant-db.js';

/** A minimal valid order: 100 NPR, no discount, free delivery. */
export const orderRow = (tenantId: string, id: string, number = 1) => ({
  tenantId,
  id,
  number,
  email: 'buyer@shop.test',
  name: 'Buyer',
  phone: '9800000000',
  province: 'Bagmati',
  district: 'Kathmandu',
  municipality: 'Kathmandu',
  street: 'Ward 1',
  deliveryZoneName: 'Valley',
  deliveryRateName: 'Standard',
  currency: 'NPR',
  subtotal: 100,
  discountAmount: 0,
  deliveryAmount: 0,
  total: 100,
  accessTokenHash: '0'.repeat(64),
});

export const insertOrder = (tx: TenantTx, tenantId: string, id: string, number?: number) =>
  tx.insert(order).values(orderRow(tenantId, id, number));
