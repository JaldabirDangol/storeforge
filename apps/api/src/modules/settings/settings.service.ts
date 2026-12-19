import { Inject, Injectable } from '@nestjs/common';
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
import type pg from 'pg';
import type { TenantContextOf } from '../../platform/auth/index.js';
import { PG_POOL } from '../../platform/db/index.js';
import { audit } from './audit.js';
import { assertIfMatch, conflict, mapConstraintError, preconditionFailed } from './problems.js';
import { knownFont, resolveLogoUrl, themeTokens, toStoreTheme } from './theme.js';

type SettingsRow = typeof tenantSettings.$inferSelect;
export interface Tagged<T> {
  body: T;
  version: number;
}

function toSettings(row: SettingsRow): StoreSettings {
  return {
    storeName: row.storeName,
    contactEmail: row.contactEmail,
    contactPhone: row.contactPhone,
    promoText: row.promoText,
    returnsUrl: row.returnsUrl,
    socialLinks: row.socialLinks,
    bankTransferInstructions: row.bankTransferInstructions,
    currency: row.currency,
    timezone: row.timezone,
    locale: row.locale,
    updatedAt: row.updatedAt.toISOString(),
  };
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

  constructor(@Inject(PG_POOL) pool: pg.Pool) {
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
    return { body: toSettings(row), version: row.version };
  }

  async update(
    ctx: TenantContextOf,
    input: StoreSettingsUpdate,
    ifMatch: string | undefined,
  ): Promise<Tagged<StoreSettings>> {
    return this.tenantDb.run(ctx, async (tx) => {
      const current = await this.lockSettings(tx);
      assertIfMatch(current.version, ifMatch, 'settings');
      const [row] = await tx
        .update(tenantSettings)
        .set({ ...input, version: sql`${tenantSettings.version} + 1`, updatedAt: new Date() })
        .where(eq(tenantSettings.tenantId, ctx.tenantId))
        .returning();
      // The field names only: the values (a bank account, for one) stay out of the audit data.
      await audit(tx, ctx, 'settings.update', 'tenant_settings', ctx.tenantId, {
        fields: Object.keys(input),
      });
      return { body: toSettings(row!), version: row!.version };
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
    try {
      return await this.tenantDb.run(ctx, async (tx) => {
        const [current] = await tx.select().from(storefrontTheme).for('update');
        assertIfMatch(current?.version ?? 0, ifMatch, 'theme');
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
