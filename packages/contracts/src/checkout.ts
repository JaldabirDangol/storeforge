import { z } from 'zod';
import { CartLine } from './cart.js';
import { Price } from './catalog.js';
import { AppliedOffer } from './promotions.js';
import { ReferralBlock, ReferralCode } from './loyalty.js';

/**
 * Checkout (roadmap task 21). Requests carry who, where and how; every price, discount, delivery
 * charge and total is computed by the server. The api rejects unknown body fields.
 */

export const NEPAL_PROVINCES = [
  'Koshi',
  'Madhesh',
  'Bagmati',
  'Gandaki',
  'Lumbini',
  'Karnali',
  'Sudurpashchim',
] as const;

/** Online providers a shopper can be sent to. */
export const OnlinePaymentMethod = z.enum(['khalti', 'esewa']);
export type OnlinePaymentMethod = z.infer<typeof OnlinePaymentMethod>;

export const PaymentMethod = z.enum(['cod', 'bank_transfer', ...OnlinePaymentMethod.options]);
export type PaymentMethod = z.infer<typeof PaymentMethod>;

/** Trimmed, single-line text. */
export const text = (max: number) =>
  z
    .string()
    .trim()
    .min(1)
    .max(max)
    .regex(/^[^\p{Cc}]*$/u, 'No control characters');

/** A phone number as checkout takes it. */
export const DeliveryPhone = z
  .string()
  .trim()
  .regex(/^\+?[0-9][0-9 -]{5,18}[0-9]$/, 'Enter a phone number');

const discountCode = z.string().trim().min(1).max(32);

export const CheckoutQuoteRequest = z
  .object({
    province: z.enum(NEPAL_PROVINCES).optional(),
    district: text(80).optional(),
    /** One of `deliveryOptions[].rateId` of an earlier quote. */
    rateId: z.uuid().optional(),
    discountCode: discountCode.optional(),
    /** Loyalty points to spend; signed-in shoppers only. */
    redeemPoints: z.number().int().min(1).max(1_000_000_000).optional(),
    referralCode: ReferralCode.optional(),
    /** A guest's contact details, so limits and first-order codes can be checked before ordering. */
    email: z.string().trim().toLowerCase().max(254).optional(),
    phone: z.string().trim().max(20).optional(),
  })
  .meta({ id: 'CheckoutQuoteRequest' });
export type CheckoutQuoteRequest = z.infer<typeof CheckoutQuoteRequest>;

export const DeliveryOption = z
  .object({ rateId: z.uuid(), zoneName: z.string(), rateName: z.string(), price: Price })
  .meta({ id: 'DeliveryOption' });
export type DeliveryOption = z.infer<typeof DeliveryOption>;

export const CheckoutQuote = z
  .object({
    lines: z.array(CartLine),
    readyForCheckout: z.boolean(),
    subtotal: Price,
    /** Empty until province and district are given, or when the store delivers nowhere near. */
    deliveryOptions: z.array(DeliveryOption),
    /** The chosen option's price; null until a valid `rateId` is given. */
    delivery: Price.nullable(),
    discount: z.object({ code: z.string(), amount: Price }).nullable(),
    /** Why the code sent was refused, e.g. `unknown_code` or `expired`. */
    discountError: z.string().nullable(),
    /** Every offer and code taken off. `free_shipping` entries are delivery waived. */
    discounts: z.array(AppliedOffer),
    freeShipping: z.boolean(),
    /** Subtotal less the discounts, plus delivery when chosen and not free. */
    total: Price,
    paymentMethods: z.array(PaymentMethod),
    bankTransferInstructions: z.string().nullable(),
    /** The signed-in shopper's address, which the order will use; null for a guest. */
    accountEmail: z.string().nullable(),
    /** A shopper is signed in; one who signed up by phone has no `accountEmail`. */
    signedIn: z.boolean(),
    /** Null for a guest, or when the store has no loyalty program. */
    loyalty: z
      .object({
        balance: z.number().int(),
        /** The most points this order can use; 0 when below the store's minimum. */
        maxPoints: z.number().int(),
        /** The points of `redeemPoints` applied to `total`; 0 when none or refused. */
        points: z.number().int(),
        amount: Price,
        /** What this order will earn once delivered. */
        earnPoints: z.number().int(),
      })
      .nullable()
      .optional(),
    /** Set when `referralCode` was sent. */
    referral: z
      .object({ code: z.string(), refused: ReferralBlock.nullable() })
      .nullable()
      .optional(),
  })
  .meta({ id: 'CheckoutQuote' });
export type CheckoutQuote = z.infer<typeof CheckoutQuote>;

export const CheckoutRequest = z
  .object({
    /** Required for a guest; ignored for a signed-in shopper (the account's address is used). */
    email: z.string().trim().toLowerCase().max(254).pipe(z.email()).optional(),
    name: text(120),
    phone: DeliveryPhone,
    province: z.enum(NEPAL_PROVINCES),
    district: text(80),
    municipality: text(120),
    street: text(200),
    landmark: text(200).optional(),
    rateId: z.uuid(),
    paymentMethod: PaymentMethod,
    discountCode: discountCode.optional(),
    /** Loyalty points to spend. Refused (422 `POINTS_NOT_REDEEMABLE`) if they cannot be. */
    redeemPoints: z.number().int().min(1).max(1_000_000_000).optional(),
    /** A friend's code. An order is never refused over it: one that does not qualify ignores it. */
    referralCode: ReferralCode.optional(),
    /**
     * The total the shopper was shown, in minor units. Never used as a price: when the server's
     * total differs the order is refused (409 `PRICE_CHANGED`).
     */
    expectedTotal: z.number().int().min(0).optional(),
  })
  .meta({ id: 'CheckoutRequest' });
export type CheckoutRequest = z.infer<typeof CheckoutRequest>;

export const CheckoutResult = z
  .object({
    orderId: z.uuid(),
    number: z.number().int(),
    /** Opens the confirmation page for 30 days. */
    accessToken: z.string(),
  })
  .meta({ id: 'CheckoutResult' });
export type CheckoutResult = z.infer<typeof CheckoutResult>;

/** The header `GET /api/v1/store/orders/{id}` reads the access token from. */
export const ORDER_TOKEN_HEADER = 'x-order-token';
/**
 * On the api host (native apps), the guest cart token travels in this header both ways instead of
 * the `__Host-store_cart` cookie: sent with every cart and checkout call, and answered by every
 * call that creates, renews or forgets the cart (an empty value: forget it).
 */
export const CART_TOKEN_HEADER = 'X-Cart-Token';
/** On the api host (native apps): the id of the store a `/api/v1/store/*` call is for. */
export const STORE_ID_HEADER = 'X-Store-Id';

export const FulfillmentStatus = z.enum(['out_for_delivery', 'delivered']);
export type FulfillmentStatus = z.infer<typeof FulfillmentStatus>;
export const OrderFulfillment = z
  .object({
    status: FulfillmentStatus,
    courier: z.string().nullable(),
    trackingNumber: z.string().nullable(),
    shippedAt: z.iso.datetime(),
    deliveredAt: z.iso.datetime().nullable(),
  })
  .meta({ id: 'OrderFulfillment' });
export type OrderFulfillment = z.infer<typeof OrderFulfillment>;

export const StoreOrder = z
  .object({
    id: z.uuid(),
    number: z.number().int(),
    status: z.enum(['pending', 'confirmed', 'fulfilled', 'cancelled']),
    createdAt: z.iso.datetime(),
    email: z.string(),
    name: z.string(),
    phone: z.string(),
    province: z.string(),
    district: z.string(),
    municipality: z.string(),
    street: z.string(),
    landmark: z.string().nullable(),
    lines: z.array(
      z.object({
        productTitle: z.string(),
        variantLabel: z.string().nullable(),
        unitPrice: Price,
        quantity: z.number().int(),
        lineTotal: Price,
      }),
    ),
    subtotal: Price,
    /** The code's part of the discount. */
    discount: z.object({ code: z.string(), amount: Price }).nullable(),
    /** Every offer and code used; `free_shipping` entries are delivery waived. */
    discounts: z.array(AppliedOffer),
    delivery: z.object({ zoneName: z.string(), rateName: z.string(), price: Price }),
    total: Price,
    /** Null until the parcel is handed to the courier. */
    fulfillment: OrderFulfillment.nullable(),
    payment: z.object({
      method: PaymentMethod,
      status: z.enum(['pending', 'paid']),
      instructions: z.string().nullable(),
      /** True while an online payment can be started or tried again. */
      canPayOnline: z.boolean(),
    }),
  })
  .meta({ id: 'StoreOrder' });
export type StoreOrder = z.infer<typeof StoreOrder>;
