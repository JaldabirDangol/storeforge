import { Inject, Injectable } from '@nestjs/common';
import type {
  BulkPriceResult,
  BulkPriceUpdate,
  BulkStockResult,
  BulkStockUpdate,
  BulkVariantQuery,
  BulkVariantRow,
  Page,
} from '@storeforge/contracts';
import { createTenantDb, type TenantDb, type TenantTx } from '@storeforge/db';
import type pg from 'pg';
import { z } from 'zod';
import type { TenantContextOf } from '../../platform/auth/index.js';
import { PG_POOL } from '../../platform/db/index.js';
import { ProblemException, buildPage, cursorCodec } from '../../platform/http/index.js';
import { CatalogBulk, CatalogService, type VariantChange } from '../catalog/index.js';
import { InventoryService } from '../inventory/index.js';

const cursors = cursorCodec('admin.bulk.variants', z.tuple([z.uuid(), z.int32(), z.uuid()]));

const notFound = () =>
  new ProblemException({
    status: 404,
    code: 'NOT_FOUND',
    title: 'Not Found',
    detail: 'Variant not found',
  });

/** `amount` changed by `basisPoints` hundredths of a percent, rounded half up, in integers. */
export function changeByPercent(amount: number, basisPoints: number): number {
  return Number((BigInt(amount) * BigInt(10_000 + basisPoints) + 5_000n) / 10_000n);
}

/** Price and stock of many variants at once, each change audited and stock through the ledger. */
@Injectable()
export class BulkVariantsService {
  private readonly tenantDb: TenantDb;

  constructor(
    @Inject(PG_POOL) pool: pg.Pool,
    private readonly catalog: CatalogService,
    private readonly bulk: CatalogBulk,
    private readonly inventory: InventoryService,
  ) {
    this.tenantDb = createTenantDb(pool);
  }

  async list(ctx: TenantContextOf, query: BulkVariantQuery): Promise<Page<BulkVariantRow>> {
    const after = cursors.decode(query.cursor);
    const infos = await this.catalog.listVariantInfos(ctx.tenantId, {
      limit: query.limit + 1,
      ...(after && { after: { productId: after[0], position: after[1], variantId: after[2] } }),
      ...(query.q && { q: query.q }),
    });
    const ids = infos.map((i) => i.variantId);
    const { prices, stock } = await this.tenantDb.run(ctx, async (tx) => ({
      prices: await this.bulk.prices(tx, ids),
      stock: await this.inventory.available(tx, ids),
    }));
    const byId = new Map(infos.map((i) => [i.variantId, i]));
    return buildPage(
      infos.flatMap((i): BulkVariantRow[] => {
        const price = prices.get(i.variantId);
        if (!price) return [];
        return [
          {
            variantId: i.variantId,
            productId: i.productId,
            productTitle: i.productTitle,
            variantLabel: i.label,
            sku: i.sku,
            ...price,
            available: stock.get(i.variantId) ?? 0,
          },
        ];
      }),
      query.limit,
      (row) => [row.productId, byId.get(row.variantId)!.position, row.variantId] as const,
      cursors,
    );
  }

  prices(ctx: TenantContextOf, input: BulkPriceUpdate): Promise<BulkPriceResult> {
    return this.tenantDb.run(ctx, async (tx) => {
      const ids = input.items?.map((i) => i.variantId) ?? input.variantIds!;
      const current = await this.requireAll(tx, ids);
      let compareAtCleared = 0;
      let changes: VariantChange[];
      if (input.items) {
        const currency = await this.bulk.currency(tx);
        changes = input.items.map((item, index) => {
          for (const key of ['price', 'compareAtPrice', 'costPrice'] as const) {
            const value = item[key];
            if (value && value.currency !== currency) {
              throw new ProblemException({
                status: 422,
                code: 'CURRENCY_MISMATCH',
                title: 'Wrong currency',
                errors: [{ path: `items[${index}].${key}.currency`, code: 'currency_mismatch' }],
              });
            }
          }
          return {
            variantId: item.variantId,
            price: item.price?.amount,
            compareAtPrice:
              item.compareAtPrice === undefined ? undefined : (item.compareAtPrice?.amount ?? null),
            costPrice: item.costPrice === undefined ? undefined : (item.costPrice?.amount ?? null),
          };
        });
      } else {
        const basisPoints = Math.round(input.percent! * 100);
        changes = input.variantIds!.map((variantId) => {
          const { price, compareAtPrice } = current.get(variantId)!;
          const next = changeByPercent(price.amount, basisPoints);
          const reached = compareAtPrice !== null && compareAtPrice.amount <= next;
          if (reached) compareAtCleared += 1;
          return { variantId, price: next, ...(reached ? { compareAtPrice: null } : {}) };
        });
      }
      await this.bulk.updateVariants(tx, ctx, changes);
      return { updated: changes.length, compareAtCleared };
    });
  }

  stock(ctx: TenantContextOf, input: BulkStockUpdate): Promise<BulkStockResult> {
    return this.tenantDb.run(ctx, async (tx) => {
      await this.requireAll(
        tx,
        input.items.map((i) => i.variantId),
      );
      return this.inventory.adjustMany(tx, ctx, input.items, input.reason, input.note ?? null);
    });
  }

  /** 404 unless every id is a variant of this store. */
  private async requireAll(tx: TenantTx, ids: readonly string[]) {
    const found = await this.bulk.prices(tx, ids);
    if (found.size !== ids.length) throw notFound();
    return found;
  }
}
