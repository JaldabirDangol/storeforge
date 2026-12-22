import { z } from 'zod';
import { Price } from './catalog.js';
import { PageQuery, pageOf } from './pagination.js';

/**
 * Automatic offers. The server works out every price; these shapes only say what an offer does.
 *
 * Stacking, in this order:
 * 1. Each cart line gets at most one item offer (flash sale, product discount, quantity tier,
 *    buy X get Y or bundle). The one that saves the shopper most wins; an offer over several
 *    lines is used only when it saves more than the best single offers on those lines together.
 * 2. At most one order discount (minimum spend), the largest, on what is left.
 * 3. At most one discount code, on what is left after 1 and 2.
 * 4. Free delivery (a rule or a code) takes the delivery charge off and stacks with all of the above.
 */

export const PROMOTION_KINDS_PUBLIC = [
  'flash_sale',
  'product_discount',
  'order_discount',
  'quantity_tier',
  'buy_x_get_y',
  'bundle',
  'free_shipping',
] as const;
export const PromotionKind = z.enum(PROMOTION_KINDS_PUBLIC).meta({ id: 'PromotionKind' });
export type PromotionKind = z.infer<typeof PromotionKind>;

export const MAX_PROMOTION_TARGETS = 200;
/** Offers that are switched on and not over, at most. */
export const MAX_LIVE_PROMOTIONS = 100;

const positivePrice = Price.refine((p) => p.amount > 0, {
  message: 'Must be more than zero',
  path: ['amount'],
});
const percent = z.number().int().min(1).max(100);
const units = z.number().int().min(1).max(999);

export const PromotionTarget = z
  .discriminatedUnion('type', [
    z.object({ type: z.literal('all') }),
    z.object({
      type: z.literal('products'),
      productIds: z.array(z.uuid()).min(1).max(MAX_PROMOTION_TARGETS),
    }),
    /** Subcategories are included. */
    z.object({
      type: z.literal('categories'),
      categoryIds: z.array(z.uuid()).min(1).max(MAX_PROMOTION_TARGETS),
    }),
    z.object({
      type: z.literal('brands'),
      brands: z.array(z.string().trim().min(1).max(60)).min(1).max(MAX_PROMOTION_TARGETS),
    }),
  ])
  .meta({ id: 'PromotionTarget' });
export type PromotionTarget = z.infer<typeof PromotionTarget>;

/** Percent of the price (rounded down per unit), or a fixed amount. */
export const PromotionValue = z
  .discriminatedUnion('type', [
    z.object({ type: z.literal('percent'), percentOff: percent }),
    z.object({ type: z.literal('fixed'), amountOff: positivePrice }),
  ])
  .meta({ id: 'PromotionValue' });
export type PromotionValue = z.infer<typeof PromotionValue>;

const base = {
  name: z.string().trim().min(1).max(80),
  active: z.boolean(),
  startsAt: z.iso.datetime().nullable(),
  endsAt: z.iso.datetime().nullable(),
  /** Orders one signed-in customer may use it on; with a limit, guests do not get the offer. */
  perCustomerLimit: z.number().int().min(1).max(1000).nullable(),
};

export const PromotionInput = z
  .discriminatedUnion('kind', [
    z.object({
      ...base,
      kind: z.literal('flash_sale'),
      /** The countdown shown to shoppers ends here. */
      endsAt: z.iso.datetime(),
      target: PromotionTarget,
      value: PromotionValue,
      /** Units sold at the sale price before the sale is sold out; null for no limit. */
      stockLimit: z.number().int().min(1).max(1_000_000).nullable(),
    }),
    z.object({
      ...base,
      kind: z.literal('product_discount'),
      target: PromotionTarget,
      value: PromotionValue,
    }),
    z.object({
      ...base,
      kind: z.literal('order_discount'),
      minimumSubtotal: positivePrice.nullable(),
      value: PromotionValue,
    }),
    z.object({
      ...base,
      kind: z.literal('quantity_tier'),
      target: PromotionTarget,
      tiers: z
        .array(z.object({ minQuantity: z.number().int().min(2).max(999), percentOff: percent }))
        .min(1)
        .max(5),
    }),
    z.object({
      ...base,
      kind: z.literal('buy_x_get_y'),
      /** Bought and free (or reduced) units both come from this selection; the cheaper are reduced. */
      target: PromotionTarget,
      buyQuantity: units,
      getQuantity: units,
      /** 100 is free. */
      percentOff: percent,
    }),
    z.object({
      ...base,
      kind: z.literal('bundle'),
      items: z
        .array(z.object({ productId: z.uuid(), quantity: units }))
        .min(1)
        .max(10),
      /** What the items cost together. */
      price: positivePrice,
    }),
    z.object({
      ...base,
      kind: z.literal('free_shipping'),
      minimumSubtotal: positivePrice.nullable(),
    }),
  ])
  .meta({ id: 'PromotionInput' });
export type PromotionInput = z.infer<typeof PromotionInput>;

export const PromotionStatus = z
  .enum(['active', 'scheduled', 'expired', 'sold_out', 'disabled'])
  .meta({ id: 'PromotionStatus' });
export type PromotionStatus = z.infer<typeof PromotionStatus>;

export const Promotion = z
  .object({
    id: z.uuid(),
    status: PromotionStatus,
    /** Flash sales: units sold at the sale price. */
    unitsSold: z.number().int().min(0),
    settings: PromotionInput,
    createdAt: z.iso.datetime(),
    updatedAt: z.iso.datetime(),
  })
  .meta({ id: 'Promotion' });
export type Promotion = z.infer<typeof Promotion>;

export const PromotionListQuery = PageQuery.extend({});
export type PromotionListQuery = z.infer<typeof PromotionListQuery>;
export const PromotionPage = pageOf(Promotion).meta({ id: 'PromotionPage' });

/** One offer, code or other discount as applied to a cart or an order. */
export const AppliedOffer = z
  .object({
    /** A promotion kind, `code`, `free_shipping`, or another discount source. */
    kind: z.string(),
    name: z.string(),
    amount: Price,
  })
  .meta({ id: 'AppliedOffer' });
export type AppliedOffer = z.infer<typeof AppliedOffer>;

/** Shown beside a price that a sale or product discount has lowered. */
export const SaleBadge = z
  .object({
    name: z.string(),
    /** A flash sale's countdown; null for a standing discount. */
    endsAt: z.iso.datetime().nullable(),
    /** Units left at the sale price; null without a limit. */
    remaining: z.number().int().min(0).nullable(),
  })
  .meta({ id: 'SaleBadge' });
export type SaleBadge = z.infer<typeof SaleBadge>;

/**
 * An offer a product can take part in that does not change its listed price: a quantity tier,
 * buy X get Y, a bundle or a spend-and-save order discount. `text` states the condition, so the
 * card never suggests a price that only holds when it is met.
 */
export const DealNote = z
  .object({
    kind: z.enum(['quantity_tier', 'buy_x_get_y', 'bundle', 'order_discount']),
    name: z.string(),
    text: z.string(),
  })
  .meta({ id: 'DealNote' });
export type DealNote = z.infer<typeof DealNote>;
