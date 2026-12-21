import { z } from 'zod';
import { Price } from './catalog.js';
import { FulfillmentStatus, PaymentMethod } from './checkout.js';
import { PageQuery, pageOf } from './pagination.js';
import { normalizeNepaliMobile } from './phone.js';

/**
 * Shopper accounts on the storefront: `/api/v1/store/auth/*` and `/api/v1/store/me`
 * (docs/security/authentication.md, "Shoppers"). Staff auth is separate (auth.ts).
 */

/** Trimmed and lower-cased, so `Case@Example.com` and `case@example.COM` are one shopper. */
const ShopperEmail = z.string().trim().toLowerCase().max(254).pipe(z.email());

export const ShopperCodeRequest = z
  .object({ email: ShopperEmail })
  .meta({ id: 'ShopperCodeRequest' });
export type ShopperCodeRequest = z.infer<typeof ShopperCodeRequest>;

/** The same answer for every email, whether or not it has an account or a mail went out. */
export const ShopperCodeAccepted = z
  .object({ status: z.literal('if_valid_code_sent') })
  .meta({ id: 'ShopperCodeAccepted' });
export type ShopperCodeAccepted = z.infer<typeof ShopperCodeAccepted>;

export const ShopperVerifyRequest = z
  .object({
    email: ShopperEmail,
    code: z
      .string()
      .trim()
      .regex(/^\d{6}$/),
  })
  .meta({ id: 'ShopperVerifyRequest' });
export type ShopperVerifyRequest = z.infer<typeof ShopperVerifyRequest>;

/** A Nepali mobile number in any usual spelling; arrives as `+9779XXXXXXXXX`. */
const ShopperPhone = z
  .string()
  .trim()
  .max(24)
  .overwrite((value) => normalizeNepaliMobile(value) ?? value)
  .regex(/^\+9779[6-8]\d{8}$/, 'Enter a Nepali mobile number');

export const ShopperPhoneCodeRequest = z
  .object({ phone: ShopperPhone })
  .meta({ id: 'ShopperPhoneCodeRequest' });
export type ShopperPhoneCodeRequest = z.infer<typeof ShopperPhoneCodeRequest>;

export const ShopperPhoneVerifyRequest = z
  .object({
    phone: ShopperPhone,
    code: z
      .string()
      .trim()
      .regex(/^\d{6}$/),
  })
  .meta({ id: 'ShopperPhoneVerifyRequest' });
export type ShopperPhoneVerifyRequest = z.infer<typeof ShopperPhoneVerifyRequest>;

/** `phone` is false when the server has no SMS provider. */
export const ShopperSignInMethods = z
  .object({ email: z.boolean(), phone: z.boolean() })
  .meta({ id: 'ShopperSignInMethods' });
export type ShopperSignInMethods = z.infer<typeof ShopperSignInMethods>;

export const ShopperProfile = z
  .object({
    id: z.uuid(),
    /** Null for an account made with a phone number that has not added an address. */
    email: z.string().max(254).nullable(),
    name: z.string().max(120).nullable(),
    /** A contact number as typed; not verified. */
    phone: z.string().max(30).nullable(),
    /** The verified number the shopper can sign in with. */
    signInPhone: z.string().max(20).nullable(),
    smsOrderUpdates: z.boolean(),
    createdAt: z.iso.datetime(),
  })
  .meta({ id: 'ShopperProfile' });
export type ShopperProfile = z.infer<typeof ShopperProfile>;

export const ShopperSignInResult = z
  .object({
    customer: ShopperProfile,
    /** Only for native apps (`X-Client: native`), which send it as a bearer token. */
    token: z.string().optional(),
  })
  .meta({ id: 'ShopperSignInResult' });
export type ShopperSignInResult = z.infer<typeof ShopperSignInResult>;

/**
 * Absent fields are left alone; null clears one. The email address and the sign-in number change
 * only through a code (`/store/me/email`, `/store/me/phone`).
 */
export const ShopperProfileUpdate = z
  .object({
    name: z.string().trim().min(1).max(120).nullable().optional(),
    phone: z
      .string()
      .trim()
      .max(30)
      .regex(/^\+?[0-9][0-9 ()-]{5,}$/)
      .nullable()
      .optional(),
    smsOrderUpdates: z.boolean().optional(),
  })
  .meta({ id: 'ShopperProfileUpdate' });
export type ShopperProfileUpdate = z.infer<typeof ShopperProfileUpdate>;

/**
 * Order history (`GET /api/v1/store/me/orders`): the signed-in shopper's orders at this store,
 * newest first, including guest orders claimed at sign-in. One order in full is
 * `GET /api/v1/store/me/orders/{id}`, answered as a `StoreOrder`.
 */
export const ShopperOrderListQuery = PageQuery.extend({
  limit: z.coerce.number().int().min(1).max(50).default(20),
});
export type ShopperOrderListQuery = z.infer<typeof ShopperOrderListQuery>;

export const ShopperOrderSummary = z
  .object({
    id: z.uuid(),
    number: z.number().int(),
    status: z.enum(['pending', 'confirmed', 'fulfilled', 'cancelled']),
    createdAt: z.iso.datetime(),
    /** Null until the parcel is handed to the courier. */
    fulfillmentStatus: FulfillmentStatus.nullable(),
    paymentMethod: PaymentMethod,
    paymentStatus: z.enum(['pending', 'paid']),
    itemCount: z.number().int(),
    total: Price,
  })
  .meta({ id: 'ShopperOrderSummary' });
export type ShopperOrderSummary = z.infer<typeof ShopperOrderSummary>;

export const ShopperOrderPage = pageOf(ShopperOrderSummary).meta({ id: 'ShopperOrderPage' });
export type ShopperOrderPage = z.infer<typeof ShopperOrderPage>;
