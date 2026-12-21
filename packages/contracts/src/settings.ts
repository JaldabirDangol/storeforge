import { z } from 'zod';
import { Price } from './catalog.js';

/**
 * Store settings contracts (roadmap task 28): business settings, the storefront theme inputs and
 * delivery zones with flat rates, all under `/api/v1/admin` and needing `settings:manage`
 * (owner and admin). The computed theme tokens (`ThemeTokens`) are also published on the public
 * `GET /api/v1/store/storefront`. Request schemas declare every field they accept; the api's
 * validation pipe turns any other key into a 422 (`unrecognized_keys`).
 */

const text = (max: number) => z.string().trim().min(1).max(max);

function atLeastOneKey<T extends z.ZodType>(schema: T) {
  return schema.refine((v) => Object.keys(v as object).length > 0, {
    message: 'Send at least one field to change',
  });
}

const HTTPS_URL = z.url({ protocol: /^https$/ });

/** Control characters, whitespace and backslashes never belong in a href. */
function hasUnsafeChar(value: string): boolean {
  for (const ch of value) {
    const code = ch.codePointAt(0) ?? 0;
    if (code <= 0x20 || code === 0x7f || ch === '\\' || /\s/.test(ch)) return true;
  }
  return false;
}

/** A same-host path (`/pages/returns`) or an https URL, as the storefront renders hrefs. */
export function isSafeStoreHref(value: string): boolean {
  if (value.length > 2000 || hasUnsafeChar(value)) return false;
  if (value.startsWith('/')) return !value.startsWith('//');
  // https only, with no credentials in the authority part.
  return HTTPS_URL.safeParse(value).success && !/^https:\/\/[^/?#]*@/i.test(value);
}

const StoreHref = z
  .string()
  .max(2000)
  .refine(isSafeStoreHref, 'Use a path on the store (/pages/returns) or an https URL');

// ---------------------------------------------------------------------------------------------
// Business settings

/** Same shape the database check enforces on `tenant_settings.contact_phone`. */
const PHONE_PATTERN = /^[+]?[0-9][0-9 -]{4,28}[0-9]$/;

export const GA_ID_PATTERN = /^G-[A-Z0-9]{4,20}$/;
export const META_PIXEL_PATTERN = /^[0-9]{5,20}$/;

export const StoreSettings = z
  .object({
    /** The store's display name. */
    storeName: z.string().min(1).max(120),
    contactEmail: z.string().max(254).nullable(),
    contactPhone: z.string().max(30).nullable(),
    /** One-line promo bar text. */
    promoText: z.string().max(160).nullable(),
    returnsUrl: z.string().max(2000).nullable(),
    socialLinks: z
      .array(z.object({ label: z.string().min(1).max(60), href: z.string().min(1).max(2000) }))
      .max(6),
    /**
     * Bank account details and the reference to use, shown to shoppers who choose bank transfer
     * (order pages, task 21). Never part of the public storefront response.
     */
    bankTransferInstructions: z.string().max(2000).nullable(),
    /** Whether checkout offers cash on delivery. */
    codEnabled: z.boolean(),
    /** Text shoppers when staff confirm, ship, deliver or cancel their order. */
    smsOrderUpdates: z.boolean(),
    /** Read only: whether the server has an SMS provider. Without one nothing is texted. */
    smsAvailable: z.boolean(),
    /** Google Analytics 4 measurement id; loaded only after the shopper agrees. */
    gaMeasurementId: z.string().nullable(),
    /** Meta (Facebook) Pixel id; loaded only after the shopper agrees. */
    metaPixelId: z.string().nullable(),
    /** Read only for now: set when the store is created. */
    currency: z.string().regex(/^[A-Z]{3}$/),
    timezone: z.string(),
    locale: z.string(),
    updatedAt: z.iso.datetime(),
  })
  .meta({ id: 'StoreSettings' });
export type StoreSettings = z.infer<typeof StoreSettings>;

export const StoreSettingsUpdate = atLeastOneKey(
  z.object({
    codEnabled: z.boolean().optional(),
    smsOrderUpdates: z.boolean().optional(),
    gaMeasurementId: z
      .string()
      .trim()
      .regex(GA_ID_PATTERN, 'Use a measurement id such as G-ABC123DEF4')
      .nullable()
      .optional(),
    metaPixelId: z
      .string()
      .trim()
      .regex(META_PIXEL_PATTERN, 'Use the pixel id, digits only')
      .nullable()
      .optional(),
    storeName: text(120).optional(),
    contactEmail: z.email().max(254).nullable().optional(),
    contactPhone: z
      .string()
      .trim()
      .regex(PHONE_PATTERN, 'Enter a phone number')
      .nullable()
      .optional(),
    promoText: text(160).nullable().optional(),
    returnsUrl: StoreHref.nullable().optional(),
    socialLinks: z
      .array(z.object({ label: text(60), href: StoreHref }))
      .max(6)
      .optional(),
    bankTransferInstructions: text(2000).nullable().optional(),
  }),
).meta({ id: 'StoreSettingsUpdate' });
export type StoreSettingsUpdate = z.infer<typeof StoreSettingsUpdate>;

// ---------------------------------------------------------------------------------------------
// Storefront theme

/** The curated heading faces (tokens.md, "Typography"); body text stays Inter. `null` is Inter. */
export const HEADING_FONTS = [
  'inter',
  'fraunces',
  'playfair-display',
  'lora',
  'space-grotesk',
  'dm-serif-display',
] as const;
export const HeadingFont = z.enum(HEADING_FONTS).meta({ id: 'HeadingFont' });
export type HeadingFont = z.infer<typeof HeadingFont>;

/** Display name and CSS `font-family` stack of each heading face (the web app self-hosts the files). */
export const HEADING_FONT_STACKS: Readonly<Record<HeadingFont, { label: string; stack: string }>> =
  {
    inter: { label: 'Inter', stack: "'Inter Variable', Inter, system-ui, sans-serif" },
    fraunces: { label: 'Fraunces', stack: "'Fraunces Variable', Fraunces, Georgia, serif" },
    'playfair-display': {
      label: 'Playfair Display',
      stack: "'Playfair Display Variable', 'Playfair Display', Georgia, serif",
    },
    lora: { label: 'Lora', stack: "'Lora Variable', Lora, Georgia, serif" },
    'space-grotesk': {
      label: 'Space Grotesk',
      stack: "'Space Grotesk Variable', 'Space Grotesk', system-ui, sans-serif",
    },
    'dm-serif-display': {
      label: 'DM Serif Display',
      stack: "'DM Serif Display', Georgia, serif",
    },
  };

/** `#rrggbb`; the api stores it lower-case. */
export const BrandColor = z
  .string()
  .regex(/^#[0-9a-fA-F]{6}$/, 'Use a hex colour such as #7a2e1f')
  .meta({ id: 'BrandColor' });

const ASSET_KEY = new RegExp('^media/[a-z0-9][a-z0-9._/-]{0,250}$');

/**
 * A reference to the store logo: an https URL, a path on the store host (`/assets/logo.svg`), or
 * the key of an uploaded logo (`media/<key>`, set by `POST /admin/settings/theme/logo`; a PATCH may
 * only keep the current one). Anything else, including `javascript:` and `data:` URLs, is refused.
 */
export function isValidLogoRef(value: string): boolean {
  if (value.startsWith('/') || value.includes(':')) return isSafeStoreHref(value);
  return ASSET_KEY.test(value) && !value.includes('..') && !value.includes('//');
}
export const LogoRef = z
  .string()
  .min(1)
  .max(2000)
  .refine(isValidLogoRef, 'Use an https URL, a path on the store or an uploaded asset key')
  .meta({ id: 'LogoRef' });

/** Accent colours of one theme as `oklch()` strings, with the measured label contrast. */
export const ThemeTokenSet = z
  .object({
    accent: z.string(),
    accentHover: z.string(),
    accentSubtle: z.string(),
    onAccent: z.string(),
    /** Contrast ratio of `onAccent` on `accent`; at least 4.5. */
    contrast: z.number(),
    /** True when the accent differs from the merchant's colour (it had to be made darker or lighter). */
    adjusted: z.boolean(),
  })
  .meta({ id: 'ThemeTokenSet' });
export type ThemeTokenSet = z.infer<typeof ThemeTokenSet>;

/**
 * The store's computed theme (tokens.md, "Merchant brand colour"). Only the accent family changes
 * per store. `brand` is decorative (banners, borders), never for text.
 */
export const ThemeTokens = z
  .object({
    brand: z.string(),
    onBrand: z.string(),
    light: ThemeTokenSet,
    dark: ThemeTokenSet,
  })
  .meta({ id: 'ThemeTokens' });
export type ThemeTokens = z.infer<typeof ThemeTokens>;

export const StoreTheme = z
  .object({
    logoRef: z.string().max(2000).nullable(),
    /** Where the dashboard can show the logo; null without one. */
    logoUrl: z.string().nullable(),
    brandColor: z.string().nullable(),
    headingFont: HeadingFont.nullable(),
    /** Computed from `brandColor` by the theme engine; null without a brand colour. */
    tokens: ThemeTokens.nullable(),
    updatedAt: z.iso.datetime().nullable(),
  })
  .meta({ id: 'StoreTheme' });
export type StoreTheme = z.infer<typeof StoreTheme>;

export const StoreThemeUpdate = atLeastOneKey(
  z.object({
    logoRef: LogoRef.nullable().optional(),
    brandColor: BrandColor.nullable().optional(),
    headingFont: HeadingFont.nullable().optional(),
  }),
).meta({ id: 'StoreThemeUpdate' });
export type StoreThemeUpdate = z.infer<typeof StoreThemeUpdate>;

// ---------------------------------------------------------------------------------------------
// Delivery zones and flat rates

export const MAX_SHIPPING_ZONES = 50;
export const MAX_RATES_PER_ZONE = 10;
export const MAX_ZONE_REGIONS = 100;

export const ShippingRate = z
  .object({
    id: z.uuid(),
    name: z.string(),
    amount: Price,
    position: z.number().int(),
    active: z.boolean(),
  })
  .meta({ id: 'ShippingRate' });
export type ShippingRate = z.infer<typeof ShippingRate>;

export const ShippingRateInput = z
  .object({
    /** Keeps an existing rate (and its id); a new rate when omitted. */
    id: z.uuid().optional(),
    name: text(80),
    /** Must use the store's currency. */
    amount: Price,
    active: z.boolean().optional(),
  })
  .meta({ id: 'ShippingRateInput' });
export type ShippingRateInput = z.infer<typeof ShippingRateInput>;

const regions = z.array(text(80)).max(MAX_ZONE_REGIONS);
const rates = z.array(ShippingRateInput).max(MAX_RATES_PER_ZONE);

export const ShippingZone = z
  .object({
    id: z.uuid(),
    name: z.string(),
    regions: z.array(z.string()),
    position: z.number().int(),
    active: z.boolean(),
    rates: z.array(ShippingRate),
    createdAt: z.iso.datetime(),
    updatedAt: z.iso.datetime(),
  })
  .meta({ id: 'ShippingZone' });
export type ShippingZone = z.infer<typeof ShippingZone>;

export const ShippingZoneList = z
  .object({ items: z.array(ShippingZone) })
  .meta({ id: 'ShippingZoneList' });
export type ShippingZoneList = z.infer<typeof ShippingZoneList>;

export const ShippingZoneCreate = z
  .object({
    name: text(80),
    regions: regions.optional(),
    position: z.number().int().min(0).max(100_000).optional(),
    active: z.boolean().optional(),
    rates: rates.optional(),
  })
  .meta({ id: 'ShippingZoneCreate' });
export type ShippingZoneCreate = z.infer<typeof ShippingZoneCreate>;

/** `rates`, when sent, is the zone's full list: rates left out are deleted. */
export const ShippingZoneUpdate = atLeastOneKey(
  z.object({
    name: text(80).optional(),
    regions: regions.optional(),
    position: z.number().int().min(0).max(100_000).optional(),
    active: z.boolean().optional(),
    rates: rates.optional(),
  }),
).meta({ id: 'ShippingZoneUpdate' });
export type ShippingZoneUpdate = z.infer<typeof ShippingZoneUpdate>;
