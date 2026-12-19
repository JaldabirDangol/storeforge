import { Inject, Injectable } from '@nestjs/common';
import type {
  CheckoutQuote,
  CheckoutQuoteRequest,
  CheckoutRequest,
  CheckoutResult,
  StoreOrder,
} from '@storeforge/contracts';
import {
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
import { and, asc, eq, gt, sql } from 'drizzle-orm';
import { createHash, randomBytes } from 'node:crypto';
import type pg from 'pg';
import { PG_POOL } from '../../platform/db/index.js';
import { CartService } from '../cart/index.js';
import { CatalogService } from '../catalog/index.js';
import type { Shopper } from '../customers/index.js';
import { DiscountsService } from '../discounts/index.js';
import { InventoryService } from '../inventory/index.js';
import { queueOrderMail } from '../notifications/index.js';
import { SettingsService } from '../settings/index.js';
import { subtotalOf, totalOf } from './amounts.js';
import * as problems from './problems.js';

/** How long the confirmation link works (authentication.md, guest checkout). */
export const ORDER_ACCESS_MS = 30 * 24 * 60 * 60 * 1000;

const sha256 = (value: string) => createHash('sha256').update(value).digest('hex');

/** The storefront's order page (`routes/(store)/_store/orders.$orderId.tsx`), token in the hash. */
export function orderStatusUrl(storeOrigin: string, orderId: string, accessToken: string): string {
  return `${storeOrigin}/orders/${encodeURIComponent(orderId)}#${accessToken}`;
}

/** The only orchestrator: cart, catalog, delivery, discounts and stock become one order. */
@Injectable()
export class CheckoutService {
  private readonly tenantDb: TenantDb;

  constructor(
    @Inject(PG_POOL) pool: pg.Pool,
    private readonly carts: CartService,
    private readonly catalog: CatalogService,
    private readonly inventory: InventoryService,
    private readonly discounts: DiscountsService,
    private readonly settings: SettingsService,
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
      const found =
        input.discountCode === undefined
          ? null
          : await this.discounts.quote(tx, input.discountCode, { subtotal, currency });
      const discount = found?.ok ? found : null;
      const bank = await this.settings.bankTransferInstructions(tx);
      return {
        lines: cart.lines,
        readyForCheckout: cart.readyForCheckout,
        subtotal: cart.subtotal,
        deliveryOptions: options.map((o) => ({
          rateId: o.rateId,
          zoneName: o.zoneName,
          rateName: o.rateName,
          price: money(o.amount),
        })),
        delivery: chosen ? money(chosen.amount) : null,
        discount: discount ? { code: discount.code, amount: money(discount.amount) } : null,
        discountError: found && !found.ok ? found.reason : null,
        total: money(totalOf(subtotal, discount?.amount ?? 0, chosen?.amount ?? 0) ?? subtotal),
        paymentMethods: bank ? ['cod', 'bank_transfer'] : ['cod'],
        bankTransferInstructions: bank,
        accountEmail: shopper?.email ?? null,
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

      // A quote first, for the amount the order row needs; `redeem` below decides under a lock.
      const code = input.discountCode;
      const quoted = code
        ? await this.discounts.quote(tx, code, { subtotal, currency })
        : undefined;
      const discountAmount = quoted?.ok ? quoted.amount : 0;
      const total = totalOf(subtotal, discountAmount, rate.amount);
      if (total === null) throw problems.amountTooLarge();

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
        discountCode: quoted?.ok ? quoted.code : null,
        deliveryAmount: rate.amount,
        total,
        accessTokenHash: sha256(accessToken),
      });
      if (code) {
        // Throws 422 when the code cannot be used, which undoes everything above.
        const applied = await this.discounts.redeem(tx, tenantId, {
          code,
          orderId,
          subtotal,
          currency,
        });
        if (applied.amount !== discountAmount) throw problems.priceChanged();
      }
      // After redeem, so a refused code is reported as such and not as a changed total.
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
      const [row] = await tx
        .select()
        .from(order)
        .where(
          and(
            eq(order.id, orderId),
            eq(order.accessTokenHash, sha256(token)),
            gt(order.createdAt, new Date(Date.now() - ORDER_ACCESS_MS)),
          ),
        );
      if (!row) throw problems.orderNotFound();
      const lines = await tx
        .select()
        .from(orderLine)
        .where(eq(orderLine.orderId, orderId))
        .orderBy(asc(orderLine.position));
      const [paid] = await tx.select().from(payment).where(eq(payment.orderId, orderId));
      const [shipment] = await tx
        .select()
        .from(fulfillment)
        .where(eq(fulfillment.orderId, orderId));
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
        discount: row.discountCode
          ? { code: row.discountCode, amount: money(row.discountAmount) }
          : null,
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
        },
      };
    });
  }

  private async currency(tx: TenantTx): Promise<string> {
    const [settings] = await tx.select({ currency: tenantSettings.currency }).from(tenantSettings);
    if (!settings) throw problems.orderNotFound();
    return settings.currency;
  }
}
