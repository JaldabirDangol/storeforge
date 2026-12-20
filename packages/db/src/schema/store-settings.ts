import { sql } from 'drizzle-orm';
import {
  bigint,
  boolean,
  check,
  foreignKey,
  index,
  integer,
  jsonb,
  primaryKey,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';
import { uuidv7 } from '../uuidv7.js';
import { tenantTable } from './tenant-table.js';

/**
 * Store branding and delivery pricing (roadmap task 28, docs/architecture/database.md "Business
 * settings" and "Commerce"). Every table is a tenant table; foreign keys between them are
 * composite `(tenant_id, x_id)`.
 */

/**
 * One row per tenant, created on the first save: the storefront theme inputs. The theme engine
 * (packages/ui `store-theme`) turns `brand_color` into the accent family; this table stores only
 * what the merchant chose.
 */
export const storefrontTheme = tenantTable(
  'storefront_theme',
  {
    /**
     * A reference to the logo, not the image: an https URL, a path on the store host, or (once the
     * media service of task 17 lands) the key of an uploaded asset. Validated by the api.
     */
    logoRef: text('logo_ref'),
    /** `#rrggbb`, lower-case. */
    brandColor: text('brand_color'),
    /** Key of one of the curated heading faces (`HEADING_FONTS` in the contracts); null is Inter. */
    headingFont: text('heading_font'),
    /** The home page's sections as the merchant arranged them; null is the standard layout. */
    homeSections: jsonb('home_sections'),
    /** Header and footer links; null shows the top categories and no extra links. */
    menu: jsonb('menu'),
    /** Layout and colour choices; null is the standard look. */
    appearance: jsonb('appearance'),
    version: integer('version').notNull().default(1),
    updatedAt: timestamp('updated_at', { withTimezone: true, mode: 'date' })
      .notNull()
      .defaultNow()
      .$onUpdate(() => new Date()),
  },
  (t) => [
    primaryKey({ name: 'storefront_theme_pkey', columns: [t.tenantId] }),
    check(
      'storefront_theme_logo_ref_check',
      sql`${t.logoRef} IS NULL OR char_length(${t.logoRef}) BETWEEN 1 AND 2000`,
    ),
    check(
      'storefront_theme_brand_color_check',
      sql`${t.brandColor} IS NULL OR ${t.brandColor} ~ '^#[0-9a-f]{6}$'`,
    ),
    check(
      'storefront_theme_heading_font_check',
      sql`${t.headingFont} IS NULL OR ${t.headingFont} ~ '^[a-z0-9-]{1,40}$'`,
    ),
    check('storefront_theme_version_check', sql`${t.version} >= 1`),
    check(
      'storefront_theme_home_sections_check',
      sql`${t.homeSections} IS NULL OR jsonb_typeof(${t.homeSections}) = 'array'`,
    ),
    check(
      'storefront_theme_menu_check',
      sql`${t.menu} IS NULL OR jsonb_typeof(${t.menu}) = 'object'`,
    ),
    check(
      'storefront_theme_appearance_check',
      sql`${t.appearance} IS NULL OR jsonb_typeof(${t.appearance}) = 'object'`,
    ),
  ],
);

const id = () =>
  uuid('id')
    .notNull()
    .$defaultFn(() => uuidv7());

/** A delivery zone: a named set of regions (provinces or districts) with its own rates. */
export const shippingZone = tenantTable(
  'shipping_zone',
  {
    id: id(),
    name: text('name').notNull(),
    /** Free-text region names (for example districts) the zone covers; matched by checkout, task 21. */
    regions: text('regions')
      .array()
      .notNull()
      .default(sql`'{}'::text[]`),
    position: integer('position').notNull().default(0),
    active: boolean('active').notNull().default(true),
    createdAt: timestamp('created_at', { withTimezone: true, mode: 'date' }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true, mode: 'date' })
      .notNull()
      .defaultNow()
      .$onUpdate(() => new Date()),
  },
  (t) => [
    primaryKey({ name: 'shipping_zone_pkey', columns: [t.tenantId, t.id] }),
    uniqueIndex('shipping_zone_name_key').on(t.tenantId, t.name),
    check('shipping_zone_name_check', sql`char_length(${t.name}) BETWEEN 1 AND 80`),
    check('shipping_zone_regions_check', sql`cardinality(${t.regions}) <= 100`),
    check('shipping_zone_position_check', sql`${t.position} BETWEEN 0 AND 100000`),
  ],
);

/** A flat delivery charge of a zone, in minor units of the store's currency. */
export const shippingRate = tenantTable(
  'shipping_rate',
  {
    id: id(),
    zoneId: uuid('zone_id').notNull(),
    name: text('name').notNull(),
    amount: bigint('amount', { mode: 'number' }).notNull(),
    position: integer('position').notNull().default(0),
    active: boolean('active').notNull().default(true),
  },
  (t) => [
    primaryKey({ name: 'shipping_rate_pkey', columns: [t.tenantId, t.id] }),
    index('shipping_rate_zone_idx').on(t.tenantId, t.zoneId, t.position),
    foreignKey({
      name: 'shipping_rate_zone_fk',
      columns: [t.tenantId, t.zoneId],
      foreignColumns: [shippingZone.tenantId, shippingZone.id],
    }).onDelete('cascade'),
    check('shipping_rate_name_check', sql`char_length(${t.name}) BETWEEN 1 AND 80`),
    check('shipping_rate_amount_check', sql`${t.amount} BETWEEN 0 AND 9007199254740991`),
    check('shipping_rate_position_check', sql`${t.position} BETWEEN 0 AND 100000`),
  ],
);
