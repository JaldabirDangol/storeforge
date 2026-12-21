import { z } from 'zod';
import { Cart } from './cart.js';
import { DeliveryPhone, NEPAL_PROVINCES, text } from './checkout.js';

/**
 * What a signed-in shopper keeps and manages under `/api/v1/store/me`: saved addresses, the
 * wishlist, signed-in devices, reorder and account deletion.
 */

/** Most addresses one account may hold. */
export const MAX_SAVED_ADDRESSES = 10;
/** Most products on a wishlist; adding beyond it drops the oldest. */
export const MAX_WISHLIST_ITEMS = 50;

const addressFields = {
  name: text(120),
  phone: DeliveryPhone,
  province: z.enum(NEPAL_PROVINCES),
  district: text(80),
  municipality: text(120),
  street: text(200),
  landmark: text(200).nullable().optional(),
};

/** The first saved address is the default whether or not it asks to be. */
export const SavedAddressCreate = z
  .object({ ...addressFields, isDefault: z.boolean().optional() })
  .meta({ id: 'SavedAddressCreate' });
export type SavedAddressCreate = z.infer<typeof SavedAddressCreate>;

/**
 * Absent fields are left alone. `isDefault: true` moves the default here; a default is only ever
 * moved, never removed.
 */
export const SavedAddressUpdate = z
  .object({ ...addressFields, isDefault: z.literal(true) })
  .partial()
  .meta({ id: 'SavedAddressUpdate' });
export type SavedAddressUpdate = z.infer<typeof SavedAddressUpdate>;

export const SavedAddress = z
  .object({
    id: z.uuid(),
    name: z.string(),
    phone: z.string(),
    province: z.string(),
    district: z.string(),
    municipality: z.string(),
    street: z.string(),
    landmark: z.string().nullable(),
    isDefault: z.boolean(),
  })
  .meta({ id: 'SavedAddress' });
export type SavedAddress = z.infer<typeof SavedAddress>;

/** The default first, then the newest. */
export const SavedAddressList = z
  .object({ data: z.array(SavedAddress) })
  .meta({ id: 'SavedAddressList' });
export type SavedAddressList = z.infer<typeof SavedAddressList>;

const slug = z.string().min(1).max(200);

/** Adds products; also how the list kept in a browser is merged at sign-in. */
export const WishlistAdd = z
  .object({ slugs: z.array(slug).max(MAX_WISHLIST_ITEMS) })
  .meta({ id: 'WishlistAdd' });
export type WishlistAdd = z.infer<typeof WishlistAdd>;

/** Published products on the account's list, newest first. */
export const Wishlist = z.object({ slugs: z.array(z.string()) }).meta({ id: 'Wishlist' });
export type Wishlist = z.infer<typeof Wishlist>;

/** One signed-in browser or app. */
export const ShopperDevice = z
  .object({
    id: z.uuid(),
    /** What it called itself at sign-in; null when it did not say. */
    userAgent: z.string().nullable(),
    signedInAt: z.iso.datetime(),
    lastSeenAt: z.iso.datetime(),
    /** The one making this request. */
    current: z.boolean(),
  })
  .meta({ id: 'ShopperDevice' });
export type ShopperDevice = z.infer<typeof ShopperDevice>;

export const ShopperDeviceList = z
  .object({ data: z.array(ShopperDevice) })
  .meta({ id: 'ShopperDeviceList' });
export type ShopperDeviceList = z.infer<typeof ShopperDeviceList>;

export const AccountDeletionRequest = z
  .object({
    /** The code mailed by `POST /store/me/deletion/code`. */
    code: z
      .string()
      .trim()
      .regex(/^\d{6}$/),
  })
  .meta({ id: 'AccountDeletionRequest' });
export type AccountDeletionRequest = z.infer<typeof AccountDeletionRequest>;

export const ReorderResult = z
  .object({
    /** The bag as it is now. */
    cart: Cart,
    /** Lines of the old order that went in only partly, or not at all. */
    missed: z.array(
      z.object({
        productTitle: z.string(),
        variantLabel: z.string().nullable(),
        requested: z.number().int(),
        added: z.number().int(),
      }),
    ),
  })
  .meta({ id: 'ReorderResult' });
export type ReorderResult = z.infer<typeof ReorderResult>;
