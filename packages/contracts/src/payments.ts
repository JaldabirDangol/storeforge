import { z } from 'zod';
import { Price } from './catalog.js';
import { OnlinePaymentMethod } from './checkout.js';
import { PageQuery, pageOf } from './pagination.js';

/**
 * Online payments and refunds. A payment counts only after the api has asked the provider about
 * it; nothing a browser brings back is believed.
 */

const text = (max: number) =>
  z
    .string()
    .trim()
    .min(1)
    .max(max)
    .regex(/^[^\p{Cc}]*$/u, 'No control characters');

/** How the browser gets to the provider. `paid` means there is nothing left to pay. */
export const PaymentStart = z
  .discriminatedUnion('type', [
    z.object({ type: z.literal('redirect'), url: z.url() }),
    z.object({
      type: z.literal('form'),
      /** Where to POST the fields as a form. */
      url: z.url(),
      fields: z.record(z.string(), z.string()),
    }),
    z.object({ type: z.literal('paid') }),
  ])
  .meta({ id: 'PaymentStart' });
export type PaymentStart = z.infer<typeof PaymentStart>;

export const PaymentProviderSetting = z
  .object({
    provider: z.enum(['khalti', 'esewa', 'fonepay']),
    /** The server has what this provider needs. */
    available: z.boolean(),
    mode: z.enum(['test', 'live']).nullable(),
    /** The merchant switched it on. Offered at checkout only when also `available`. */
    enabled: z.boolean(),
    /** Why it is not available. */
    note: z.string().nullable(),
  })
  .meta({ id: 'PaymentProviderSetting' });
export type PaymentProviderSetting = z.infer<typeof PaymentProviderSetting>;

export const PaymentSettings = z
  .object({ providers: z.array(PaymentProviderSetting) })
  .meta({ id: 'PaymentSettings' });
export type PaymentSettings = z.infer<typeof PaymentSettings>;

export const PaymentSettingsUpdate = z
  .object({
    /** The complete list of providers to offer. */
    enabled: z.array(OnlinePaymentMethod).max(OnlinePaymentMethod.options.length),
  })
  .meta({ id: 'PaymentSettingsUpdate' });
export type PaymentSettingsUpdate = z.infer<typeof PaymentSettingsUpdate>;

export const PaymentAttemptStatus = z.enum(['open', 'completed', 'closed', 'review', 'resolved']);
export type PaymentAttemptStatus = z.infer<typeof PaymentAttemptStatus>;

export const AdminPaymentAttempt = z
  .object({
    id: z.uuid(),
    orderId: z.uuid(),
    orderNumber: z.number().int(),
    provider: OnlinePaymentMethod,
    mode: z.enum(['test', 'live']),
    status: PaymentAttemptStatus,
    /** The provider's last status word. */
    providerStatus: z.string().nullable(),
    providerRef: z.string().nullable(),
    transactionId: z.string().nullable(),
    amount: Price,
    note: z.string().nullable(),
    createdAt: z.iso.datetime(),
    checkedAt: z.iso.datetime().nullable(),
  })
  .meta({ id: 'AdminPaymentAttempt' });
export type AdminPaymentAttempt = z.infer<typeof AdminPaymentAttempt>;

export const PaymentResolveRequest = z
  .object({
    /** What was checked and done, for the record. */
    note: text(300),
  })
  .meta({ id: 'PaymentResolveRequest' });
export type PaymentResolveRequest = z.infer<typeof PaymentResolveRequest>;

export const AdminPaymentListQuery = PageQuery.extend({ status: PaymentAttemptStatus.optional() });
export type AdminPaymentListQuery = z.infer<typeof AdminPaymentListQuery>;

export const AdminPaymentPage = pageOf(AdminPaymentAttempt).meta({ id: 'AdminPaymentPage' });

export const AdminRefund = z
  .object({
    id: z.uuid(),
    amount: Price,
    reason: z.string().nullable(),
    createdAt: z.iso.datetime(),
    paidAt: z.iso.datetime().nullable(),
    reference: z.string().nullable(),
    /** `unknown`: the provider may or may not have sent it; check there before anything else. */
    providerState: z.enum(['sending', 'failed', 'unknown']).nullable(),
    providerMessage: z.string().nullable(),
    /** The provider's API can be asked to send this one. */
    canSend: z.boolean(),
  })
  .meta({ id: 'AdminRefund' });
export type AdminRefund = z.infer<typeof AdminRefund>;

export const AdminOrderPayments = z
  .object({
    attempts: z.array(AdminPaymentAttempt),
    refunds: z.array(AdminRefund),
    /** Paid and not yet owed back: the most a new refund can be. */
    refundable: Price,
  })
  .meta({ id: 'AdminOrderPayments' });
export type AdminOrderPayments = z.infer<typeof AdminOrderPayments>;

export const RefundCreateRequest = z
  .object({
    /** Minor units of the order's currency. */
    amount: z.number().int().min(1),
    reason: text(200).optional(),
  })
  .meta({ id: 'RefundCreateRequest' });
export type RefundCreateRequest = z.infer<typeof RefundCreateRequest>;

export const RefundSendRequest = z
  .object({
    /** Khalti asks for the account's mobile number when the money came from a bank. */
    mobile: z
      .string()
      .trim()
      .regex(/^9\d{9}$/, 'Enter a 10 digit mobile number')
      .optional(),
  })
  .meta({ id: 'RefundSendRequest' });
export type RefundSendRequest = z.infer<typeof RefundSendRequest>;
