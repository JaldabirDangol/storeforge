import { z } from 'zod';
import { Price } from './catalog.js';
import { AppliedOffer } from './promotions.js';

/**
 * The storefront cart (roadmap task 20). Requests name a variant and a quantity only; every price
 * and total in a response is computed by the server from the catalog as it is now.
 */

/** Most different variants one cart may hold. */
export const MAX_CART_LINES = 50;
/** Largest quantity of one line (the database enforces the same). */
export const MAX_CART_LINE_QUANTITY = 999;

const quantity = z.number().int().min(1).max(MAX_CART_LINE_QUANTITY);

export const CartItemAdd = z
  .object({
    variantId: z.uuid(),
    /** Added to what the cart already holds of this variant. Default 1. */
    quantity: quantity.default(1),
  })
  .meta({ id: 'CartItemAdd' });
export type CartItemAdd = z.infer<typeof CartItemAdd>;

export const CartItemUpdate = z
  .object({
    /** The new quantity of the line. Remove a line with DELETE, not with 0. */
    quantity,
  })
  .meta({ id: 'CartItemUpdate' });
export type CartItemUpdate = z.infer<typeof CartItemUpdate>;

/**
 * - `ok`: can be ordered as it is.
 * - `insufficient_stock`: fewer are left than the line asks for (`availableQuantity`).
 * - `out_of_stock`: none are left.
 * - `unavailable`: the product was unpublished or archived, or the variant deleted.
 */
export const CartLineStatus = z.enum(['ok', 'insufficient_stock', 'out_of_stock', 'unavailable']);
export type CartLineStatus = z.infer<typeof CartLineStatus>;

export const CartLineImage = z.object({
  /** A path on the store host. */
  url: z.string(),
  altText: z.string().nullable(),
  width: z.number().int(),
  height: z.number().int(),
});

export const CartLine = z
  .object({
    id: z.uuid(),
    /** Null once the variant has been deleted. */
    variantId: z.uuid().nullable(),
    /** The current title; for an unavailable line, the title when it was added. */
    productTitle: z.string(),
    /** Option values such as `M / Red`; null for a product without options. */
    variantLabel: z.string().nullable(),
    /** For the product link `/p/{slug}`; null when the line is unavailable. */
    productSlug: z.string().nullable(),
    image: CartLineImage.nullable(),
    quantity: z.number().int(),
    /** Null when the line is unavailable. */
    unitPrice: Price.nullable(),
    compareAtPrice: Price.nullable(),
    lineTotal: Price.nullable(),
    /** Taken off this line by automatic offers. */
    discount: Price.nullable(),
    status: CartLineStatus,
    /** Units left, only when `status` is `insufficient_stock` or `out_of_stock`. */
    availableQuantity: z.number().int().nullable(),
  })
  .meta({ id: 'CartLine' });
export type CartLine = z.infer<typeof CartLine>;

/** The body of every `/api/v1/store/cart` response. */
export const Cart = z
  .object({
    lines: z.array(CartLine),
    /** Total units over all lines, for the header badge. */
    itemCount: z.number().int(),
    /**
     * Sum of the line totals of lines with status `ok` or `insufficient_stock`, in the store
     * currency. Delivery charges and discounts are added at checkout.
     */
    subtotal: Price,
    /** Automatic offers on these items; codes are applied at checkout. */
    discounts: z.array(AppliedOffer),
    /** The order qualifies for free delivery. */
    freeShipping: z.boolean(),
    /** Subtotal less the offers. */
    total: Price,
    /** True when there is at least one line and every line is `ok`. */
    readyForCheckout: z.boolean(),
    /** Null when there is no cart yet. */
    expiresAt: z.iso.datetime().nullable(),
  })
  .meta({ id: 'Cart' });
export type Cart = z.infer<typeof Cart>;
