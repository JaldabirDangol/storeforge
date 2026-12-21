import { Inject, Injectable } from '@nestjs/common';
import type { ShopperProfile, ShopperProfileUpdate } from '@storeforge/contracts';
import { createTenantDb, customer, type TenantDb } from '@storeforge/db';
import { and, eq } from 'drizzle-orm';
import type pg from 'pg';
import { PG_POOL } from '../../platform/db/index.js';
import { ProblemException } from '../../platform/http/index.js';
import { auditCustomer } from './audit.js';
import { toProfile } from './profile.js';
import type { Shopper } from './shopper-sessions.service.js';

const notFound = () => new ProblemException({ status: 404, code: 'NOT_FOUND', title: 'Not Found' });

/** The signed-in shopper's own profile. The id always comes from the session, never the request. */
@Injectable()
export class CustomersService {
  private readonly tenantDb: TenantDb;

  constructor(@Inject(PG_POOL) pool: pg.Pool) {
    this.tenantDb = createTenantDb(pool);
  }

  async profile({ tenantId, customerId }: Shopper): Promise<ShopperProfile> {
    const rows = await this.tenantDb.run({ tenantId }, (tx) =>
      tx
        .select()
        .from(customer)
        .where(and(eq(customer.tenantId, tenantId), eq(customer.id, customerId)))
        .limit(1),
    );
    if (!rows[0]) throw notFound();
    return toProfile(rows[0]);
  }

  async update(shopper: Shopper, changes: ShopperProfileUpdate): Promise<ShopperProfile> {
    const fields = (['name', 'phone', 'smsOrderUpdates'] as const).filter(
      (f) => changes[f] !== undefined,
    );
    if (fields.length === 0) return this.profile(shopper);
    const { tenantId, customerId } = shopper;
    return this.tenantDb.run({ tenantId }, async (tx) => {
      const rows = await tx
        .update(customer)
        .set({
          name: changes.name,
          phone: changes.phone,
          smsOrderUpdates: changes.smsOrderUpdates,
        })
        .where(and(eq(customer.tenantId, tenantId), eq(customer.id, customerId)))
        .returning();
      if (!rows[0]) throw notFound();
      await auditCustomer(tx, tenantId, 'customer.profile_updated', customerId, { fields });
      return toProfile(rows[0]);
    });
  }
}
