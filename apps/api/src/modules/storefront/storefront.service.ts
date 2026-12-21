import { Inject, Injectable, Logger } from '@nestjs/common';
import { StoreLink, Storefront } from '@storeforge/contracts';
import { z } from 'zod';
import { createTenantDb, tenantSettings, type TenantDb } from '@storeforge/db';
import type pg from 'pg';
import { PG_POOL } from '../../platform/db/index.js';
import { ProblemException } from '../../platform/http/index.js';
import { CatalogService } from '../catalog/index.js';
import { ContentService } from '../content/index.js';
import { SettingsService } from '../settings/index.js';

/** Public facade of the storefront module: what the store shell shows for one store. */
const SocialLinks = z.array(StoreLink).max(6);
/** A footer link label holds 60 characters; a page title may hold 120. */
const linkLabel = (title: string) =>
  title.length <= 60 ? title : `${[...title].slice(0, 30).join('').trimEnd()}…`;

@Injectable()
export class StorefrontService {
  private readonly logger = new Logger(StorefrontService.name);
  private readonly tenantDb: TenantDb;

  constructor(
    @Inject(PG_POOL) pool: pg.Pool,
    private readonly catalog: CatalogService,
    private readonly settings: SettingsService,
    private readonly content: ContentService,
  ) {
    this.tenantDb = createTenantDb(pool);
  }

  /**
   * The store shell's settings for `tenantId`, read inside TenantDb (RLS scopes the read to that
   * tenant). Only named columns are selected, and the result is parsed with the contract, so
   * nothing undeclared can reach the response.
   */
  async get(tenantId: string): Promise<Storefront> {
    const rows = await this.tenantDb.run({ tenantId }, (tx) =>
      tx
        .select({
          storeName: tenantSettings.storeName,
          contactEmail: tenantSettings.contactEmail,
          contactPhone: tenantSettings.contactPhone,
          promoText: tenantSettings.promoText,
          returnsUrl: tenantSettings.returnsUrl,
          socialLinks: tenantSettings.socialLinks,
          gaMeasurementId: tenantSettings.gaMeasurementId,
          metaPixelId: tenantSettings.metaPixelId,
        })
        .from(tenantSettings)
        .limit(1),
    );
    const settings = rows[0];
    if (!settings) {
      throw new ProblemException({ status: 404, code: 'NOT_FOUND', title: 'Not Found' });
    }
    // The column is an array (database check); a malformed entry hides the links rather than
    // failing the whole store page.
    const social = SocialLinks.safeParse(settings.socialLinks);
    if (!social.success) this.logger.warn({ msg: 'ignoring malformed social_links', tenantId });
    const theme = await this.settings.publicTheme(tenantId);
    const { menu, appearance } = await this.settings.publicLook(tenantId);
    const pages = await this.content.published(tenantId);
    const links = pages.map((p) => ({ label: linkLabel(p.title), href: `/pages/${p.slug}` }));
    // Without a link of the merchant's own, the published returns page is the returns policy.
    const returnsUrl =
      settings.returnsUrl ?? links.find((l) => l.href === '/pages/returns')?.href ?? null;
    return Storefront.parse({
      name: settings.storeName,
      // Branding comes from storefront_theme (task 28); the theme is computed, never raw input.
      logoUrl: theme.logoUrl,
      brandColor: theme.brandColor,
      headingFont: theme.headingFont,
      theme: theme.theme,
      promo: settings.promoText,
      categories: menu.header ?? (await this.catalog.headerCategories(tenantId)),
      footerLinks: menu.footer,
      appearance,
      contact: { phone: settings.contactPhone, email: settings.contactEmail },
      social: social.success ? social.data : [],
      returnsUrl,
      pages: links,
      analytics: {
        gaMeasurementId: settings.gaMeasurementId,
        metaPixelId: settings.metaPixelId,
      },
    });
  }
}
