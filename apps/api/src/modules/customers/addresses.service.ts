import { Inject, Injectable } from '@nestjs/common';
import {
  MAX_SAVED_ADDRESSES,
  type SavedAddress,
  type SavedAddressCreate,
  type SavedAddressList,
  type SavedAddressUpdate,
} from '@storeforge/contracts';
import {
  createTenantDb,
  customer,
  customerAddress,
  type TenantDb,
  type TenantTx,
} from '@storeforge/db';
import { and, desc, eq } from 'drizzle-orm';
import type pg from 'pg';
import { PG_POOL } from '../../platform/db/index.js';
import { auditCustomer } from './audit.js';
import * as problems from './problems.js';
import type { Shopper } from './shopper-sessions.service.js';

type Row = typeof customerAddress.$inferSelect;

/** The shopper's saved delivery addresses. The owner always comes from the session. */
@Injectable()
export class AddressesService {
  private readonly tenantDb: TenantDb;

  constructor(@Inject(PG_POOL) pool: pg.Pool) {
    this.tenantDb = createTenantDb(pool);
  }

  async list(shopper: Shopper): Promise<SavedAddressList> {
    const rows = await this.tenantDb.run({ tenantId: shopper.tenantId }, (tx) =>
      this.rows(tx, shopper),
    );
    return { data: rows.map(toAddress) };
  }

  create(shopper: Shopper, input: SavedAddressCreate): Promise<SavedAddress> {
    const { tenantId, customerId } = shopper;
    return this.change(shopper, async (tx, rows) => {
      if (rows.length >= MAX_SAVED_ADDRESSES) {
        throw problems.tooManyAddresses(MAX_SAVED_ADDRESSES);
      }
      const { isDefault, landmark, ...fields } = input;
      const becomesDefault = isDefault === true || rows.length === 0;
      if (becomesDefault) await this.clearDefault(tx, shopper);
      const [row] = await tx
        .insert(customerAddress)
        .values({
          tenantId,
          customerId,
          ...fields,
          landmark: landmark ?? null,
          isDefault: becomesDefault,
        })
        .returning();
      await auditCustomer(tx, tenantId, 'customer.address_added', customerId);
      return toAddress(row!);
    });
  }

  update(shopper: Shopper, id: string, input: SavedAddressUpdate): Promise<SavedAddress> {
    const { tenantId, customerId } = shopper;
    return this.change(shopper, async (tx, rows) => {
      const found = rows.find((r) => r.id === id);
      if (!found) throw problems.addressNotFound();
      if (Object.keys(input).length === 0) return toAddress(found);
      if (input.isDefault) await this.clearDefault(tx, shopper);
      const [row] = await tx
        .update(customerAddress)
        .set(input)
        .where(this.one(shopper, id))
        .returning();
      await auditCustomer(tx, tenantId, 'customer.address_updated', customerId);
      return toAddress(row!);
    });
  }

  /** Removing the default makes the newest remaining address the default. */
  async remove(shopper: Shopper, id: string): Promise<void> {
    const { tenantId, customerId } = shopper;
    await this.change(shopper, async (tx, rows) => {
      const found = rows.find((r) => r.id === id);
      if (!found) throw problems.addressNotFound();
      await tx.delete(customerAddress).where(this.one(shopper, id));
      const next = found.isDefault ? rows.find((r) => r.id !== id) : undefined;
      if (next) {
        await tx.update(customerAddress).set({ isDefault: true }).where(this.one(shopper, next.id));
      }
      await auditCustomer(tx, tenantId, 'customer.address_removed', customerId);
    });
  }

  /** One change at a time per shopper: the customer row is locked first. */
  private change<T>(shopper: Shopper, apply: (tx: TenantTx, rows: Row[]) => Promise<T>) {
    const { tenantId, customerId } = shopper;
    return this.tenantDb.run({ tenantId }, async (tx) => {
      const locked = await tx
        .select({ id: customer.id })
        .from(customer)
        .where(and(eq(customer.tenantId, tenantId), eq(customer.id, customerId)))
        .for('update');
      if (!locked[0]) throw problems.accountNotFound();
      return apply(tx, await this.rows(tx, shopper));
    });
  }

  /** The default first, then the newest. */
  private rows(tx: TenantTx, { tenantId, customerId }: Shopper): Promise<Row[]> {
    return tx
      .select()
      .from(customerAddress)
      .where(
        and(eq(customerAddress.tenantId, tenantId), eq(customerAddress.customerId, customerId)),
      )
      .orderBy(desc(customerAddress.isDefault), desc(customerAddress.id));
  }

  private one({ tenantId, customerId }: Shopper, id: string) {
    return and(
      eq(customerAddress.tenantId, tenantId),
      eq(customerAddress.customerId, customerId),
      eq(customerAddress.id, id),
    );
  }

  private async clearDefault(tx: TenantTx, { tenantId, customerId }: Shopper): Promise<void> {
    await tx
      .update(customerAddress)
      .set({ isDefault: false })
      .where(
        and(
          eq(customerAddress.tenantId, tenantId),
          eq(customerAddress.customerId, customerId),
          eq(customerAddress.isDefault, true),
        ),
      );
  }
}

function toAddress(row: Row): SavedAddress {
  return {
    id: row.id,
    name: row.name,
    phone: row.phone,
    province: row.province,
    district: row.district,
    municipality: row.municipality,
    street: row.street,
    landmark: row.landmark,
    isDefault: row.isDefault,
  };
}
