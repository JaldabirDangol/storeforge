import { Inject, Injectable, Logger } from '@nestjs/common';
import {
  DEFAULT_HOME_SECTIONS,
  HomeSection,
  MAX_HOME_SECTIONS,
  type Homepage,
  type HomepageUpdate,
  Appearance,
  DEFAULT_APPEARANCE,
  DEFAULT_MENU,
  Menu,
  type SecurityPolicy,
} from '@storeforge/contracts';
import type {
  StoreDeliveryZone,
  StoreSettings,
  StoreSettingsUpdate,
  StoreTheme,
  StoreThemeUpdate,
} from '@storeforge/contracts';
import {
  createTenantDb,
  shippingRate,
  shippingZone,
  storefrontTheme,
  tenantSettings,
  type TenantDb,
  type TenantTx,
} from '@storeforge/db';
import { asc, eq, sql } from 'drizzle-orm';
import { randomBytes } from 'node:crypto';
import type pg from 'pg';
import { z } from 'zod';
import type { TenantContextOf } from '../../platform/auth/index.js';
import { APP_CONFIG, type AppConfig } from '../../platform/config/index.js';
import { PG_POOL } from '../../platform/db/index.js';
import { ProblemException } from '../../platform/http/index.js';
import {
  StorageService,
  decodeImageUpload,
  type StoredFile,
} from '../../platform/storage/index.js';
import { audit } from './audit.js';
import { logoRefOf, logoStorageKey, parseLogoRef, type LogoAsset } from './logo-store.js';
import {
  assertIfMatch,
  conflict,
  mapConstraintError,
  preconditionFailed,
  unprocessable,
} from './problems.js';
import { knownFont, resolveLogoUrl, themeTokens, toStoreTheme } from './theme.js';

type SettingsRow = typeof tenantSettings.$inferSelect;

const StoredSections = z.array(HomeSection).max(MAX_HOME_SECTIONS);

/** A list that no longer fits the contract falls back to the standard layout. */
function toHomepage(stored: unknown): Homepage {
  const parsed = stored == null ? null : StoredSections.safeParse(stored);
  return parsed?.success
    ? { sections: parsed.data, custom: true }
    : { sections: DEFAULT_HOME_SECTIONS, custom: false };
}
function toMenu(stored: unknown): Menu {
  const parsed = Menu.safeParse(stored);
  return parsed.success ? parsed.data : DEFAULT_MENU;
}

function toAppearance(stored: unknown): Appearance {
  const parsed = Appearance.safeParse(stored);
  return parsed.success ? parsed.data : DEFAULT_APPEARANCE;
}

export interface Tagged<T> {
  body: T;
  version: number;
}

function toSettings(row: SettingsRow, smsAvailable: boolean): StoreSettings {
  return {
    storeName: row.storeName,
    contactEmail: row.contactEmail,
    contactPhone: row.contactPhone,
    promoText: row.promoText,
    returnsUrl: row.returnsUrl,
    socialLinks: row.socialLinks,
    bankTransferInstructions: row.bankTransferInstructions,
    codEnabled: row.codEnabled,
    smsOrderUpdates: row.smsOrderUpdates,
    smsAvailable,
    gaMeasurementId: row.gaMeasurementId,
    metaPixelId: row.metaPixelId,
    currency: row.currency,
    timezone: row.timezone,
    locale: row.locale,
    updatedAt: row.updatedAt.toISOString(),
  };
}

/**
 * What an order invoice shows of the store (task 24): its name, public contact details, time zone
 * and logo. An uploaded logo is named by its asset so the orders module can serve it to staff who
 * may read orders but not settings; an https logo is passed as is; anything else is no logo.
 */
export interface InvoiceStore {
  name: string;
  email: string | null;
  phone: string | null;
  timezone: string;
  logo: { asset: LogoAsset } | { url: string } | null;
}

/** What the public storefront endpoint needs from the theme (never any other setting). */
export interface PublicTheme {
  logoUrl: string | null;
  brandColor: string | null;
  headingFont: ReturnType<typeof knownFont>;
  theme: ReturnType<typeof themeTokens>;
}

@Injectable()
export class SettingsService {
  private readonly tenantDb: TenantDb;
  private readonly logger = new Logger('StoreSettings');

  constructor(
    @Inject(PG_POOL) pool: pg.Pool,
    private readonly storage: StorageService,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
  ) {
    this.tenantDb = createTenantDb(pool);
  }

  private async lockSettings(tx: TenantTx): Promise<SettingsRow> {
    const [row] = await tx.select().from(tenantSettings).for('update');
    if (!row) throw conflict('STORE_NOT_CONFIGURED', 'The store has no settings yet');
    return row;
  }

  async get(ctx: TenantContextOf): Promise<Tagged<StoreSettings>> {
    const [row] = await this.tenantDb.run(ctx, (tx) => tx.select().from(tenantSettings));
    if (!row) throw conflict('STORE_NOT_CONFIGURED', 'The store has no settings yet');
    return { body: toSettings(row, !!this.config.sms), version: row.version };
  }

  async getSecurity(ctx: TenantContextOf): Promise<SecurityPolicy> {
    const [row] = await this.tenantDb.run(ctx, (tx) =>
      tx.select({ on: tenantSettings.requireTwoFactor }).from(tenantSettings),
    );
    return { requireTwoFactor: row?.on === true };
  }

  /**
   * Makes two-factor compulsory for every member, or not. Only the owner may, and only with
   * two-factor on themselves: so the person who can switch it off can always sign in.
   */
  async setSecurity(
    ctx: TenantContextOf,
    input: SecurityPolicy,
    ownerHasTwoFactor: boolean,
  ): Promise<SecurityPolicy> {
    if (ctx.role !== 'owner') {
      throw new ProblemException({
        status: 403,
        code: 'OWNER_ONLY',
        title: 'Forbidden',
        detail: 'Only an owner changes the sign-in rules.',
      });
    }
    if (input.requireTwoFactor && !ownerHasTwoFactor) {
      throw conflict(
        'OWNER_NEEDS_TWO_FACTOR',
        'Set up two-factor sign-in for your own account first',
        'Otherwise you could lock yourself out.',
      );
    }
    return this.tenantDb.run(ctx, async (tx) => {
      const [before] = await tx
        .select({ on: tenantSettings.requireTwoFactor })
        .from(tenantSettings);
      if (!before) throw conflict('STORE_NOT_CONFIGURED', 'The store has no settings yet');
      if (before.on !== input.requireTwoFactor) {
        await tx
          .update(tenantSettings)
          .set({
            requireTwoFactor: input.requireTwoFactor,
            version: sql`${tenantSettings.version} + 1`,
            updatedAt: new Date(),
          })
          .where(eq(tenantSettings.tenantId, ctx.tenantId));
        await audit(tx, ctx, 'settings.require_two_factor', 'tenant_settings', ctx.tenantId, {
          requireTwoFactor: input.requireTwoFactor,
        });
      }
      return input;
    });
  }

  async update(
    ctx: TenantContextOf,
    input: StoreSettingsUpdate,
    ifMatch: string | undefined,
  ): Promise<Tagged<StoreSettings>> {
    return this.tenantDb.run(ctx, async (tx) => {
      const current = await this.lockSettings(tx);
      assertIfMatch(current.version, ifMatch, 'settings');
      const next = { ...current, ...input };
      if (
        !next.codEnabled &&
        !next.bankTransferInstructions?.trim() &&
        next.onlinePaymentMethods.length === 0
      ) {
        throw unprocessable('NO_PAYMENT_METHOD', 'Shoppers need a way to pay', [
          { path: 'codEnabled', code: 'no_payment_method' },
        ]);
      }
      const [row] = await tx
        .update(tenantSettings)
        .set({ ...input, version: sql`${tenantSettings.version} + 1`, updatedAt: new Date() })
        .where(eq(tenantSettings.tenantId, ctx.tenantId))
        .returning();
      // The field names only: the values (a bank account, for one) stay out of the audit data.
      await audit(tx, ctx, 'settings.update', 'tenant_settings', ctx.tenantId, {
        fields: Object.keys(input),
      });
      return { body: toSettings(row!, !!this.config.sms), version: row!.version };
    });
  }

  async getTheme(ctx: TenantContextOf): Promise<Tagged<StoreTheme>> {
    const [row] = await this.tenantDb.run(ctx, (tx) => tx.select().from(storefrontTheme));
    return { body: toStoreTheme(row), version: row?.version ?? 0 };
  }

  async updateTheme(
    ctx: TenantContextOf,
    input: StoreThemeUpdate,
    ifMatch: string | undefined,
  ): Promise<Tagged<StoreTheme>> {
    const changes = {
      ...(input.logoRef !== undefined ? { logoRef: input.logoRef } : {}),
      ...(input.brandColor !== undefined
        ? { brandColor: input.brandColor?.toLowerCase() ?? null }
        : {}),
      ...(input.headingFont !== undefined ? { headingFont: input.headingFont } : {}),
    };
    return this.saveTheme(ctx, changes, ifMatch);
  }

  async getHomepage(ctx: TenantContextOf): Promise<Tagged<Homepage>> {
    const [row] = await this.tenantDb.run(ctx, (tx) => tx.select().from(storefrontTheme));
    return { body: toHomepage(row?.homeSections), version: row?.version ?? 0 };
  }

  async updateHomepage(
    ctx: TenantContextOf,
    input: HomepageUpdate,
    ifMatch: string | undefined,
  ): Promise<Tagged<Homepage>> {
    await this.saveTheme(ctx, { homeSections: input.sections }, ifMatch);
    return this.getHomepage(ctx);
  }

  /** The sections of the public home page, hidden ones included. */
  async publicHomeSections(tenantId: string): Promise<HomeSection[]> {
    const [row] = await this.tenantDb.run({ tenantId }, (tx) =>
      tx.select({ sections: storefrontTheme.homeSections }).from(storefrontTheme),
    );
    return toHomepage(row?.sections).sections;
  }

  async getMenu(ctx: TenantContextOf): Promise<Tagged<Menu>> {
    const [row] = await this.tenantDb.run(ctx, (tx) => tx.select().from(storefrontTheme));
    return { body: toMenu(row?.menu), version: row?.version ?? 0 };
  }

  async updateMenu(
    ctx: TenantContextOf,
    input: Menu,
    ifMatch: string | undefined,
  ): Promise<Tagged<Menu>> {
    await this.saveTheme(ctx, { menu: input }, ifMatch);
    return this.getMenu(ctx);
  }

  async getAppearance(ctx: TenantContextOf): Promise<Tagged<Appearance>> {
    const [row] = await this.tenantDb.run(ctx, (tx) => tx.select().from(storefrontTheme));
    return { body: toAppearance(row?.appearance), version: row?.version ?? 0 };
  }

  async updateAppearance(
    ctx: TenantContextOf,
    input: Appearance,
    ifMatch: string | undefined,
  ): Promise<Tagged<Appearance>> {
    await this.saveTheme(ctx, { appearance: input }, ifMatch);
    return this.getAppearance(ctx);
  }

  /** The menu and look the public shop shell needs. */
  async publicLook(tenantId: string): Promise<{ menu: Menu; appearance: Appearance }> {
    const [row] = await this.tenantDb.run({ tenantId }, (tx) =>
      tx
        .select({ menu: storefrontTheme.menu, appearance: storefrontTheme.appearance })
        .from(storefrontTheme),
    );
    return { menu: toMenu(row?.menu), appearance: toAppearance(row?.appearance) };
  }

  /**
   * Stores an uploaded logo (checked by magic bytes and re-encoded like a product image, smallest
   * WebP only) under this store's id and makes it the theme's logo. The replaced file is removed.
   */
  async uploadLogo(
    ctx: TenantContextOf,
    buffer: Buffer,
    ifMatch: string | undefined,
  ): Promise<Tagged<StoreTheme>> {
    const processed = await decodeImageUpload(buffer);
    const image = processed.files.find((f) => f.format === 'webp')!;
    const asset: LogoAsset = { assetKey: randomBytes(16).toString('hex'), file: image.name };
    const key = logoStorageKey(ctx.tenantId, asset);
    await this.storage.put(key, image.data);
    try {
      return await this.saveTheme(ctx, { logoRef: logoRefOf(asset) }, ifMatch, true);
    } catch (err) {
      await this.discard(key);
      throw err;
    }
  }

  /** The store details an invoice prints, read in the caller's transaction (RLS scopes it). */
  async invoiceStore(tx: TenantTx): Promise<InvoiceStore> {
    const [settings] = await tx.select().from(tenantSettings);
    if (!settings) throw conflict('STORE_NOT_CONFIGURED', 'The store has no settings yet');
    const [theme] = await tx.select({ logoRef: storefrontTheme.logoRef }).from(storefrontTheme);
    const ref = theme?.logoRef ?? null;
    const asset = parseLogoRef(ref);
    return {
      name: settings.storeName,
      email: settings.contactEmail,
      phone: settings.contactPhone,
      timezone: settings.timezone,
      logo: asset ? { asset } : ref?.startsWith('https://') ? { url: ref } : null,
    };
  }

  /** The current uploaded logo of `tenantId`, if `asset` names it; anything else is null. */
  async openLogo(tenantId: string, asset: LogoAsset): Promise<StoredFile | null> {
    const [row] = await this.tenantDb.run({ tenantId }, (tx) =>
      tx.select({ logoRef: storefrontTheme.logoRef }).from(storefrontTheme),
    );
    if (row?.logoRef !== logoRefOf(asset)) return null;
    return this.storage.open(logoStorageKey(tenantId, asset));
  }

  private async saveTheme(
    ctx: TenantContextOf,
    changes: {
      logoRef?: string | null;
      brandColor?: string | null;
      headingFont?: string | null;
      homeSections?: HomeSection[] | null;
      menu?: Menu;
      appearance?: Appearance;
    },
    ifMatch: string | undefined,
    uploaded = false,
  ): Promise<Tagged<StoreTheme>> {
    let replaced: LogoAsset | null = null;
    let saved: Tagged<StoreTheme>;
    try {
      saved = await this.tenantDb.run(ctx, async (tx) => {
        const [current] = await tx.select().from(storefrontTheme).for('update');
        assertIfMatch(current?.version ?? 0, ifMatch, 'theme');
        // Only an upload creates a logo key: a client cannot name a file it did not upload here.
        const ref = changes.logoRef;
        if (!uploaded && ref?.startsWith('media/') && ref !== current?.logoRef) {
          throw unprocessable('UNKNOWN_ASSET', 'Upload the logo instead of naming a file', [
            { path: 'logoRef', code: 'unknown_asset' },
          ]);
        }
        replaced =
          ref !== undefined && ref !== current?.logoRef ? parseLogoRef(current?.logoRef) : null;
        const [row] = current
          ? await tx
              .update(storefrontTheme)
              .set({
                ...changes,
                version: sql`${storefrontTheme.version} + 1`,
                updatedAt: new Date(),
              })
              .where(eq(storefrontTheme.tenantId, ctx.tenantId))
              .returning()
          : await tx
              .insert(storefrontTheme)
              .values({ tenantId: ctx.tenantId, ...changes })
              .returning();
        await audit(tx, ctx, 'theme.update', 'storefront_theme', ctx.tenantId, {
          fields: Object.keys(changes),
        });
        return { body: toStoreTheme(row), version: row!.version };
      });
    } catch (err) {
      // Two first saves racing: the second hits the primary key and must reload.
      return mapConstraintError(err, { storefront_theme_pkey: preconditionFailed('theme') });
    }
    // After the commit: a failed delete leaves an orphan file, never a dangling reference.
    if (replaced) await this.discard(logoStorageKey(ctx.tenantId, replaced));
    return saved;
  }

  private async discard(key: string): Promise<void> {
    try {
      await this.storage.remove([key]);
    } catch (err) {
      this.logger.warn(`Could not remove a logo file: ${String(err)}`);
    }
  }

  /**
   * The rates checkout offers an address, inside its transaction. The most specific zones win:
   * those naming the district, else those naming the province, else those naming no region.
   */
  async deliveryOptions(
    tx: TenantTx,
    province: string,
    district: string,
  ): Promise<{ rateId: string; zoneName: string; rateName: string; amount: number }[]> {
    const zones = await tx
      .select({ id: shippingZone.id, name: shippingZone.name, regions: shippingZone.regions })
      .from(shippingZone)
      .where(eq(shippingZone.active, true))
      .orderBy(asc(shippingZone.position), asc(shippingZone.name), asc(shippingZone.id));
    const names = (place: string) => (z: (typeof zones)[number]) =>
      z.regions.some((r) => r.trim().toLowerCase() === place.trim().toLowerCase());
    let matched = zones.filter(names(district));
    if (matched.length === 0) matched = zones.filter(names(province));
    if (matched.length === 0) matched = zones.filter((z) => z.regions.length === 0);
    if (matched.length === 0) return [];
    const rates = await tx
      .select()
      .from(shippingRate)
      .where(eq(shippingRate.active, true))
      .orderBy(asc(shippingRate.position), asc(shippingRate.name), asc(shippingRate.id));
    return matched.flatMap((z) =>
      rates
        .filter((r) => r.zoneId === z.id)
        .map((r) => ({ rateId: r.id, zoneName: z.name, rateName: r.name, amount: r.amount })),
    );
  }

  /** The store's bank transfer text; null means bank transfer is not offered. */
  async bankTransferInstructions(tx: TenantTx): Promise<string | null> {
    const [row] = await tx
      .select({ text: tenantSettings.bankTransferInstructions })
      .from(tenantSettings);
    return row?.text?.trim() || null;
  }

  async codEnabled(tx: TenantTx): Promise<boolean> {
    const [row] = await tx.select({ on: tenantSettings.codEnabled }).from(tenantSettings);
    return row?.on ?? true;
  }

  /** The active delivery zones and rates a shopper may see before checkout. */
  async publicDelivery(tenantId: string): Promise<StoreDeliveryZone[]> {
    return this.tenantDb.run({ tenantId }, async (tx) => {
      const [settings] = await tx
        .select({ currency: tenantSettings.currency })
        .from(tenantSettings);
      if (!settings) return [];
      const zones = await tx
        .select({ id: shippingZone.id, name: shippingZone.name, regions: shippingZone.regions })
        .from(shippingZone)
        .where(eq(shippingZone.active, true))
        .orderBy(asc(shippingZone.position), asc(shippingZone.name), asc(shippingZone.id));
      const rates = await tx
        .select({
          zoneId: shippingRate.zoneId,
          name: shippingRate.name,
          amount: shippingRate.amount,
        })
        .from(shippingRate)
        .where(eq(shippingRate.active, true))
        .orderBy(asc(shippingRate.position), asc(shippingRate.name), asc(shippingRate.id));
      return zones.map((z) => ({
        name: z.name,
        regions: z.regions,
        rates: rates
          .filter((r) => r.zoneId === z.id)
          .map((r) => ({ name: r.name, price: { amount: r.amount, currency: settings.currency } })),
      }));
    });
  }

  /**
   * The public face of the theme for the storefront endpoint, read for `tenantId` (RLS scopes
   * it). Logo URL, colour, heading face and computed tokens; nothing else leaves this module.
   */
  async publicTheme(tenantId: string): Promise<PublicTheme> {
    const [row] = await this.tenantDb.run({ tenantId }, (tx) => tx.select().from(storefrontTheme));
    return {
      logoUrl: resolveLogoUrl(row?.logoRef ?? null),
      brandColor: row?.brandColor ?? null,
      headingFont: knownFont(row?.headingFont ?? null),
      theme: themeTokens(row?.brandColor ?? null),
    };
  }
}
