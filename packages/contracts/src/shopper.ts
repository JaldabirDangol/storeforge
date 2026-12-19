import { z } from 'zod';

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

export const ShopperProfile = z
  .object({
    id: z.uuid(),
    email: z.string().max(254),
    name: z.string().max(120).nullable(),
    phone: z.string().max(30).nullable(),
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

/** Absent fields are left alone; null clears one. The email changes only through a new code. */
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
  })
  .meta({ id: 'ShopperProfileUpdate' });
export type ShopperProfileUpdate = z.infer<typeof ShopperProfileUpdate>;
