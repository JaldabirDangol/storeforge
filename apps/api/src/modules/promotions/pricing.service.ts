import { Injectable } from '@nestjs/common';
import type { SaleBadge } from '@storeforge/contracts';
import {
  order,
  promotion,
  promotionRedemption,
  tenantSettings,
  uuidv7,
  type OrderDiscountSnapshot,
  type TenantTx,
} from '@storeforge/db';
import { and, asc, eq, gt, isNotNull, isNull, lte, ne, or, sql } from 'drizzle-orm';
import { CatalogService } from '../catalog/index.js';
import {
  DiscountsService,
  identityMatch,
  type CustomerIdentity,
  type DiscountOrder,
  type DiscountQuote,
} from '../discounts/index.js';
import { applyOffers, deduct, remainingOf, unitOffer, type Priced, type Rule } from './evaluate.js';
import { offersChanged } from './problems.js';
import { remainingUnits, toSettings, type PromotionRow } from './rows.js';
import { DiscountSources, type DiscountSourceContext } from './sources.js';

export interface PricingItem {
  productId: string;
  /** The catalog's current price of one unit. */
  unitPrice: number;
  quantity: number;
}

export interface PriceRequest {
  tenantId: string;
  currency: string;
  items: readonly PricingItem[];
  /** The chosen delivery option's price, or null while none is chosen. */
  delivery: number | null;
  code?: string | undefined;
  customer?: CustomerIdentity | undefined;
  /** True when placing an order: offers with limits are locked until it commits. */
  lock?: boolean;
  /** Passed to other discount sources. */
  request?: object;
}

export interface Price {
  subtotal: number;
  /** Total taken off the items; never more than `subtotal`. */
  discount: number;
  /** One entry per item, in order. */
  lines: Priced['lines'];
  /** What delivery costs after free delivery; null while no option is chosen. */
  delivery: number | null;
  freeShipping: boolean;
  applied: OrderDiscountSnapshot[];
  code: DiscountQuote | null;
  /** What `record` needs. */
  pending: {
    promotions: { id: string; units: number; amount: number }[];
    code: (DiscountOrder & { code: string }) | null;
    codeAmount: number;
    sources: { key: string; context: DiscountSourceContext; amount: number }[];
  };
}

export interface UnitSale {
  price: number;
  badge: SaleBadge;
}

export interface LiveSale {
  id: string;
  name: string;
  endsAt: string;
  remaining: number | null;
  target: Extract<Rule['settings'], { kind: 'flash_sale' }>['target'];
}

/**
 * The one price evaluation. Listing, cart, quote and checkout all go through here; the order keeps
 * what came out, and payment charges the order.
 */
@Injectable()
export class PricingService {
  constructor(
    private readonly catalog: CatalogService,
    private readonly discounts: DiscountsService,
    private readonly sources: DiscountSources,
  ) {}

  async price(tx: TenantTx, req: PriceRequest): Promise<Price> {
    const rows = await this.live(tx, req.currency, req.lock ?? false);
    const rules = await this.allowed(tx, rows, req.customer);
    const facts = await this.catalog.pricingFacts(
      tx,
      req.items.map((i) => i.productId),
    );
    const priced = applyOffers(
      req.items.map((i) => ({
        ...i,
        brand: facts.get(i.productId)?.brand ?? null,
        categoryIds: facts.get(i.productId)?.categoryIds ?? [],
      })),
      rules,
    );
    const pending: Price['pending'] = {
      promotions: priced.applied.flatMap((a) =>
        a.id && rules.some((r) => r.id === a.id)
          ? [{ id: a.id, units: a.units ?? 0, amount: a.amount }]
          : [],
      ),
      code: null,
      codeAmount: 0,
      sources: [],
    };
    const fee = req.delivery;
    let free = priced.freeShipping !== null;
    const waived: OrderDiscountSnapshot[] = [];
    if (priced.freeShipping && fee) {
      const { id, name } = priced.freeShipping;
      waived.push({ kind: 'free_shipping', id, name, amount: fee });
      pending.promotions.push({ id, units: 0, amount: fee });
    }

    let code: DiscountQuote | null = null;
    if (req.code !== undefined) {
      const input = {
        code: req.code,
        subtotal: remainingOf(priced),
        currency: req.currency,
        delivery: free ? 0 : fee,
        customer: req.customer,
      };
      pending.code = input;
      code = await this.discounts.quote(tx, req.code, input);
      if (code.ok) {
        pending.codeAmount = code.amount;
        if (code.freeShipping) {
          free = true;
          if (code.amount > 0) {
            waived.push({
              kind: 'free_shipping',
              id: code.discountId,
              name: code.code,
              amount: code.amount,
            });
          }
        } else {
          deduct(priced, {
            kind: 'code',
            id: code.discountId,
            name: code.code,
            amount: code.amount,
          });
        }
      }
    }

    for (const source of this.sources.all()) {
      const context: DiscountSourceContext = {
        tenantId: req.tenantId,
        currency: req.currency,
        customerId: req.customer?.customerId ?? null,
        request: req.request ?? {},
        amount: remainingOf(priced),
      };
      const found = await source.quote(tx, context);
      if (!found) continue;
      const amount = Math.min(found.amount, context.amount);
      if (amount <= 0) continue;
      deduct(priced, { kind: source.key, id: null, name: found.name, amount });
      pending.sources.push({ key: source.key, context, amount });
    }

    return {
      subtotal: priced.subtotal,
      discount: priced.subtotal - remainingOf(priced),
      lines: priced.lines,
      delivery: fee === null ? null : free ? 0 : fee,
      freeShipping: free,
      applied: [
        ...priced.applied.map(({ kind, id, name, amount }) => ({ kind, id, name, amount })),
        ...waived,
      ],
      code,
      pending,
    };
  }

  /**
   * Counts what an order used: the code, each offer's stock and the other sources. The order row
   * must exist. Throws (422 for a refused code, 409 when an offer ran out) and the caller's
   * transaction must roll back.
   */
  async record(tx: TenantTx, tenantId: string, orderId: string, price: Price): Promise<void> {
    const { promotions, code, codeAmount, sources } = price.pending;
    for (const used of promotions) {
      if (used.units > 0) {
        const [counted] = await tx
          .update(promotion)
          .set({ unitsSold: sql`${promotion.unitsSold} + ${used.units}` })
          .where(
            and(
              eq(promotion.id, used.id),
              sql`(${promotion.stockLimit} is null or ${promotion.unitsSold} + ${used.units} <= ${promotion.stockLimit})`,
            ),
          )
          .returning({ id: promotion.id });
        if (!counted) throw offersChanged();
      }
      await tx.insert(promotionRedemption).values({
        tenantId,
        id: uuidv7(),
        promotionId: used.id,
        orderId,
        units: used.units,
        amount: used.amount,
      });
    }
    if (code) {
      const applied = await this.discounts.redeem(tx, tenantId, { ...code, orderId });
      if (applied.amount !== codeAmount) throw offersChanged();
    }
    for (const used of sources) {
      const source = this.sources.all().find((s) => s.key === used.key)!;
      await source.redeem(tx, { ...used.context, orderId, amount: used.amount });
    }
  }

  /**
   * Gives back the offers a cancelled order used, sale stock included. Safe to run twice.
   * Call before `releaseDiscounts`, with stock returned in between, to lock in checkout's order.
   */
  async releaseOffers(tx: TenantTx, orderId: string): Promise<void> {
    const used = await tx
      .update(promotionRedemption)
      .set({ releasedAt: new Date() })
      .where(and(eq(promotionRedemption.orderId, orderId), isNull(promotionRedemption.releasedAt)))
      .returning({
        promotionId: promotionRedemption.promotionId,
        units: promotionRedemption.units,
      });
    for (const { promotionId, units } of used.sort((a, b) =>
      a.promotionId.localeCompare(b.promotionId),
    )) {
      if (units === 0) continue;
      await tx
        .update(promotion)
        .set({ unitsSold: sql`greatest(${promotion.unitsSold} - ${units}, 0)` })
        .where(eq(promotion.id, promotionId));
    }
  }

  /** Gives back the code and the other sources. Once per cancelled order. */
  async releaseDiscounts(tx: TenantTx, orderId: string): Promise<void> {
    await this.discounts.release(tx, orderId);
    for (const source of this.sources.all()) await source.release(tx, orderId);
  }

  /**
   * The sale price of single units, for listings and product pages: flash sales and product
   * discounts open to everyone. Keys without a sale are missing.
   */
  async unitSales(
    tx: TenantTx,
    items: readonly { key: string; productId: string; unitPrice: number }[],
  ): Promise<Map<string, UnitSale>> {
    const out = new Map<string, UnitSale>();
    if (items.length === 0) return out;
    const rows = await this.live(tx, await this.currency(tx), false);
    const rules = await this.allowed(
      tx,
      rows.filter((r) => r.kind === 'flash_sale' || r.kind === 'product_discount'),
      undefined,
    );
    if (rules.length === 0) return out;
    const facts = await this.catalog.pricingFacts(
      tx,
      items.map((i) => i.productId),
    );
    for (const item of items) {
      const found = unitOffer(
        {
          productId: item.productId,
          unitPrice: item.unitPrice,
          brand: facts.get(item.productId)?.brand ?? null,
          categoryIds: facts.get(item.productId)?.categoryIds ?? [],
        },
        rules,
      );
      if (!found) continue;
      const { settings, remaining } = found.rule;
      out.set(item.key, {
        price: found.price,
        badge: {
          name: settings.name,
          endsAt: settings.kind === 'flash_sale' ? settings.endsAt : null,
          remaining,
        },
      });
    }
    return out;
  }

  /** Flash sales running now with stock left, ending soonest first. */
  async flashSales(tx: TenantTx): Promise<LiveSale[]> {
    const rows = await this.live(tx, await this.currency(tx), false);
    return rows
      .flatMap((row): LiveSale[] => {
        const settings = toSettings(row);
        const remaining = remainingUnits(row);
        if (settings.kind !== 'flash_sale' || remaining === 0 || row.perCustomerLimit !== null) {
          return [];
        }
        const { name, endsAt, target } = settings;
        return [{ id: row.id, name, endsAt, remaining, target }];
      })
      .sort((a, b) => a.endsAt.localeCompare(b.endsAt));
  }

  private async currency(tx: TenantTx): Promise<string> {
    const [settings] = await tx.select({ currency: tenantSettings.currency }).from(tenantSettings);
    return settings?.currency ?? '';
  }

  /** Offers switched on and inside their window, in the store's currency. */
  private async live(tx: TenantTx, currency: string, lock: boolean): Promise<PromotionRow[]> {
    const now = new Date();
    const where = and(
      eq(promotion.active, true),
      eq(promotion.currency, currency),
      or(isNull(promotion.startsAt), lte(promotion.startsAt, now)),
      or(isNull(promotion.endsAt), gt(promotion.endsAt, now)),
    );
    if (lock) {
      // In id order, so two checkouts cannot deadlock. The read below sees what they committed.
      await tx
        .select({ id: promotion.id })
        .from(promotion)
        .where(
          and(where, or(isNotNull(promotion.stockLimit), isNotNull(promotion.perCustomerLimit))),
        )
        .orderBy(asc(promotion.id))
        .for('update');
    }
    return tx.select().from(promotion).where(where).orderBy(asc(promotion.id));
  }

  /** The rules this customer may use: sold-out and used-up offers are left out. */
  private async allowed(
    tx: TenantTx,
    rows: readonly PromotionRow[],
    customer: CustomerIdentity | undefined,
  ): Promise<Rule[]> {
    const rules: Rule[] = [];
    for (const row of rows) {
      const remaining = remainingUnits(row);
      if (remaining === 0) continue;
      if (row.perCustomerLimit !== null) {
        // A limit needs an account: a guest could use any number of addresses.
        if (!customer?.customerId) continue;
        const mine = identityMatch({ customerId: customer.customerId, email: customer.email });
        const [counted] = await tx
          .select({ n: sql<number>`count(*)::int` })
          .from(promotionRedemption)
          .innerJoin(order, eq(order.id, promotionRedemption.orderId))
          .where(
            and(
              eq(promotionRedemption.promotionId, row.id),
              isNull(promotionRedemption.releasedAt),
              ne(order.status, 'cancelled'),
              mine,
            ),
          );
        if (counted!.n >= row.perCustomerLimit) continue;
      }
      rules.push({ id: row.id, settings: toSettings(row), remaining });
    }
    return rules;
  }
}
