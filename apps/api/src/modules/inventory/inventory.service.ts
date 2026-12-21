import { Inject, Injectable } from '@nestjs/common';
import type {
  ManualMovementReason,
  Page,
  StockAdjust,
  StockAdjustResult,
  StockItem,
  StockListQuery,
  StockMovement,
  StockMovementListQuery,
} from '@storeforge/contracts';
import {
  createTenantDb,
  inventoryLevel,
  inventoryMovement,
  type TenantDb,
  type TenantTx,
} from '@storeforge/db';
import { and, desc, eq, gt, inArray, sql } from 'drizzle-orm';
import type pg from 'pg';
import { z } from 'zod';
import type { TenantContextOf } from '../../platform/auth/index.js';
import { PG_POOL } from '../../platform/db/index.js';
import { buildPage, cursorCodec } from '../../platform/http/index.js';
import { CatalogService, type VariantInfo } from '../catalog/index.js';
import { audit } from './audit.js';
import { LowStockService } from './low-stock.service.js';
import { insufficientStock, notFound, pgError, unprocessable } from './problems.js';
import { applyDelta, type AppliedMovement } from './stock-ledger.js';

const stockCursors = cursorCodec('admin.inventory', z.tuple([z.uuid(), z.int32(), z.uuid()]));
const movementCursors = cursorCodec(
  'admin.inventory.movements',
  z.tuple([z.iso.datetime(), z.uuid()]),
);

/** One line of an order, as the callers below pass it. Quantities are whole units above zero. */
export interface StockLine {
  variantId: string;
  quantity: number;
}

/** One item of {@link InventoryService.adjustMany}: a change, or a counted quantity. */
export interface StockChange {
  variantId: string;
  delta?: number | undefined;
  quantity?: number | undefined;
}

/** What caused a stock change that no staff member made, for example the order being placed. */
export interface StockReference {
  type: 'order' | 'return';
  id: string;
}

type Level = { available: number; updatedAt: Date };

function toItem(info: VariantInfo, level: Level | undefined): StockItem {
  return {
    variantId: info.variantId,
    productId: info.productId,
    productTitle: info.productTitle,
    variantLabel: info.label,
    sku: info.sku,
    available: level?.available ?? 0,
    updatedAt: level?.updatedAt.toISOString() ?? null,
  };
}

function toMovement(m: AppliedMovement): StockMovement {
  return {
    id: m.id,
    variantId: m.variantId,
    delta: m.delta,
    balanceAfter: m.balanceAfter,
    reason: m.reason,
    note: m.note,
    actorUserId: m.actorUserId,
    reference: m.reference,
    createdAt: m.createdAt.toISOString(),
  };
}

/** Sums repeated variants and drops nothing else; the order is by variant id. */
function mergeLines(lines: readonly StockLine[]): StockLine[] {
  const byVariant = new Map<string, number>();
  for (const { variantId, quantity } of lines) {
    if (!Number.isInteger(quantity) || quantity <= 0) {
      throw new RangeError('Stock line quantity must be a positive whole number');
    }
    byVariant.set(variantId, (byVariant.get(variantId) ?? 0) + quantity);
  }
  return [...byVariant]
    .map(([variantId, quantity]) => ({ variantId, quantity }))
    .sort((a, b) => (a.variantId < b.variantId ? -1 : 1));
}

/**
 * Public facade of the inventory module. Two kinds of caller:
 *
 * - The admin controller, through `list`, `get`, `adjust` and `movements`.
 * - Other modules (checkout and orders, tasks 21 and 23) through `available`, `decrement` and
 *   `restock`. These take the caller's open {@link TenantTx} so the stock change commits or rolls
 *   back together with the order. The storefront reads stock through `available` and
 *   `inStockVariantIds`. Nothing else of this module is importable.
 *
 * There is no separate reservation: `decrement` at order placement is the reservation (docs:
 * database.md, "Place order"), and `restock` returns it on cancel.
 */
@Injectable()
export class InventoryService {
  private readonly tenantDb: TenantDb;

  constructor(
    @Inject(PG_POOL) pool: pg.Pool,
    private readonly catalog: CatalogService,
    private readonly lowStock: LowStockService,
  ) {
    this.tenantDb = createTenantDb(pool);
  }

  // ---- for other modules (inside their transaction) -----------------------------------------

  /** Units on hand per variant; variants without stock are reported as 0. */
  async available(tx: TenantTx, variantIds: readonly string[]): Promise<Map<string, number>> {
    const result = new Map(variantIds.map((id) => [id, 0]));
    if (variantIds.length === 0) return result;
    const rows = await tx
      .select({ variantId: inventoryLevel.variantId, available: inventoryLevel.available })
      .from(inventoryLevel)
      .where(inArray(inventoryLevel.variantId, [...variantIds]));
    for (const row of rows) result.set(row.variantId, row.available);
    return result;
  }

  /** Every variant with at least one unit on hand (the storefront's in-stock filter). */
  async inStockVariantIds(tx: TenantTx): Promise<string[]> {
    const rows = await tx
      .select({ variantId: inventoryLevel.variantId })
      .from(inventoryLevel)
      .where(gt(inventoryLevel.available, 0));
    return rows.map((r) => r.variantId);
  }

  /**
   * Takes stock for an order: for every line `available - qty` only where `available >= qty`
   * (one conditional UPDATE, so two buyers of the last unit cannot both succeed) and one
   * `order_placed` ledger row. Lines are processed in variant id order so concurrent orders
   * cannot deadlock. If any line is short, throws 409 `INSUFFICIENT_STOCK` listing every short
   * line as `lines[i].quantity`; the caller's transaction must then roll back.
   */
  async decrement(
    tx: TenantTx,
    tenantId: string,
    lines: readonly StockLine[],
    reference: StockReference,
    actorUserId: string | null = null,
  ): Promise<void> {
    const merged = mergeLines(lines);
    const short: { variantId: string; index: number }[] = [];
    for (const line of merged) {
      const done = await applyDelta(tx, tenantId, line.variantId, -line.quantity, {
        reason: 'order_placed',
        actorUserId,
        reference,
      });
      if (!done) {
        short.push({
          variantId: line.variantId,
          index: lines.findIndex((l) => l.variantId === line.variantId),
        });
      }
    }
    if (short.length > 0) {
      throw insufficientStock(
        short.length === 1
          ? 'One item has less stock than ordered.'
          : 'Some items have less stock than ordered.',
        short.map((s) => ({ path: `lines[${s.index}].quantity`, code: 'too_big' })),
      );
    }
    await this.lowStock.check(
      tx,
      tenantId,
      merged.map((l) => l.variantId),
    );
  }

  /** Puts stock back (cancelled order or return): ledger rows with `reason`, same transaction. */
  async restock(
    tx: TenantTx,
    tenantId: string,
    lines: readonly StockLine[],
    reference: StockReference,
    actorUserId: string | null = null,
    reason: 'order_cancelled' | 'order_returned' = 'order_cancelled',
  ): Promise<void> {
    const merged = mergeLines(lines);
    for (const line of merged) {
      await applyDelta(tx, tenantId, line.variantId, line.quantity, {
        reason,
        actorUserId,
        reference,
      });
    }
    await this.lowStock.check(
      tx,
      tenantId,
      merged.map((l) => l.variantId),
    );
  }

  /**
   * Many staff changes in one transaction (bulk update and CSV import): each goes through the
   * ledger with its own audit row. All or nothing: a variant that is not this store's is 404,
   * a removal below zero is 409 with the path of the item.
   */
  async adjustMany(
    tx: TenantTx,
    ctx: TenantContextOf,
    items: readonly StockChange[],
    reason: ManualMovementReason,
    note: string | null,
  ): Promise<{ updated: number; unchanged: number }> {
    let updated = 0;
    const changed: string[] = [];
    // Variant id order, like orders, so the two cannot deadlock.
    const ordered = items
      .map((item, index) => ({ ...item, index }))
      .sort((a, b) => (a.variantId < b.variantId ? -1 : 1));
    for (const item of ordered) {
      let delta = item.delta;
      try {
        if (delta === undefined) {
          delta = item.quantity! - (await this.lockLevel(tx, ctx.tenantId, item.variantId));
          if (delta === 0) continue;
        }
        const done = await applyDelta(tx, ctx.tenantId, item.variantId, delta, {
          reason,
          note,
          actorUserId: ctx.userId,
        });
        if (!done) {
          throw insufficientStock(`Cannot remove ${-delta}: there is less in stock.`, [
            { path: `items[${item.index}].delta`, code: 'too_small' },
          ]);
        }
        await audit(tx, ctx, 'inventory.adjust', 'variant', item.variantId, {
          delta,
          balanceAfter: done.balanceAfter,
          reason,
        });
      } catch (err) {
        if (pgError(err)?.code === '23503') throw notFound('Variant');
        throw err;
      }
      updated += 1;
      changed.push(item.variantId);
    }
    await this.lowStock.check(tx, ctx.tenantId, changed);
    return { updated, unchanged: items.length - updated };
  }

  /** Locks the level row (made when missing) and returns what it holds. */
  private async lockLevel(tx: TenantTx, tenantId: string, variantId: string): Promise<number> {
    await tx
      .insert(inventoryLevel)
      .values({ tenantId, variantId, available: 0 })
      .onConflictDoNothing();
    const [row] = await tx
      .select({ available: inventoryLevel.available })
      .from(inventoryLevel)
      .where(eq(inventoryLevel.variantId, variantId))
      .for('update');
    return row!.available;
  }

  // ---- admin ---------------------------------------------------------------------------------

  async list(ctx: TenantContextOf, query: StockListQuery): Promise<Page<StockItem>> {
    const after = stockCursors.decode(query.cursor);
    const infos = await this.catalog.listVariantInfos(ctx.tenantId, {
      limit: query.limit + 1,
      ...(after && { after: { productId: after[0], position: after[1], variantId: after[2] } }),
      ...(query.q && { q: query.q }),
      ...(query.productId && { productId: query.productId }),
    });
    const levels = await this.levelsOf(
      ctx,
      infos.map((i) => i.variantId),
    );
    const positions = new Map(infos.map((i) => [i.variantId, i]));
    return buildPage(
      infos.map((i) => toItem(i, levels.get(i.variantId))),
      query.limit,
      (item) => {
        const info = positions.get(item.variantId)!;
        return [info.productId, info.position, info.variantId] as [string, number, string];
      },
      stockCursors,
    );
  }

  async get(ctx: TenantContextOf, variantId: string): Promise<StockItem> {
    const info = await this.infoOf(ctx, variantId);
    const level = (await this.levelsOf(ctx, [variantId])).get(variantId);
    return toItem(info, level);
  }

  /** Changes the stock of one variant by a delta or to a counted quantity. */
  async adjust(
    ctx: TenantContextOf,
    variantId: string,
    input: StockAdjust,
  ): Promise<StockAdjustResult> {
    const info = await this.infoOf(ctx, variantId);
    try {
      return await this.tenantDb.run(ctx, async (tx) => {
        let delta = input.delta;
        if (delta === undefined) {
          // A counted quantity: lock the level row so the delta is computed from the value that
          // will really be replaced.
          delta = input.quantity! - (await this.lockLevel(tx, ctx.tenantId, variantId));
          if (delta === 0) {
            throw unprocessable('NO_CHANGE', 'Stock already has that quantity', [
              { path: 'quantity', code: 'no_change' },
            ]);
          }
        }
        const done = await applyDelta(tx, ctx.tenantId, variantId, delta, {
          reason: input.reason,
          note: input.note ?? null,
          actorUserId: ctx.userId,
        });
        if (!done) {
          const [row] = await tx
            .select({ available: inventoryLevel.available })
            .from(inventoryLevel)
            .where(eq(inventoryLevel.variantId, variantId));
          throw insufficientStock(
            `Only ${row?.available ?? 0} in stock; cannot remove ${-delta}.`,
            [{ path: 'delta', code: 'too_small' }],
          );
        }
        await audit(tx, ctx, 'inventory.adjust', 'variant', variantId, {
          delta,
          balanceAfter: done.balanceAfter,
          reason: input.reason,
        });
        await this.lowStock.check(tx, ctx.tenantId, [variantId]);
        return {
          stock: toItem(info, { available: done.balanceAfter, updatedAt: done.createdAt }),
          movement: toMovement(done),
        };
      });
    } catch (err) {
      // The variant was deleted between the check and the write.
      if (pgError(err)?.code === '23503') throw notFound('Variant');
      throw err;
    }
  }

  /** The history of one variant, newest first. */
  async movements(
    ctx: TenantContextOf,
    variantId: string,
    query: StockMovementListQuery,
  ): Promise<Page<StockMovement>> {
    await this.infoOf(ctx, variantId);
    const after = movementCursors.decode(query.cursor);
    const rows = await this.tenantDb.run(ctx, (tx) =>
      tx
        .select()
        .from(inventoryMovement)
        .where(
          and(
            eq(inventoryMovement.variantId, variantId),
            after
              ? sql`(${inventoryMovement.createdAt}, ${inventoryMovement.id}) < (${new Date(after[0])}, ${after[1]}::uuid)`
              : undefined,
          ),
        )
        .orderBy(desc(inventoryMovement.createdAt), desc(inventoryMovement.id))
        .limit(query.limit + 1),
    );
    return buildPage(
      rows.map((r) =>
        toMovement({
          id: r.id,
          variantId: r.variantId,
          delta: r.delta,
          balanceAfter: r.balanceAfter,
          reason: r.reason,
          note: r.note,
          actorUserId: r.actorUserId,
          reference:
            r.referenceType && r.referenceId ? { type: r.referenceType, id: r.referenceId } : null,
          createdAt: r.createdAt,
        }),
      ),
      query.limit,
      (m): readonly [string, string] => [m.createdAt, m.id],
      movementCursors,
    );
  }

  /** The variant through the catalog facade; 404 when it is not this store's. */
  private async infoOf(ctx: TenantContextOf, variantId: string): Promise<VariantInfo> {
    const [info] = await this.catalog.variantInfos(ctx.tenantId, [variantId]);
    if (!info) throw notFound('Variant');
    return info;
  }

  private async levelsOf(ctx: TenantContextOf, variantIds: string[]): Promise<Map<string, Level>> {
    if (variantIds.length === 0) return new Map();
    const rows = await this.tenantDb.run(ctx, (tx) =>
      tx
        .select({
          variantId: inventoryLevel.variantId,
          available: inventoryLevel.available,
          updatedAt: inventoryLevel.updatedAt,
        })
        .from(inventoryLevel)
        .where(inArray(inventoryLevel.variantId, variantIds)),
    );
    return new Map(rows.map((r) => [r.variantId, r]));
  }
}
