import { Inject, Injectable } from '@nestjs/common';
import {
  MAX_SHIPPING_ZONES,
  type ShippingRateInput,
  type ShippingZone,
  type ShippingZoneCreate,
  type ShippingZoneList,
  type ShippingZoneUpdate,
} from '@storeforge/contracts';
import {
  createTenantDb,
  shippingRate,
  shippingZone,
  tenantSettings,
  uuidv7,
  type TenantDb,
  type TenantTx,
} from '@storeforge/db';
import { asc, count, eq, inArray } from 'drizzle-orm';
import type pg from 'pg';
import type { TenantContextOf } from '../../platform/auth/index.js';
import { PG_POOL } from '../../platform/db/index.js';
import { audit } from './audit.js';
import { conflict, mapConstraintError, notFound, unprocessable } from './problems.js';

type ZoneRow = typeof shippingZone.$inferSelect;
type RateRow = typeof shippingRate.$inferSelect;

const NAME_TAKEN = conflict(
  'NAME_TAKEN',
  'Zone name already in use',
  'Another delivery zone already uses this name.',
);
const ZONE_CONSTRAINTS = { shipping_zone_name_key: NAME_TAKEN };

function toZone(row: ZoneRow, rates: RateRow[], currency: string): ShippingZone {
  return {
    id: row.id,
    name: row.name,
    regions: row.regions,
    position: row.position,
    active: row.active,
    rates: rates
      .filter((r) => r.zoneId === row.id)
      .sort((a, b) => a.position - b.position)
      .map((r) => ({
        id: r.id,
        name: r.name,
        amount: { amount: r.amount, currency },
        position: r.position,
        active: r.active,
      })),
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

/** Delivery zones and their flat rates (roadmap task 28; checkout, task 21, prices from them). */
@Injectable()
export class ShippingService {
  private readonly tenantDb: TenantDb;

  constructor(@Inject(PG_POOL) pool: pg.Pool) {
    this.tenantDb = createTenantDb(pool);
  }

  private async currency(tx: TenantTx): Promise<string> {
    const [settings] = await tx.select({ currency: tenantSettings.currency }).from(tenantSettings);
    if (!settings) throw conflict('STORE_NOT_CONFIGURED', 'The store has no settings yet');
    return settings.currency;
  }

  private async load(tx: TenantTx, id: string, currency: string): Promise<ShippingZone> {
    const [zone] = await tx.select().from(shippingZone).where(eq(shippingZone.id, id));
    if (!zone) throw notFound('Delivery zone');
    const rates = await tx.select().from(shippingRate).where(eq(shippingRate.zoneId, id));
    return toZone(zone, rates, currency);
  }

  async list(ctx: TenantContextOf): Promise<ShippingZoneList> {
    return this.tenantDb.run(ctx, async (tx) => {
      const currency = await this.currency(tx);
      const zones = await tx
        .select()
        .from(shippingZone)
        .orderBy(asc(shippingZone.position), asc(shippingZone.name), asc(shippingZone.id));
      const rates = zones.length
        ? await tx
            .select()
            .from(shippingRate)
            .where(
              inArray(
                shippingRate.zoneId,
                zones.map((z) => z.id),
              ),
            )
        : [];
      return { items: zones.map((z) => toZone(z, rates, currency)) };
    });
  }

  get(ctx: TenantContextOf, id: string): Promise<ShippingZone> {
    return this.tenantDb.run(ctx, async (tx) => this.load(tx, id, await this.currency(tx)));
  }

  async create(ctx: TenantContextOf, input: ShippingZoneCreate): Promise<ShippingZone> {
    try {
      return await this.tenantDb.run(ctx, async (tx) => {
        const currency = await this.currency(tx);
        assertRates(input.rates ?? [], currency);
        const [{ n } = { n: 0 }] = await tx.select({ n: count() }).from(shippingZone);
        if (n >= MAX_SHIPPING_ZONES) {
          throw conflict(
            'LIMIT_REACHED',
            'Too many delivery zones',
            `At most ${MAX_SHIPPING_ZONES}.`,
          );
        }
        const id = uuidv7();
        await tx.insert(shippingZone).values({
          tenantId: ctx.tenantId,
          id,
          name: input.name,
          regions: dedupe(input.regions ?? []),
          ...(input.position !== undefined ? { position: input.position } : {}),
          ...(input.active !== undefined ? { active: input.active } : {}),
        });
        await this.insertRates(tx, ctx, id, input.rates ?? []);
        await audit(tx, ctx, 'shipping_zone.create', 'shipping_zone', id, { name: input.name });
        return this.load(tx, id, currency);
      });
    } catch (err) {
      return mapConstraintError(err, ZONE_CONSTRAINTS);
    }
  }

  async update(ctx: TenantContextOf, id: string, input: ShippingZoneUpdate): Promise<ShippingZone> {
    try {
      return await this.tenantDb.run(ctx, async (tx) => {
        const currency = await this.currency(tx);
        const [zone] = await tx
          .select()
          .from(shippingZone)
          .where(eq(shippingZone.id, id))
          .for('update');
        if (!zone) throw notFound('Delivery zone');
        const { rates, regions, ...fields } = input;
        if (rates) {
          assertRates(rates, currency);
          await this.replaceRates(tx, ctx, id, rates);
        }
        await tx
          .update(shippingZone)
          .set({
            ...fields,
            ...(regions ? { regions: dedupe(regions) } : {}),
            updatedAt: new Date(),
          })
          .where(eq(shippingZone.id, id));
        await audit(tx, ctx, 'shipping_zone.update', 'shipping_zone', id, {
          fields: Object.keys(input),
        });
        return this.load(tx, id, currency);
      });
    } catch (err) {
      return mapConstraintError(err, ZONE_CONSTRAINTS);
    }
  }

  async remove(ctx: TenantContextOf, id: string): Promise<void> {
    await this.tenantDb.run(ctx, async (tx) => {
      const [row] = await tx
        .delete(shippingZone)
        .where(eq(shippingZone.id, id))
        .returning({ name: shippingZone.name });
      if (!row) throw notFound('Delivery zone');
      await audit(tx, ctx, 'shipping_zone.delete', 'shipping_zone', id, { name: row.name });
    });
  }

  private async insertRates(
    tx: TenantTx,
    ctx: TenantContextOf,
    zoneId: string,
    rates: ShippingRateInput[],
    only: (r: ShippingRateInput) => boolean = () => true,
  ): Promise<void> {
    // The position is the rate's place in the whole list, also when only some are inserted.
    const values = rates.flatMap((r, position) =>
      only(r)
        ? [
            {
              tenantId: ctx.tenantId,
              id: uuidv7(),
              zoneId,
              name: r.name,
              amount: r.amount.amount,
              position,
              active: r.active ?? true,
            },
          ]
        : [],
    );
    if (values.length > 0) await tx.insert(shippingRate).values(values);
  }

  /** Makes the zone's rates equal `rates`: ids kept and updated, new ones added, the rest deleted. */
  private async replaceRates(
    tx: TenantTx,
    ctx: TenantContextOf,
    zoneId: string,
    rates: ShippingRateInput[],
  ): Promise<void> {
    const existing = await tx.select().from(shippingRate).where(eq(shippingRate.zoneId, zoneId));
    const known = new Set(existing.map((r) => r.id));
    const errors = rates.flatMap((r, i) =>
      r.id && !known.has(r.id) ? [{ path: `rates.${i}.id`, code: 'unknown_rate' }] : [],
    );
    if (errors.length) throw unprocessable('UNKNOWN_RATE', 'Unknown rate', errors);
    const keep = new Set(rates.flatMap((r) => (r.id ? [r.id] : [])));
    const drop = existing.filter((r) => !keep.has(r.id)).map((r) => r.id);
    if (drop.length) await tx.delete(shippingRate).where(inArray(shippingRate.id, drop));
    for (const [position, r] of rates.entries()) {
      if (!r.id) continue;
      await tx
        .update(shippingRate)
        .set({ name: r.name, amount: r.amount.amount, position, active: r.active ?? true })
        .where(eq(shippingRate.id, r.id));
    }
    await this.insertRates(tx, ctx, zoneId, rates, (r) => !r.id);
  }
}

/** 422 when a rate is not in the store's currency, with the path to the field. */
function assertRates(rates: ShippingRateInput[], currency: string): void {
  const errors = rates.flatMap((r, i) =>
    r.amount.currency === currency
      ? []
      : [{ path: `rates.${i}.amount.currency`, code: 'currency_mismatch' }],
  );
  if (errors.length) throw unprocessable('CURRENCY_MISMATCH', 'Wrong currency', errors);
}

const dedupe = (regions: string[]) => [...new Set(regions)];
