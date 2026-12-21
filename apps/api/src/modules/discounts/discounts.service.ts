import { Inject, Injectable } from '@nestjs/common';
import {
  DISCOUNT_CODE_PATTERN,
  type Discount,
  type DiscountCreate,
  type DiscountListQuery,
  type DiscountUpdate,
  type Page,
} from '@storeforge/contracts';
import {
  createTenantDb,
  discount,
  discountRedemption,
  order,
  tenantSettings,
  uuidv7,
  type TenantDb,
  type TenantTx,
} from '@storeforge/db';
import { and, desc, eq, gt, ilike, ne, sql } from 'drizzle-orm';
import type pg from 'pg';
import { z } from 'zod';
import type { TenantContextOf } from '../../platform/auth/index.js';
import { PG_POOL } from '../../platform/db/index.js';
import { buildPage, cursorCodec } from '../../platform/http/index.js';
import { audit } from './audit.js';
import { identityMatch, type CustomerIdentity } from './customer-history.js';
import {
  discountStatus,
  evaluateDiscount,
  type CustomerHistory,
  type DiscountEvaluation,
} from './evaluate.js';
import { conflict, discountRefused, notFound, pgError, unprocessable } from './problems.js';

type Row = typeof discount.$inferSelect;

const cursors = cursorCodec('admin.discounts', z.tuple([z.iso.datetime(), z.uuid()]));

/**
 * The order asking for a discount: what the items cost after automatic offers and, separately, the
 * delivery charge a free delivery code would waive (null while none is chosen).
 */
export interface DiscountOrder {
  subtotal: number;
  currency: string;
  delivery?: number | null;
  customer?: CustomerIdentity | undefined;
}

/** A code that was applied: what checkout writes on the order. */
export interface AppliedDiscount {
  discountId: string;
  code: string;
  amount: number;
  currency: string;
  /** The amount is delivery waived, not taken off the items. */
  freeShipping: boolean;
}

export type DiscountQuote =
  | ({ ok: true } & AppliedDiscount)
  | { ok: false; reason: (DiscountEvaluation & { ok: false })['reason'] | 'unknown_code' };

function toDiscount(row: Row, now: Date): Discount {
  const money = (amount: number | null) =>
    amount === null ? null : { amount, currency: row.currency };
  return {
    id: row.id,
    code: row.code,
    type: row.type,
    percentOff: row.percentOff,
    amountOff: money(row.amountOff),
    minimumOrder: money(row.minOrderAmount),
    startsAt: row.startsAt?.toISOString() ?? null,
    endsAt: row.endsAt?.toISOString() ?? null,
    usageLimit: row.usageLimit,
    usedCount: row.usedCount,
    active: row.active,
    perCustomerLimit: row.perCustomerLimit,
    firstOrderOnly: row.firstOrderOnly,
    status: discountStatus(row, now),
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

/** `%` and `_` in user text must match themselves in LIKE patterns. */
const likeContains = (text: string) => `%${text.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;

/**
 * Public facade of the discounts module. Two kinds of caller:
 *
 * - The admin controller, through `list`, `get`, `create`, `update` and `remove`.
 * - Cart and checkout (tasks 20 and 21) through `quote` and `redeem`, which take the caller's open
 *   {@link TenantTx}. Nothing else of this module is importable.
 */
@Injectable()
export class DiscountsService {
  private readonly tenantDb: TenantDb;

  constructor(@Inject(PG_POOL) pool: pg.Pool) {
    this.tenantDb = createTenantDb(pool);
  }

  // ---- for other modules (inside their transaction) -----------------------------------------

  /**
   * What `code` would take off this order now. Reads only: it reserves nothing, so `redeem` may
   * still refuse the code later. Callers that answer anonymous shoppers must rate limit, or codes
   * can be guessed.
   */
  async quote(
    tx: TenantTx,
    code: string,
    order: DiscountOrder,
    now = new Date(),
  ): Promise<DiscountQuote> {
    const row = await this.findByCode(tx, code, false);
    if (!row) return { ok: false, reason: 'unknown_code' };
    const result = evaluateDiscount(row, order, now, await this.history(tx, row, order.customer));
    if (!result.ok) return result;
    const { id, code: stored, currency } = row;
    const freeShipping = row.type === 'free_shipping';
    return {
      ok: true,
      discountId: id,
      code: stored,
      amount: result.amount,
      currency,
      freeShipping,
    };
  }

  /**
   * Uses the code for one order: locks the code's row until the caller's transaction ends, checks
   * it again, counts the use and records the redemption. Concurrent orders for the same code queue
   * on the lock, so a usage limit cannot be passed; a rolled-back order gives its use back. Throws
   * 422 `DISCOUNT_NOT_APPLICABLE`, and the caller must then let its transaction roll back.
   * One code per order: a second call for the same `orderId` fails on the unique key.
   */
  async redeem(
    tx: TenantTx,
    tenantId: string,
    input: DiscountOrder & { code: string; orderId: string },
    now = new Date(),
  ): Promise<AppliedDiscount> {
    const row = await this.findByCode(tx, input.code, true);
    if (!row) throw discountRefused('unknown_code');
    // Under the row lock, so two orders of one customer cannot both be "the first".
    const history = await this.history(tx, row, input.customer, input.orderId);
    const result = evaluateDiscount(row, input, now, history);
    if (!result.ok) throw discountRefused(result.reason);
    // Waived by a rule already, or no delivery: there is nothing to record.
    if (result.amount === 0) throw discountRefused('nothing_to_discount');
    await tx
      .update(discount)
      .set({ usedCount: sql`${discount.usedCount} + 1` })
      .where(eq(discount.id, row.id));
    await tx.insert(discountRedemption).values({
      tenantId,
      id: uuidv7(),
      discountId: row.id,
      orderId: input.orderId,
      code: row.code,
      amount: result.amount,
      currency: row.currency,
      createdAt: now,
    });
    return {
      discountId: row.id,
      code: row.code,
      amount: result.amount,
      currency: row.currency,
      freeShipping: row.type === 'free_shipping',
    };
  }

  /**
   * Gives back the use an order's code took, when the order is cancelled. The redemption row stays
   * (it is history), so the caller must make sure this runs once per order.
   */
  async release(tx: TenantTx, orderId: string): Promise<void> {
    const [used] = await tx
      .select({ discountId: discountRedemption.discountId })
      .from(discountRedemption)
      .where(eq(discountRedemption.orderId, orderId));
    if (!used) return;
    await tx
      .update(discount)
      .set({ usedCount: sql`${discount.usedCount} - 1` })
      .where(and(eq(discount.id, used.discountId), gt(discount.usedCount, 0)));
  }

  private async history(
    tx: TenantTx,
    row: Row,
    customer: CustomerIdentity | undefined,
    excludeOrderId?: string,
  ): Promise<CustomerHistory | undefined> {
    if (!row.firstOrderOnly && row.perCustomerLimit === null) return undefined;
    const mine = identityMatch(customer);
    if (!mine) return undefined;
    const [counts] = await tx
      .select({
        orders: sql<number>`count(*)::int`,
        uses: sql<number>`count(${discountRedemption.id})::int`,
      })
      .from(order)
      .leftJoin(
        discountRedemption,
        and(eq(discountRedemption.orderId, order.id), eq(discountRedemption.discountId, row.id)),
      )
      .where(
        and(
          mine,
          ne(order.status, 'cancelled'),
          excludeOrderId ? ne(order.id, excludeOrderId) : undefined,
        ),
      );
    return counts!;
  }

  private async findByCode(tx: TenantTx, code: string, lock: boolean): Promise<Row | undefined> {
    const normalized = code.trim().toUpperCase();
    if (!DISCOUNT_CODE_PATTERN.test(normalized)) return undefined;
    const query = tx.select().from(discount).where(eq(discount.code, normalized));
    const [row] = lock ? await query.for('update') : await query;
    return row;
  }

  // ---- admin ---------------------------------------------------------------------------------

  async list(ctx: TenantContextOf, query: DiscountListQuery): Promise<Page<Discount>> {
    const after = cursors.decode(query.cursor);
    const rows = await this.tenantDb.run(ctx, (tx) =>
      tx
        .select()
        .from(discount)
        .where(
          and(
            after
              ? sql`(${discount.createdAt}, ${discount.id}) < (${new Date(after[0])}, ${after[1]}::uuid)`
              : undefined,
            query.q ? ilike(discount.code, likeContains(query.q)) : undefined,
          ),
        )
        .orderBy(desc(discount.createdAt), desc(discount.id))
        .limit(query.limit + 1),
    );
    const now = new Date();
    return buildPage(
      rows.map((row) => toDiscount(row, now)),
      query.limit,
      (d): readonly [string, string] => [d.createdAt, d.id],
      cursors,
    );
  }

  async get(ctx: TenantContextOf, id: string): Promise<Discount> {
    const [row] = await this.tenantDb.run(ctx, (tx) =>
      tx.select().from(discount).where(eq(discount.id, id)),
    );
    if (!row) throw notFound();
    return toDiscount(row, new Date());
  }

  async create(ctx: TenantContextOf, input: DiscountCreate): Promise<Discount> {
    return this.write(() =>
      this.tenantDb.run(ctx, async (tx) => {
        const currency = await this.currency(tx);
        const now = new Date();
        const values = {
          code: input.code,
          type: input.type,
          percentOff: input.percentOff ?? null,
          amountOff: input.amountOff?.amount ?? null,
          minOrderAmount: input.minimumOrder?.amount ?? null,
          startsAt: toDate(input.startsAt),
          endsAt: toDate(input.endsAt),
          usageLimit: input.usageLimit ?? null,
          active: input.active ?? true,
          perCustomerLimit: input.perCustomerLimit ?? null,
          firstOrderOnly: input.firstOrderOnly ?? false,
        };
        assertValid(values, input, currency, 0);
        const [row] = await tx
          .insert(discount)
          .values({
            tenantId: ctx.tenantId,
            id: uuidv7(),
            ...values,
            currency,
            createdAt: now,
            updatedAt: now,
          })
          .returning();
        await audit(tx, ctx, 'discount.create', 'discount', row!.id, { code: row!.code });
        return toDiscount(row!, now);
      }),
    );
  }

  async update(ctx: TenantContextOf, id: string, input: DiscountUpdate): Promise<Discount> {
    return this.write(() =>
      this.tenantDb.run(ctx, async (tx) => {
        // The lock also stops a redemption from counting a use while the limit is being checked.
        const [current] = await tx.select().from(discount).where(eq(discount.id, id)).for('update');
        if (!current) throw notFound();
        const type = input.type ?? current.type;
        const keep = type === current.type;
        const values = {
          code: input.code ?? current.code,
          type,
          percentOff: input.percentOff ?? (keep ? current.percentOff : null),
          amountOff: input.amountOff?.amount ?? (keep ? current.amountOff : null),
          minOrderAmount:
            input.minimumOrder === undefined
              ? current.minOrderAmount
              : (input.minimumOrder?.amount ?? null),
          startsAt: input.startsAt === undefined ? current.startsAt : toDate(input.startsAt),
          endsAt: input.endsAt === undefined ? current.endsAt : toDate(input.endsAt),
          usageLimit: input.usageLimit === undefined ? current.usageLimit : input.usageLimit,
          active: input.active ?? current.active,
          perCustomerLimit:
            input.perCustomerLimit === undefined
              ? current.perCustomerLimit
              : input.perCustomerLimit,
          firstOrderOnly: input.firstOrderOnly ?? current.firstOrderOnly,
        };
        assertValid(values, input, current.currency, current.usedCount);
        const now = new Date();
        const [row] = await tx
          .update(discount)
          .set({ ...values, updatedAt: now })
          .where(eq(discount.id, id))
          .returning();
        await audit(tx, ctx, 'discount.update', 'discount', id, {
          code: row!.code,
          fields: Object.keys(input),
        });
        return toDiscount(row!, now);
      }),
    );
  }

  /** Only a code no order has used can be deleted; a used one is disabled instead. */
  async remove(ctx: TenantContextOf, id: string): Promise<void> {
    await this.write(() =>
      this.tenantDb.run(ctx, async (tx) => {
        const [row] = await tx
          .delete(discount)
          .where(eq(discount.id, id))
          .returning({ code: discount.code });
        if (!row) throw notFound();
        await audit(tx, ctx, 'discount.delete', 'discount', id, { code: row.code });
      }),
    );
  }

  private async currency(tx: TenantTx): Promise<string> {
    const [settings] = await tx.select({ currency: tenantSettings.currency }).from(tenantSettings);
    if (!settings) throw conflict('STORE_NOT_CONFIGURED', 'The store has no settings yet');
    return settings.currency;
  }

  private async write<T>(run: () => Promise<T>): Promise<T> {
    try {
      return await run();
    } catch (err) {
      const pgErr = pgError(err);
      if (pgErr?.constraint === 'discount_code_key') {
        throw conflict('CODE_TAKEN', 'Code already in use', 'Another discount uses this code.');
      }
      if (pgErr?.constraint === 'discount_redemption_discount_fk') {
        throw conflict(
          'DISCOUNT_IN_USE',
          'Orders used this code',
          'Disable the code instead of deleting it.',
        );
      }
      throw err;
    }
  }
}

const toDate = (value: string | null | undefined) => (value ? new Date(value) : null);

/** Rules that span fields, checked on the values the row would have after the write. */
function assertValid(
  values: {
    type: string;
    percentOff: number | null;
    amountOff: number | null;
    startsAt: Date | null;
    endsAt: Date | null;
    usageLimit: number | null;
  },
  input: DiscountUpdate,
  currency: string,
  usedCount: number,
): void {
  const errors: { path: string; code: string }[] = [];
  if (values.type === 'percent') {
    if (values.percentOff === null) errors.push({ path: 'percentOff', code: 'required' });
    if (input.amountOff) errors.push({ path: 'amountOff', code: 'not_allowed' });
  } else if (values.type === 'fixed') {
    if (values.amountOff === null) errors.push({ path: 'amountOff', code: 'required' });
    if (input.percentOff !== undefined) errors.push({ path: 'percentOff', code: 'not_allowed' });
  } else {
    if (input.percentOff !== undefined) errors.push({ path: 'percentOff', code: 'not_allowed' });
    if (input.amountOff) errors.push({ path: 'amountOff', code: 'not_allowed' });
  }
  for (const key of ['amountOff', 'minimumOrder'] as const) {
    if (input[key] && input[key].currency !== currency) {
      errors.push({ path: `${key}.currency`, code: 'currency_mismatch' });
    }
  }
  if (values.startsAt && values.endsAt && values.endsAt <= values.startsAt) {
    errors.push({ path: 'endsAt', code: 'before_start' });
  }
  if (values.usageLimit !== null && values.usageLimit < usedCount) {
    errors.push({ path: 'usageLimit', code: 'below_used_count' });
  }
  if (errors.length) throw unprocessable('INVALID_DISCOUNT', 'Invalid discount', errors);
}
