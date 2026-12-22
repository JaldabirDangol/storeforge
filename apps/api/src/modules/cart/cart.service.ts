import { Inject, Injectable } from '@nestjs/common';
import {
  MAX_CART_LINES,
  MAX_CART_LINE_QUANTITY,
  type Cart,
  type CartItemAdd,
  type CartItemUpdate,
  type CartLine,
  type CartLineStatus,
} from '@storeforge/contracts';
import {
  cart,
  cartItem,
  createTenantDb,
  tenantSettings,
  uuidv7,
  type TenantDb,
  type TenantTx,
} from '@storeforge/db';
import { and, asc, count, eq, gt, inArray, lt, sql } from 'drizzle-orm';
import type pg from 'pg';
import { PG_POOL } from '../../platform/db/index.js';
import { CatalogService, type PublishedImage, type SellableVariant } from '../catalog/index.js';
import { InventoryService } from '../inventory/index.js';
import { PricingService, type Price } from '../promotions/index.js';
import { CART_TTL_SECONDS, hashCartToken, newCartToken } from './cart-token.js';
import { cartLimit, insufficientStock, itemUnavailable, notFound } from './problems.js';

/** Expired carts removed, at most, each time a new one is created. */
const PURGE_BATCH = 100;

type CartRow = typeof cart.$inferSelect;
type ItemRow = typeof cartItem.$inferSelect;

/** A cart as read in one transaction; `images` are added after it. */
interface Snapshot {
  row: CartRow | null;
  items: ItemRow[];
  variants: Map<string, SellableVariant>;
  stock: Map<string, number>;
  currency: string;
  /** The offers on the orderable lines, whose ids are `priced`, in the same order. */
  price: Price;
  priced: string[];
}

/** What a change did: the cart to show, and the token when a new cart was made. */
export interface CartResult {
  cart: Cart;
  newToken: string | null;
}

/**
 * Public facade of the cart module (roadmap task 20). Prices, totals and stock are read from the
 * catalog and inventory facades every time; the cart stores only which variant and how many.
 * Nothing is reserved: stock is taken when the order is placed (task 21).
 *
 * A cart is found by its token's hash inside the store's tenant, so another store's token finds
 * nothing. Shopper accounts (task 22) attach `cart.customer_id`.
 */
@Injectable()
export class CartService {
  private readonly tenantDb: TenantDb;

  constructor(
    @Inject(PG_POOL) pool: pg.Pool,
    private readonly catalog: CatalogService,
    private readonly inventory: InventoryService,
    private readonly pricing: PricingService,
  ) {
    this.tenantDb = createTenantDb(pool);
  }

  /** Whether `token` names a live cart of this store. */
  async exists(tenantId: string, token: string): Promise<boolean> {
    return this.tenantDb.run(
      { tenantId },
      async (tx) => (await this.find(tx, token, false)) !== null,
    );
  }

  /** The cart of `token`; an empty view (`expiresAt: null`) when there is none. Writes nothing. */
  async get(tenantId: string, token: string | null): Promise<Cart> {
    const snapshot = await this.tenantDb.run({ tenantId }, async (tx) =>
      this.snapshot(tx, tenantId, token ? await this.find(tx, token, false) : null),
    );
    return this.view(tenantId, snapshot);
  }

  /** The existing cart of `token`, or a new empty one. */
  async create(tenantId: string, token: string | null): Promise<CartResult> {
    return this.change(tenantId, token, true, () => Promise.resolve());
  }

  /** Adds units of a variant, creating the cart when there is none. */
  async addItem(tenantId: string, token: string | null, input: CartItemAdd): Promise<CartResult> {
    return this.change(tenantId, token, true, async (tx, row) => {
      const variants = await this.catalog.sellableVariants(tx, [input.variantId]);
      const variant = variants.get(input.variantId);
      // Draft, archived, deleted and other stores' variants all look the same.
      if (!variant || variant.currency !== (await this.currency(tx))) throw notFound('Product');
      const [line] = await tx
        .select()
        .from(cartItem)
        .where(and(eq(cartItem.cartId, row.id), eq(cartItem.variantId, input.variantId)));
      const wanted = (line?.quantity ?? 0) + input.quantity;
      await this.assertOrderable(tx, variant, wanted);
      if (line) {
        await tx
          .update(cartItem)
          .set({ quantity: wanted, updatedAt: new Date() })
          .where(eq(cartItem.id, line.id));
        return;
      }
      const [lines] = await tx
        .select({ n: count() })
        .from(cartItem)
        .where(eq(cartItem.cartId, row.id));
      if (lines!.n >= MAX_CART_LINES) {
        throw cartLimit('CART_FULL', `A cart holds at most ${MAX_CART_LINES} different items.`);
      }
      await tx.insert(cartItem).values({
        tenantId,
        cartId: row.id,
        variantId: variant.variantId,
        productTitle: variant.productTitle,
        variantLabel: variant.label,
        quantity: wanted,
      });
    });
  }

  /**
   * Adds as much of each item as can be bought now (reorder), in one change. `added` holds the
   * units that went in for each item, in the order given.
   */
  async addAvailable(
    tenantId: string,
    token: string | null,
    items: readonly { variantId: string | null; quantity: number }[],
  ): Promise<CartResult & { added: number[] }> {
    const added: number[] = [];
    const result = await this.change(tenantId, token, true, async (tx, row) => {
      const ids = items.flatMap((i) => (i.variantId ? [i.variantId] : []));
      const variants = await this.catalog.sellableVariants(tx, ids);
      const stock = await this.inventory.available(tx, ids);
      const currency = await this.currency(tx);
      const lines = await tx.select().from(cartItem).where(eq(cartItem.cartId, row.id));
      const held = new Map(lines.map((l) => [l.variantId, l]));
      let count = lines.length;
      for (const item of items) {
        const variant = item.variantId ? variants.get(item.variantId) : undefined;
        const line = variant ? held.get(variant.variantId) : undefined;
        const have = line?.quantity ?? 0;
        const room =
          variant && variant.currency === currency && (line || count < MAX_CART_LINES)
            ? Math.min(stock.get(variant.variantId) ?? 0, MAX_CART_LINE_QUANTITY) - have
            : 0;
        const quantity = Math.max(0, Math.min(item.quantity, room));
        if (
          !variant ||
          quantity === 0 ||
          !Number.isSafeInteger(variant.priceAmount * (have + quantity))
        ) {
          added.push(0);
          continue;
        }
        added.push(quantity);
        if (line) {
          line.quantity += quantity;
          await tx
            .update(cartItem)
            .set({ quantity: line.quantity, updatedAt: new Date() })
            .where(eq(cartItem.id, line.id));
          continue;
        }
        const [inserted] = await tx
          .insert(cartItem)
          .values({
            tenantId,
            cartId: row.id,
            variantId: variant.variantId,
            productTitle: variant.productTitle,
            variantLabel: variant.label,
            quantity,
          })
          .returning();
        held.set(variant.variantId, inserted!);
        count += 1;
      }
    });
    return { ...result, added };
  }

  /** Sets the quantity of one line. Lowering it is always allowed. */
  async updateItem(
    tenantId: string,
    token: string | null,
    itemId: string,
    input: CartItemUpdate,
  ): Promise<CartResult> {
    return this.change(tenantId, token, false, async (tx, row) => {
      const line = await this.lineOf(tx, row, itemId);
      if (input.quantity > line.quantity) {
        const variants = await this.catalog.sellableVariants(
          tx,
          line.variantId ? [line.variantId] : [],
        );
        const variant = line.variantId ? variants.get(line.variantId) : undefined;
        if (!variant || variant.currency !== (await this.currency(tx))) throw itemUnavailable();
        await this.assertOrderable(tx, variant, input.quantity);
      }
      await tx
        .update(cartItem)
        .set({ quantity: input.quantity, updatedAt: new Date() })
        .where(eq(cartItem.id, line.id));
    });
  }

  async removeItem(tenantId: string, token: string | null, itemId: string): Promise<CartResult> {
    return this.change(tenantId, token, false, async (tx, row) => {
      const line = await this.lineOf(tx, row, itemId);
      await tx.delete(cartItem).where(eq(cartItem.id, line.id));
    });
  }

  // ---- for checkout, inside its transaction ---------------------------------------------------

  /** The live cart of `token`, its row locked until the transaction ends, or null. */
  async lockForCheckout(tx: TenantTx, token: string) {
    const row = await this.find(tx, token, true);
    if (!row) return null;
    const items = await tx
      .select({ variantId: cartItem.variantId, quantity: cartItem.quantity })
      .from(cartItem)
      .where(eq(cartItem.cartId, row.id))
      .orderBy(asc(cartItem.createdAt), asc(cartItem.id));
    return { cartId: row.id, items };
  }

  /** Removes every line once they have become an order. */
  async empty(tx: TenantTx, cartId: string): Promise<void> {
    await tx.delete(cartItem).where(eq(cartItem.cartId, cartId));
  }

  // ---- internals -----------------------------------------------------------------------------

  /**
   * One change to one cart: the cart row is locked (so two requests of one shopper cannot both
   * pass a check), `apply` runs, and the expiry moves forward. All or nothing.
   */
  private async change(
    tenantId: string,
    token: string | null,
    mayCreate: boolean,
    apply: (tx: TenantTx, row: CartRow) => Promise<void>,
  ): Promise<CartResult> {
    let newToken: string | null = null;
    const snapshot = await this.tenantDb.run({ tenantId }, async (tx) => {
      let row = token ? await this.find(tx, token, true) : null;
      const expiresAt = new Date(Date.now() + CART_TTL_SECONDS * 1000);
      if (!row) {
        if (!mayCreate) throw notFound('Cart');
        await this.purgeExpired(tx);
        // Never reuse the caller's token: a planted cookie must not become a real cart.
        newToken = newCartToken();
        const [inserted] = await tx
          .insert(cart)
          .values({ tenantId, id: uuidv7(), tokenHash: hashCartToken(newToken), expiresAt })
          .returning();
        row = inserted!;
      }
      await apply(tx, row);
      const [updated] = await tx
        .update(cart)
        .set({ expiresAt, updatedAt: new Date() })
        .where(eq(cart.id, row.id))
        .returning();
      return this.snapshot(tx, tenantId, updated!);
    });
    return { cart: await this.view(tenantId, snapshot), newToken };
  }

  private async find(tx: TenantTx, token: string, lock: boolean): Promise<CartRow | null> {
    const query = tx
      .select()
      .from(cart)
      .where(and(eq(cart.tokenHash, hashCartToken(token)), gt(cart.expiresAt, new Date())));
    const [row] = await (lock ? query.for('update') : query);
    return row ?? null;
  }

  private async lineOf(tx: TenantTx, row: CartRow, itemId: string): Promise<ItemRow> {
    const [line] = await tx
      .select()
      .from(cartItem)
      .where(and(eq(cartItem.cartId, row.id), eq(cartItem.id, itemId)));
    if (!line) throw notFound('Cart item');
    return line;
  }

  private async assertOrderable(
    tx: TenantTx,
    variant: SellableVariant,
    quantity: number,
  ): Promise<void> {
    const stock = await this.inventory.available(tx, [variant.variantId]);
    const available = stock.get(variant.variantId) ?? 0;
    if (quantity > available) throw insufficientStock(available);
    if (quantity > MAX_CART_LINE_QUANTITY) {
      throw cartLimit('QUANTITY_LIMIT', `At most ${MAX_CART_LINE_QUANTITY} of one item.`);
    }
    if (!Number.isSafeInteger(variant.priceAmount * quantity)) {
      throw cartLimit('AMOUNT_TOO_LARGE', 'The total of this line is too large.');
    }
  }

  /** Deletes some of this store's expired carts (their lines go with them). */
  private async purgeExpired(tx: TenantTx): Promise<void> {
    const expired = tx
      .select({ id: cart.id })
      .from(cart)
      .where(lt(cart.expiresAt, new Date()))
      .limit(PURGE_BATCH)
      .for('update', { skipLocked: true });
    await tx.delete(cart).where(inArray(cart.id, sql`(${expired})`));
  }

  private async currency(tx: TenantTx): Promise<string> {
    const [settings] = await tx.select({ currency: tenantSettings.currency }).from(tenantSettings);
    if (!settings) throw notFound('Store');
    return settings.currency;
  }

  private async snapshot(tx: TenantTx, tenantId: string, row: CartRow | null): Promise<Snapshot> {
    const currency = await this.currency(tx);
    const items = row
      ? await tx
          .select()
          .from(cartItem)
          .where(eq(cartItem.cartId, row.id))
          .orderBy(asc(cartItem.createdAt), asc(cartItem.id))
      : [];
    const ids = items.flatMap((i) => (i.variantId ? [i.variantId] : []));
    const variants = await this.catalog.sellableVariants(tx, ids);
    const stock = await this.inventory.available(tx, ids);
    let sum = 0;
    const orderable = items.flatMap((item) => {
      const variant = item.variantId ? variants.get(item.variantId) : undefined;
      if (
        !variant ||
        variant.currency !== currency ||
        (stock.get(variant.variantId) ?? 0) <= 0 ||
        !Number.isSafeInteger(sum + variant.priceAmount * item.quantity)
      ) {
        return [];
      }
      sum += variant.priceAmount * item.quantity;
      const { productId, priceAmount: unitPrice } = variant;
      return [{ id: item.id, productId, unitPrice, quantity: item.quantity }];
    });
    const price = await this.pricing.price(tx, {
      tenantId,
      currency,
      items: orderable,
      delivery: null,
      customer: { customerId: row?.customerId },
    });
    return { row, items, currency, variants, stock, price, priced: orderable.map((o) => o.id) };
  }

  private async view(tenantId: string, s: Snapshot): Promise<Cart> {
    const images = await this.catalog.publishedImages(tenantId, [
      ...new Set([...s.variants.values()].map((v) => v.productId)),
    ]);
    const money = (amount: number) => ({ amount, currency: s.currency });
    let subtotal = 0;
    const lines = s.items.map((item): CartLine => {
      const found = item.variantId ? s.variants.get(item.variantId) : undefined;
      const variant =
        found &&
        found.currency === s.currency &&
        Number.isSafeInteger(subtotal + found.priceAmount * item.quantity)
          ? found
          : undefined;
      if (!variant) {
        return {
          id: item.id,
          variantId: item.variantId,
          productTitle: item.productTitle,
          variantLabel: item.variantLabel,
          productSlug: null,
          image: null,
          quantity: item.quantity,
          unitPrice: null,
          compareAtPrice: null,
          lineTotal: null,
          discount: null,
          status: 'unavailable',
          availableQuantity: null,
        };
      }
      const available = s.stock.get(variant.variantId) ?? 0;
      const status: CartLineStatus =
        available <= 0 ? 'out_of_stock' : available < item.quantity ? 'insufficient_stock' : 'ok';
      const total = variant.priceAmount * item.quantity;
      if (status !== 'out_of_stock') subtotal += total;
      return {
        id: item.id,
        variantId: variant.variantId,
        productTitle: variant.productTitle,
        variantLabel: variant.label,
        productSlug: variant.productSlug,
        image: thumbnail(images.get(variant.productId)?.[0]),
        quantity: item.quantity,
        unitPrice: money(variant.priceAmount),
        compareAtPrice: variant.compareAtAmount === null ? null : money(variant.compareAtAmount),
        lineTotal: money(total),
        discount: discountOf(s, item.id),
        status,
        availableQuantity: status === 'ok' ? null : available,
      };
    });
    return {
      lines,
      itemCount: lines.reduce((n, l) => n + l.quantity, 0),
      subtotal: money(subtotal),
      // Delivery is not part of the cart, so only the flag says it will be free.
      discounts: s.price.applied
        .filter((a) => a.kind !== 'free_shipping')
        .map((a) => ({ kind: a.kind, name: a.name, amount: money(a.amount) })),
      freeShipping: s.price.freeShipping,
      total: money(subtotal - s.price.discount),
      readyForCheckout: lines.length > 0 && lines.every((l) => l.status === 'ok'),
      expiresAt: s.row?.expiresAt.toISOString() ?? null,
    };
  }
}

function discountOf(s: Snapshot, itemId: string): CartLine['discount'] {
  const at = s.priced.indexOf(itemId);
  const amount = at < 0 ? 0 : s.price.lines[at]!.discount;
  return amount > 0 ? { amount, currency: s.currency } : null;
}

/** The smallest WebP file of the product's main image. */
function thumbnail(image: PublishedImage | undefined): CartLine['image'] {
  const file = image?.files.filter((f) => f.format === 'webp').sort((a, b) => a.width - b.width)[0];
  if (!image || !file) return null;
  return { url: file.url, altText: image.altText, width: file.width, height: file.height };
}
