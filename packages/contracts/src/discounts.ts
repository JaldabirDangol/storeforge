import { z } from 'zod';
import { Price } from './catalog.js';
import { PageQuery, pageOf } from './pagination.js';

/**
 * Discount code contracts (roadmap task 29): one code takes a whole percentage or a fixed amount
 * off the order's items, or waives the delivery charge, with an optional minimum order, usage
 * limits and validity window. Money is `{ amount, currency }` in minor units.
 */

export const DISCOUNT_CODE_PATTERN = /^[A-Z0-9][A-Z0-9_-]{2,31}$/;
export const MAX_USAGE_LIMIT = 1_000_000_000;

export const DiscountType = z
  .enum(['percent', 'fixed', 'free_shipping'])
  .meta({ id: 'DiscountType' });
export type DiscountType = z.infer<typeof DiscountType>;

/** What a staff member or a shopper types; matching ignores case and outer spaces. */
export const DiscountCode = z
  .string()
  .trim()
  .toUpperCase()
  .regex(DISCOUNT_CODE_PATTERN, 'Use 3 to 32 letters, digits, hyphens or underscores')
  .meta({ id: 'DiscountCode' });

/** Where a code stands right now, computed by the api. */
export const DiscountStatus = z
  .enum(['active', 'scheduled', 'expired', 'used_up', 'disabled'])
  .meta({ id: 'DiscountStatus' });
export type DiscountStatus = z.infer<typeof DiscountStatus>;

export const Discount = z
  .object({
    id: z.uuid(),
    code: z.string(),
    type: DiscountType,
    /** Set for `percent` codes. */
    percentOff: z.number().int().min(1).max(100).nullable(),
    /** Set for `fixed` codes. */
    amountOff: Price.nullable(),
    minimumOrder: Price.nullable(),
    startsAt: z.iso.datetime().nullable(),
    /** The code stops working at this instant. */
    endsAt: z.iso.datetime().nullable(),
    usageLimit: z.number().int().nullable(),
    usedCount: z.number().int().min(0),
    /** Most orders one customer (account, email or phone) may use it on. */
    perCustomerLimit: z.number().int().nullable(),
    /** Only for a customer with no earlier order. */
    firstOrderOnly: z.boolean(),
    active: z.boolean(),
    status: DiscountStatus,
    createdAt: z.iso.datetime(),
    updatedAt: z.iso.datetime(),
  })
  .meta({ id: 'Discount' });
export type Discount = z.infer<typeof Discount>;

const positivePrice = Price.refine((p) => p.amount > 0, {
  message: 'Must be more than zero',
  path: ['amount'],
});

const fields = {
  code: DiscountCode,
  type: DiscountType,
  percentOff: z.number().int().min(1).max(100),
  amountOff: positivePrice,
  minimumOrder: positivePrice.nullable(),
  startsAt: z.iso.datetime().nullable(),
  endsAt: z.iso.datetime().nullable(),
  usageLimit: z.number().int().min(1).max(MAX_USAGE_LIMIT).nullable(),
  active: z.boolean(),
  perCustomerLimit: z.number().int().min(1).max(1000).nullable(),
  firstOrderOnly: z.boolean(),
};

/**
 * A `percent` code needs `percentOff` only; a `fixed` code needs `amountOff` only; a
 * `free_shipping` code takes neither and waives the delivery charge.
 */
export const DiscountCreate = z
  .object({
    code: fields.code,
    type: fields.type,
    percentOff: fields.percentOff.optional(),
    amountOff: fields.amountOff.optional(),
    minimumOrder: fields.minimumOrder.optional(),
    startsAt: fields.startsAt.optional(),
    endsAt: fields.endsAt.optional(),
    usageLimit: fields.usageLimit.optional(),
    active: fields.active.optional(),
    perCustomerLimit: fields.perCustomerLimit.optional(),
    firstOrderOnly: fields.firstOrderOnly.optional(),
  })
  .meta({ id: 'DiscountCreate' });
export type DiscountCreate = z.infer<typeof DiscountCreate>;

/**
 * Fields left out keep their value. Changing `type` needs the matching value in the same request;
 * the other one is cleared.
 */
export const DiscountUpdate = z
  .object({
    code: fields.code.optional(),
    type: fields.type.optional(),
    percentOff: fields.percentOff.optional(),
    amountOff: fields.amountOff.optional(),
    minimumOrder: fields.minimumOrder.optional(),
    startsAt: fields.startsAt.optional(),
    endsAt: fields.endsAt.optional(),
    usageLimit: fields.usageLimit.optional(),
    active: fields.active.optional(),
    perCustomerLimit: fields.perCustomerLimit.optional(),
    firstOrderOnly: fields.firstOrderOnly.optional(),
  })
  .refine((v) => Object.keys(v).length > 0, { message: 'Send at least one field to change' })
  .meta({ id: 'DiscountUpdate' });
export type DiscountUpdate = z.infer<typeof DiscountUpdate>;

/** Newest first. */
export const DiscountListQuery = PageQuery.extend({
  /** Matches part of the code. */
  q: z.string().trim().min(1).max(32).optional(),
});
export type DiscountListQuery = z.infer<typeof DiscountListQuery>;
export const DiscountPage = pageOf(Discount).meta({ id: 'DiscountPage' });
