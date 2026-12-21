import { Inject, Injectable } from '@nestjs/common';
import type {
  CheckoutQuote,
  CheckoutQuoteRequest,
  CheckoutRequest,
  CheckoutResult,
  Page,
  ReorderResult,
  ShopperOrderListQuery,
  ShopperOrderSummary,
  StoreOrder,
} from '@storeforge/contracts';
import {
  ONLINE_PAYMENT_METHODS,
  auditLog,
  completeIdempotencyKey,
  createTenantDb,
  fulfillment,
  order,
  orderCounter,
  orderEvent,
  orderLine,
  payment,
  tenantSettings,
  uuidv7,
  type IdempotencyKeyRef,
  type TenantDb,
  type TenantTx,
} from '@storeforge/db';
import { and, asc, desc, eq, inArray, lt, sql } from 'drizzle-orm';
import { createHash, randomBytes } from 'node:crypto';
import type pg from 'pg';
import { z } from 'zod';
import { PG_POOL } from '../../platform/db/index.js';
import { buildPage, cursorCodec } from '../../platform/http/index.js';
import { CartService } from '../cart/index.js';
import { CatalogService } from '../catalog/index.js';
import type { Shopper } from '../customers/index.js';
import { orderDiscounts } from '../discounts/index.js';
import { InventoryService } from '../inventory/index.js';
import {
  quoteLoyalty,
  recordLoyalty,
  redeemedPointsMissing,
  settleShopper,
} from '../loyalty/index.js';
import { isBlocked, OrderCancellation } from '../orders/index.js';
import { queueNewOrderMail, queueOrderMail } from '../notifications/index.js';
import { PaymentProviders } from '../payments/index.js';
import { PricingService } from '../promotions/index.js';
import { ORDER_ACCESS_MS, orderByToken } from '../returns/index.js';
import { SettingsService } from '../settings/index.js';
import { subtotalOf, totalOf } from './amounts.js';
import * as problems from './problems.js';

export { ORDER_ACCESS_MS };

const sha256 = (value: string) => createHash('sha256').update(value).digest('hex');

/** The storefront's order page (`routes/(store)/_store/orders.$orderId.tsx`), token in the hash. */
export function orderStatusUrl(storeOrigin: string, orderId: string, accessToken: string): string {
  return `${storeOrigin}/orders/${encodeURIComponent(orderId)}#${accessToken}`;
}

// Numbers are unique per store and only grow, so they are the whole keyset.
const shopperCursors = cursorCodec('store.me.orders', z.int32());

type OrderRow = typeof order.$inferSelect;

/** The only orchestrator: cart, catalog, delivery, discounts and stock become one order. */
@Injectable()
export class CheckoutService {
  private readonly tenantDb: TenantDb;

  constructor(
    @Inject(PG_POOL) pool: pg.Pool,
    private readonly carts: CartService,
    private readonly catalog: CatalogService,
    private readonly inventory: InventoryService,
    private readonly pricing: PricingService,
    private readonly settings: SettingsService,
    private readonly cancellation: OrderCancellation,
    private readonly providers: PaymentProviders,
  ) {
    this.tenantDb = createTenantDb(pool);
  }

  /** What the order would cost now. Writes and reserves nothing. */
  async quote(
    tenantId: string,
    cartToken: string | null,
    shopper: Shopper | null,
    input: CheckoutQuoteRequest,
  ): Promise<CheckoutQuote> {
    const cart = await this.carts.get(tenantId, cartToken);
    const { currency } = cart.subtotal;
    const subtotal = cart.subtotal.amount;
    const money = (amount: number) => ({ amount, currency });
    return this.tenantDb.run({ tenantId }, async (tx) => {
      const options =
        input.province && input.district
          ? await this.settings.deliveryOptions(tx, input.province, input.district)
          : [];
      const chosen = options.find((o) => o.rateId === input.rateId);
      const variants = await this.catalog.sellableVariants(
        tx,
        cart.lines.flatMap((l) => (l.variantId ? [l.variantId] : [])),
      );
      // The lines that count towards the subtotal, as the cart has them.
      const priced = cart.lines.flatMap((line) => {
        const variant = line.lineTotal && line.variantId ? variants.get(line.variantId) : undefined;
        return variant && line.status !== 'out_of_stock'
          ? [
              {
                id: line.id,
                productId: variant.productId,
                unitPrice: variant.priceAmount,
                quantity: line.quantity,
              },
            ]
          : [];
      });
      // Before pricing, so the points it may use are up to date.
      if (shopper) await settleShopper(tx, tenantId, shopper.customerId);
      const price = await this.pricing.price(tx, {
        tenantId,
        currency,
        items: priced,
        delivery: chosen?.amount ?? null,
        code: input.discountCode,
        customer: {
          customerId: shopper?.customerId,
          email: shopper?.email ?? input.email,
          phone: input.phone,
        },
        request: input,
      });
      const applied = price.applied.map((a) => ({
        kind: a.kind,
        name: a.name,
        amount: money(a.amount),
      }));
      const found = price.code;
      const bank = await this.settings.bankTransferInstructions(tx);
      const cod = await this.settings.codEnabled(tx);
      const points = await quoteLoyalty(tx, {
        shopper,
        price,
        subtotal,
        currency,
        redeemPoints: input.redeemPoints,
        referralCode: input.referralCode,
      });
      const total = totalOf(price.subtotal, price.discount, price.delivery ?? 0) ?? subtotal;
      const online = await this.providers.offered(tx, total, currency);
      return {
        lines: cart.lines.map((line) => {
          const at = priced.findIndex((p) => p.id === line.id);
          const off = at < 0 ? 0 : price.lines[at]!.discount;
          return { ...line, discount: off > 0 ? money(off) : null };
        }),
        readyForCheckout: cart.readyForCheckout,
        subtotal: cart.subtotal,
        deliveryOptions: options.map((o) => ({
          rateId: o.rateId,
          zoneName: o.zoneName,
          rateName: o.rateName,
          price: money(o.amount),
        })),
        delivery: price.delivery === null ? null : money(price.delivery),
        discount: found?.ok ? { code: found.code, amount: money(found.amount) } : null,
        discountError: found && !found.ok ? found.reason : null,
        discounts: applied,
        freeShipping: price.freeShipping,
        total: money(total),
        paymentMethods: [
          ...online,
          ...(cod ? (['cod'] as const) : []),
          ...(bank ? (['bank_transfer'] as const) : []),
        ],
        bankTransferInstructions: bank,
        accountEmail: shopper?.email ?? null,
        signedIn: shopper !== null,
        loyalty: points.loyalty,
        referral: points.referral,
      };
    });
  }

  /**
   * Places the order in one transaction: all of it happens or none. The cart row is locked, so two
   * submits of one cart cannot both order it, and the idempotency key is completed in the same
   * transaction, so a crash after the commit cannot lead a retry to a second order. The
   * confirmation mail is queued in the same transaction too (task 26), with the status link on
   * `storeOrigin` (for example `https://shop.example.com`).
   */
  async place(
    tenantId: string,
    cartToken: string | null,
    shopper: Shopper | null,
    input: CheckoutRequest,
    idempotency: IdempotencyKeyRef,
    storeOrigin: string,
  ): Promise<CheckoutResult> {
    const email = shopper?.email ?? input.email;
    if (!email) throw problems.emailRequired();

    return this.tenantDb.run({ tenantId }, async (tx) => {
      const cart = cartToken ? await this.carts.lockForCheckout(tx, cartToken) : null;
      if (!cart || cart.items.length === 0) throw problems.cartEmpty();
      const currency = await this.currency(tx);
      if (await isBlocked(tx, { email, phone: input.phone })) throw problems.orderNotAccepted();

      const variants = await this.catalog.sellableVariants(
        tx,
        cart.items.flatMap((i) => (i.variantId ? [i.variantId] : [])),
      );
      const lines = cart.items.map((item, position) => {
        const variant = item.variantId ? variants.get(item.variantId) : undefined;
        if (!variant || variant.currency !== currency) throw problems.itemUnavailable();
        return { variant, quantity: item.quantity, unitPrice: variant.priceAmount, position };
      });
      const subtotal = subtotalOf(lines);
      if (subtotal === null) throw problems.amountTooLarge();

      const rate = (await this.settings.deliveryOptions(tx, input.province, input.district)).find(
        (o) => o.rateId === input.rateId,
      );
      if (!rate) throw problems.deliveryUnavailable();
      const bank =
        input.paymentMethod === 'bank_transfer'
          ? await this.settings.bankTransferInstructions(tx)
          : null;
      if (input.paymentMethod === 'bank_transfer' && !bank) throw problems.paymentUnavailable();
      if (input.paymentMethod === 'cod' && !(await this.settings.codEnabled(tx))) {
        throw problems.paymentUnavailable();
      }

      // Offers with limits stay locked until commit; `record` below counts what was used.
      const price = await this.pricing.price(tx, {
        tenantId,
        currency,
        items: lines.map((l) => ({
          productId: l.variant.productId,
          unitPrice: l.unitPrice,
          quantity: l.quantity,
        })),
        delivery: rate.amount,
        code: input.discountCode,
        customer: { customerId: shopper?.customerId, email, phone: input.phone },
        lock: true,
        request: input,
      });
      // Points the request asked for and the price left out cannot be used.
      redeemedPointsMissing(input.redeemPoints, price);
      const discountAmount = price.discount;
      const deliveryAmount = price.delivery!;
      const total = totalOf(subtotal, discountAmount, deliveryAmount);
      if (total === null) throw problems.amountTooLarge();

      const online = (ONLINE_PAYMENT_METHODS as readonly string[]).includes(input.paymentMethod);
      if (
        online &&
        !(await this.providers.offered(tx, total, currency)).some((m) => m === input.paymentMethod)
      ) {
        throw problems.paymentUnavailable();
      }

      const orderId = uuidv7();
      await this.inventory.decrement(
        tx,
        tenantId,
        lines.map((l) => ({ variantId: l.variant.variantId, quantity: l.quantity })),
        { type: 'order', id: orderId },
      );

      const [counter] = await tx
        .insert(orderCounter)
        .values({ tenantId, lastNumber: 1 })
        .onConflictDoUpdate({
          target: orderCounter.tenantId,
          set: { lastNumber: sql`${orderCounter.lastNumber} + 1` },
        })
        .returning({ number: orderCounter.lastNumber });
      const number = counter!.number;
      const accessToken = randomBytes(32).toString('base64url');

      await tx.insert(order).values({
        tenantId,
        id: orderId,
        number,
        customerId: shopper?.customerId ?? null,
        email,
        name: input.name,
        phone: input.phone,
        province: input.province,
        district: input.district,
        municipality: input.municipality,
        street: input.street,
        landmark: input.landmark ?? null,
        deliveryZoneName: rate.zoneName,
        deliveryRateName: rate.rateName,
        currency,
        subtotal,
        discountAmount,
        discountCode: price.code?.ok ? price.code.code : null,
        appliedDiscounts: price.applied,
        deliveryAmount,
        total,
        accessTokenHash: sha256(accessToken),
      });
      // Throws 422 when the code cannot be used, which undoes everything above.
      await this.pricing.record(tx, tenantId, orderId, price);
      // Points were spent by `record`; this notes what the order earns and takes the referral.
      await recordLoyalty(tx, {
        tenantId,
        orderId,
        customerId: shopper?.customerId ?? null,
        subtotal,
        goods: subtotal - discountAmount,
        referralCode: input.referralCode,
        contact: { ...input, email },
      });
      // After record, so a refused code is reported as such and not as a changed total.
      if (input.expectedTotal !== undefined && input.expectedTotal !== total) {
        throw problems.priceChanged();
      }
      await tx.insert(orderLine).values(
        lines.map((l) => ({
          tenantId,
          orderId,
          variantId: l.variant.variantId,
          productTitle: l.variant.productTitle,
          variantLabel: l.variant.label,
          sku: l.variant.sku,
          unitPrice: l.unitPrice,
          quantity: l.quantity,
          lineTotal: l.unitPrice * l.quantity,
          discountAmount: price.lines[l.position]!.discount,
          position: l.position,
        })),
      );
      await tx.insert(orderEvent).values({ tenantId, orderId, type: 'placed' });
      await tx.insert(payment).values({
        tenantId,
        orderId,
        method: input.paymentMethod,
        amount: total,
        currency,
        instructions: bank,
      });
      // The token travels after `#`, which browsers never send to a server or put in a log.
      await queueOrderMail(tx, tenantId, orderId, 'order-placed', {
        statusUrl: orderStatusUrl(storeOrigin, orderId, accessToken),
      });
      // An online order is news to the store once it is paid for.
      if (!online) await queueNewOrderMail(tx, tenantId, orderId);
      // No name, phone or address in the audit log.
      await tx.insert(auditLog).values({
        tenantId,
        actorUserId: null,
        action: 'order.place',
        entityType: 'order',
        entityId: orderId,
        data: { number, paymentMethod: input.paymentMethod, total, currency },
      });
      await this.carts.empty(tx, cart.cartId);

      const result: CheckoutResult = { orderId, number, accessToken };
      const completed = await completeIdempotencyKey(tx, {
        ...idempotency,
        responseStatus: 201,
        responseBody: result,
      });
      // The claim is gone (it lapsed and another request took the key): do not order twice.
      if (!completed) throw new Error('idempotency claim lost during checkout');
      return result;
    });
  }

  /** The confirmation page. A wrong or old token looks like an order that does not exist. */
  async view(tenantId: string, orderId: string, token: string): Promise<StoreOrder> {
    return this.tenantDb.run({ tenantId }, async (tx) => {
      const row = await orderByToken(tx, orderId, token);
      if (!row) throw problems.orderNotFound();
      return this.storeOrder(tx, row);
    });
  }

  /** The signed-in shopper's orders at this store, newest first. */
  async shopperOrders(
    shopper: Shopper,
    query: ShopperOrderListQuery,
  ): Promise<Page<ShopperOrderSummary>> {
    const after = shopperCursors.decode(query.cursor);
    const { rows, items } = await this.tenantDb.run({ tenantId: shopper.tenantId }, async (tx) => {
      const rows = await tx
        .select({ row: order, paid: payment, shipped: fulfillment.status })
        .from(order)
        .innerJoin(payment, eq(payment.orderId, order.id))
        .leftJoin(fulfillment, eq(fulfillment.orderId, order.id))
        .where(
          and(
            eq(order.tenantId, shopper.tenantId),
            eq(order.customerId, shopper.customerId),
            after === undefined ? undefined : lt(order.number, after),
          ),
        )
        .orderBy(desc(order.number))
        .limit(query.limit + 1);
      const ids = rows.map((r) => r.row.id);
      const items: { orderId: string; count: number }[] =
        ids.length === 0
          ? []
          : await tx
              .select({
                orderId: orderLine.orderId,
                count: sql<number>`sum(${orderLine.quantity})::int`.mapWith(Number),
              })
              .from(orderLine)
              .where(inArray(orderLine.orderId, ids))
              .groupBy(orderLine.orderId);
      return { rows, items };
    });
    const counts = new Map(items.map((i) => [i.orderId, i.count] as const));
    const page = buildPage(rows, query.limit, (r) => r.row.number, shopperCursors);
    return {
      page: page.page,
      data: page.data.map(({ row, paid, shipped }) => ({
        id: row.id,
        number: row.number,
        status: row.status,
        createdAt: row.createdAt.toISOString(),
        fulfillmentStatus: shipped,
        paymentMethod: paid.method,
        paymentStatus: paid.status,
        itemCount: counts.get(row.id) ?? 0,
        total: { amount: row.total, currency: row.currency },
      })),
    };
  }

  /**
   * One of the signed-in shopper's orders. Another customer's order looks like one that does not
   * exist. No 30-day limit: that is only for the emailed link.
   */
  async shopperOrder(shopper: Shopper, orderId: string): Promise<StoreOrder> {
    return this.tenantDb.run({ tenantId: shopper.tenantId }, async (tx) => {
      const [row] = await tx
        .select()
        .from(order)
        .where(
          and(
            eq(order.tenantId, shopper.tenantId),
            eq(order.id, orderId),
            eq(order.customerId, shopper.customerId),
          ),
        );
      if (!row) throw problems.orderNotFound();
      return this.storeOrder(tx, row);
    });
  }

  /**
   * The shopper cancels their own order while the store has not confirmed it. The stock returns,
   * offers and a discount code are given back, a paid order gets a refund record and the shopper is mailed, as
   * when staff cancel.
   */
  async cancelByShopper(shopper: Shopper, orderId: string): Promise<StoreOrder> {
    const { tenantId, customerId } = shopper;
    return this.tenantDb.run({ tenantId }, async (tx) => {
      const mine = and(
        eq(order.tenantId, tenantId),
        eq(order.id, orderId),
        eq(order.customerId, customerId),
      );
      const [row] = await tx.select().from(order).where(mine).for('update');
      if (!row) throw problems.orderNotFound();
      if (row.status !== 'pending') throw problems.notCancellable();
      await this.cancellation.apply(tx, tenantId, orderId, null);
      await tx.insert(orderEvent).values({
        tenantId,
        orderId,
        type: 'cancelled',
        note: 'Cancelled by the shopper',
      });
      await tx.insert(auditLog).values({
        tenantId,
        actorUserId: null,
        action: 'order.cancel',
        entityType: 'order',
        entityId: orderId,
        data: { by: 'shopper' },
      });
      await queueOrderMail(tx, tenantId, orderId, 'order-cancelled', { cancelledByShopper: true });
      return this.storeOrder(tx, { ...row, status: 'cancelled' });
    });
  }

  /**
   * Puts what one of the shopper's orders held into the cart, at today's prices and as far as
   * stock goes.
   */
  async reorder(
    shopper: Shopper,
    orderId: string,
    cartToken: string | null,
  ): Promise<{ result: ReorderResult; newToken: string | null }> {
    const { tenantId, customerId } = shopper;
    const lines = await this.tenantDb.run({ tenantId }, async (tx) => {
      const [row] = await tx
        .select({ id: order.id })
        .from(order)
        .where(
          and(
            eq(order.tenantId, tenantId),
            eq(order.id, orderId),
            eq(order.customerId, customerId),
          ),
        );
      if (!row) throw problems.orderNotFound();
      return tx
        .select()
        .from(orderLine)
        .where(eq(orderLine.orderId, orderId))
        .orderBy(asc(orderLine.position));
    });
    const { cart, newToken, added } = await this.carts.addAvailable(tenantId, cartToken, lines);
    const missed = lines.flatMap((line, i) =>
      added[i]! < line.quantity
        ? [
            {
              productTitle: line.productTitle,
              variantLabel: line.variantLabel,
              requested: line.quantity,
              added: added[i]!,
            },
          ]
        : [],
    );
    return { result: { cart, missed }, newToken };
  }

  /** An order as the shopper sees it, with its lines, payment and shipment. */
  private async storeOrder(tx: TenantTx, row: OrderRow): Promise<StoreOrder> {
    const lines = await tx
      .select()
      .from(orderLine)
      .where(eq(orderLine.orderId, row.id))
      .orderBy(asc(orderLine.position));
    const [paid] = await tx.select().from(payment).where(eq(payment.orderId, row.id));
    const [shipment] = await tx.select().from(fulfillment).where(eq(fulfillment.orderId, row.id));
    const money = (amount: number) => ({ amount, currency: row.currency });
    return {
      id: row.id,
      number: row.number,
      status: row.status,
      createdAt: row.createdAt.toISOString(),
      email: row.email,
      name: row.name,
      phone: row.phone,
      province: row.province,
      district: row.district,
      municipality: row.municipality,
      street: row.street,
      landmark: row.landmark,
      lines: lines.map((l) => ({
        productTitle: l.productTitle,
        variantLabel: l.variantLabel,
        unitPrice: money(l.unitPrice),
        quantity: l.quantity,
        lineTotal: money(l.lineTotal),
      })),
      subtotal: money(row.subtotal),
      ...orderDiscounts(row),
      delivery: {
        zoneName: row.deliveryZoneName,
        rateName: row.deliveryRateName,
        price: money(row.deliveryAmount),
      },
      total: money(row.total),
      fulfillment: shipment
        ? {
            status: shipment.status,
            courier: shipment.courier,
            trackingNumber: shipment.trackingNumber,
            shippedAt: shipment.shippedAt.toISOString(),
            deliveredAt: shipment.deliveredAt?.toISOString() ?? null,
          }
        : null,
      payment: {
        method: paid!.method,
        status: paid!.status,
        instructions: paid!.instructions,
        canPayOnline: this.providers.canPay(row, paid!),
      },
    };
  }

  private async currency(tx: TenantTx): Promise<string> {
    const [settings] = await tx.select({ currency: tenantSettings.currency }).from(tenantSettings);
    if (!settings) throw problems.orderNotFound();
    return settings.currency;
  }
}
