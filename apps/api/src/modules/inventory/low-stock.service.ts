import { Inject, Injectable } from '@nestjs/common';
import type { LowStockList, StockAlertSettings } from '@storeforge/contracts';
import {
  createTenantDb,
  inventoryLevel,
  stockAlert,
  stockAlertSetting,
  tenantSettings,
  type TenantDb,
  type TenantTx,
} from '@storeforge/db';
import { inArray, sql } from 'drizzle-orm';
import type pg from 'pg';
import type { TenantContextOf } from '../../platform/auth/index.js';
import { PG_POOL } from '../../platform/db/index.js';
import { CatalogService, type VariantInfo } from '../catalog/index.js';
import { queueLowStockMail } from '../notifications/index.js';
import { audit } from './audit.js';

export const DEFAULT_STOCK_ALERTS: StockAlertSettings = { threshold: 5, emailEnabled: true };
/** Items named in one mail; the rest are counted. */
const MAIL_ITEMS = 50;

type LowVariant = VariantInfo & { available: number };

/**
 * Which variants of published products are low on stock, and the one mail about each. A
 * `stock_alert` row means "already told"; it goes when the stock is back above the threshold.
 */
@Injectable()
export class LowStockService {
  private readonly tenantDb: TenantDb;

  constructor(
    @Inject(PG_POOL) pool: pg.Pool,
    private readonly catalog: CatalogService,
  ) {
    this.tenantDb = createTenantDb(pool);
  }

  settings(ctx: TenantContextOf): Promise<StockAlertSettings> {
    return this.tenantDb.run(ctx, (tx) => this.readSettings(tx));
  }

  /** Saves the settings and mails whatever is low under them and has not been mailed yet. */
  saveSettings(ctx: TenantContextOf, input: StockAlertSettings): Promise<StockAlertSettings> {
    return this.tenantDb.run(ctx, async (tx) => {
      await tx
        .insert(stockAlertSetting)
        .values({ tenantId: ctx.tenantId, ...input })
        .onConflictDoUpdate({
          target: stockAlertSetting.tenantId,
          set: { ...input, updatedAt: new Date() },
        });
      await audit(tx, ctx, 'inventory.alert_settings', 'store', ctx.tenantId, { ...input });
      await this.check(tx, ctx.tenantId);
      return input;
    });
  }

  list(ctx: TenantContextOf, limit: number): Promise<LowStockList> {
    return this.tenantDb.run(ctx, async (tx) => {
      const { threshold } = await this.readSettings(tx);
      const low = await this.low(tx, threshold);
      return {
        threshold,
        total: low.length,
        data: low.slice(0, limit).map((v) => ({
          variantId: v.variantId,
          productId: v.productId,
          productTitle: v.productTitle,
          variantLabel: v.label,
          sku: v.sku,
          available: v.available,
        })),
      };
    });
  }

  /**
   * Call after stock changed, inside the same transaction, with the variants that changed (all of
   * them when left out). Queues at most one mail; concurrent changes cannot both claim a variant.
   */
  async check(tx: TenantTx, tenantId: string, variantIds?: readonly string[]): Promise<void> {
    if (variantIds?.length === 0) return;
    const { threshold, emailEnabled } = await this.readSettings(tx);
    // Restocked above the threshold: the next time it runs low is news again.
    await tx.delete(stockAlert).where(
      sql`${variantIds ? sql`${inArray(stockAlert.variantId, [...variantIds])} and ` : sql``}exists (
        select 1 from ${inventoryLevel} l
         where l.tenant_id = ${stockAlert.tenantId} and l.variant_id = ${stockAlert.variantId}
           and l.available > ${threshold})`,
    );
    if (!emailEnabled) return;
    const [store] = await tx
      .select({ name: tenantSettings.storeName, email: tenantSettings.contactEmail })
      .from(tenantSettings);
    // Nobody to tell yet: leave no mark, so the mail goes once an address is set.
    if (!store?.email) return;
    const low = await this.low(tx, threshold, variantIds);
    if (low.length === 0) return;
    const fresh = await tx
      .insert(stockAlert)
      .values(low.map((v) => ({ tenantId, variantId: v.variantId })))
      .onConflictDoNothing()
      .returning({ variantId: stockAlert.variantId });
    if (fresh.length === 0) return;
    const isFresh = new Set(fresh.map((f) => f.variantId));
    const items = low.filter((v) => isFresh.has(v.variantId));
    await queueLowStockMail(tx, tenantId, store.email, {
      storeName: store.name,
      threshold,
      items: items.slice(0, MAIL_ITEMS).map((v) => ({
        title: v.productTitle,
        variant: v.label,
        sku: v.sku,
        available: v.available,
      })),
      more: Math.max(0, items.length - MAIL_ITEMS),
    });
  }

  private async readSettings(tx: TenantTx): Promise<StockAlertSettings> {
    const [row] = await tx
      .select({
        threshold: stockAlertSetting.threshold,
        emailEnabled: stockAlertSetting.emailEnabled,
      })
      .from(stockAlertSetting);
    return row ?? DEFAULT_STOCK_ALERTS;
  }

  /** Published variants at or below the threshold, emptiest first. No level row means none. */
  private async low(
    tx: TenantTx,
    threshold: number,
    variantIds?: readonly string[],
  ): Promise<LowVariant[]> {
    const levels = await tx
      .select({ variantId: inventoryLevel.variantId, available: inventoryLevel.available })
      .from(inventoryLevel)
      .where(variantIds ? inArray(inventoryLevel.variantId, [...variantIds]) : undefined);
    const stock = new Map(levels.map((l) => [l.variantId, l.available]));
    const candidates = variantIds?.filter((id) => (stock.get(id) ?? 0) <= threshold);
    const infos = await this.catalog.publishedVariantInfos(tx, candidates);
    return infos
      .map((i) => ({ ...i, available: stock.get(i.variantId) ?? 0 }))
      .filter((v) => v.available <= threshold)
      .sort(
        (a, b) => a.available - b.available || a.productTitle.localeCompare(b.productTitle, 'en'),
      );
  }
}
