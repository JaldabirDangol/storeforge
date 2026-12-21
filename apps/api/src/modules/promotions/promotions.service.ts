import { Inject, Injectable } from '@nestjs/common';
import {
  MAX_LIVE_PROMOTIONS,
  type Page,
  type Promotion,
  type PromotionInput,
  type PromotionListQuery,
} from '@storeforge/contracts';
import {
  auditLog,
  createTenantDb,
  promotion,
  promotionRedemption,
  tenantSettings,
  uuidv7,
  type TenantDb,
  type TenantTx,
} from '@storeforge/db';
import { and, desc, eq, gt, isNull, ne, or, sql } from 'drizzle-orm';
import type pg from 'pg';
import { z } from 'zod';
import type { TenantContextOf } from '../../platform/auth/index.js';
import { PG_POOL } from '../../platform/db/index.js';
import { buildPage, cursorCodec } from '../../platform/http/index.js';
import { inUse, invalid, notFound, tooMany } from './problems.js';
import { toColumns, toPromotion } from './rows.js';

const cursors = cursorCodec('admin.promotions', z.tuple([z.iso.datetime(), z.uuid()]));

/** Staff management of the offers. */
@Injectable()
export class PromotionsService {
  private readonly tenantDb: TenantDb;

  constructor(@Inject(PG_POOL) pool: pg.Pool) {
    this.tenantDb = createTenantDb(pool);
  }

  async list(ctx: TenantContextOf, query: PromotionListQuery): Promise<Page<Promotion>> {
    const after = cursors.decode(query.cursor);
    const rows = await this.tenantDb.run(ctx, (tx) =>
      tx
        .select()
        .from(promotion)
        .where(
          after
            ? sql`(${promotion.createdAt}, ${promotion.id}) < (${new Date(after[0])}, ${after[1]}::uuid)`
            : undefined,
        )
        .orderBy(desc(promotion.createdAt), desc(promotion.id))
        .limit(query.limit + 1),
    );
    const now = new Date();
    return buildPage(
      rows.map((r) => toPromotion(r, now)),
      query.limit,
      (p): readonly [string, string] => [p.createdAt, p.id],
      cursors,
    );
  }

  async get(ctx: TenantContextOf, id: string): Promise<Promotion> {
    const [row] = await this.tenantDb.run(ctx, (tx) =>
      tx.select().from(promotion).where(eq(promotion.id, id)),
    );
    if (!row) throw notFound();
    return toPromotion(row);
  }

  async create(ctx: TenantContextOf, input: PromotionInput): Promise<Promotion> {
    return this.tenantDb.run(ctx, async (tx) => {
      const currency = await this.currency(tx);
      assertValid(input, currency, 0);
      if (input.active) await this.assertRoom(tx, null);
      const now = new Date();
      const [row] = await tx
        .insert(promotion)
        .values({
          tenantId: ctx.tenantId,
          id: uuidv7(),
          ...toColumns(input),
          currency,
          createdAt: now,
          updatedAt: now,
        })
        .returning();
      await this.audit(tx, ctx, 'promotion.create', row!.id, { kind: input.kind });
      return toPromotion(row!);
    });
  }

  /** Replaces the offer's settings; what it has sold stays counted. */
  async update(ctx: TenantContextOf, id: string, input: PromotionInput): Promise<Promotion> {
    return this.tenantDb.run(ctx, async (tx) => {
      const [current] = await tx.select().from(promotion).where(eq(promotion.id, id)).for('update');
      if (!current) throw notFound();
      const currency = await this.currency(tx);
      assertValid(input, currency, current.unitsSold);
      if (input.active) await this.assertRoom(tx, id);
      const [row] = await tx
        .update(promotion)
        .set({ ...toColumns(input), currency, updatedAt: new Date() })
        .where(eq(promotion.id, id))
        .returning();
      await this.audit(tx, ctx, 'promotion.update', id, {
        kind: input.kind,
        active: input.active,
      });
      return toPromotion(row!);
    });
  }

  /** Only an offer no order has used can be deleted; a used one is switched off instead. */
  async remove(ctx: TenantContextOf, id: string): Promise<void> {
    await this.tenantDb.run(ctx, async (tx) => {
      const [current] = await tx.select().from(promotion).where(eq(promotion.id, id)).for('update');
      if (!current) throw notFound();
      const [used] = await tx
        .select({ id: promotionRedemption.id })
        .from(promotionRedemption)
        .where(eq(promotionRedemption.promotionId, id))
        .limit(1);
      if (used) throw inUse();
      await tx.delete(promotion).where(eq(promotion.id, id));
      await this.audit(tx, ctx, 'promotion.delete', id, { kind: current.kind });
    });
  }

  /** Every price looks at every running offer, so their number is bounded. */
  private async assertRoom(tx: TenantTx, except: string | null): Promise<void> {
    const [counted] = await tx
      .select({ n: sql<number>`count(*)::int` })
      .from(promotion)
      .where(
        and(
          eq(promotion.active, true),
          or(isNull(promotion.endsAt), gt(promotion.endsAt, new Date())),
          except ? ne(promotion.id, except) : undefined,
        ),
      );
    if (counted!.n >= MAX_LIVE_PROMOTIONS) throw tooMany();
  }

  private async currency(tx: TenantTx): Promise<string> {
    const [settings] = await tx.select({ currency: tenantSettings.currency }).from(tenantSettings);
    if (!settings) throw notFound();
    return settings.currency;
  }

  private async audit(
    tx: TenantTx,
    ctx: TenantContextOf,
    action: string,
    id: string,
    data: Record<string, unknown>,
  ): Promise<void> {
    await tx.insert(auditLog).values({
      tenantId: ctx.tenantId,
      actorUserId: ctx.userId,
      action,
      entityType: 'promotion',
      entityId: id,
      data,
    });
  }
}

/** Rules that span fields. */
function assertValid(input: PromotionInput, currency: string, unitsSold: number): void {
  const errors: { path: string; code: string }[] = [];
  if (input.startsAt && input.endsAt && new Date(input.endsAt) <= new Date(input.startsAt)) {
    errors.push({ path: 'endsAt', code: 'before_start' });
  }
  const money = (path: string, price: { currency: string } | null | undefined) => {
    if (price && price.currency !== currency) errors.push({ path, code: 'currency_mismatch' });
  };
  if ('value' in input && input.value.type === 'fixed') {
    money('value.amountOff.currency', input.value.amountOff);
  }
  if ('minimumSubtotal' in input) money('minimumSubtotal.currency', input.minimumSubtotal);
  if (input.kind === 'bundle') {
    money('price.currency', input.price);
    if (new Set(input.items.map((i) => i.productId)).size !== input.items.length) {
      errors.push({ path: 'items', code: 'duplicate' });
    }
    if (input.items.reduce((n, i) => n + i.quantity, 0) < 2) {
      errors.push({ path: 'items', code: 'too_few' });
    }
  }
  if (input.kind === 'quantity_tier') {
    if (new Set(input.tiers.map((t) => t.minQuantity)).size !== input.tiers.length) {
      errors.push({ path: 'tiers', code: 'duplicate' });
    }
  }
  if (input.kind === 'flash_sale' && input.stockLimit !== null && input.stockLimit < unitsSold) {
    errors.push({ path: 'stockLimit', code: 'below_sold' });
  }
  if (errors.length) throw invalid(errors);
}
