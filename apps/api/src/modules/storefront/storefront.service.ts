import { Inject, Injectable } from '@nestjs/common';
import { Storefront } from '@storeforge/contracts';
import { createTenantDb, tenantSettings, type TenantDb } from '@storeforge/db';
import type pg from 'pg';
import { PG_POOL } from '../../platform/db/index.js';
import { ProblemException } from '../../platform/http/index.js';

/** Public facade of the storefront module: what the store shell shows for one store. */
@Injectable()
export class StorefrontService {
  private readonly tenantDb: TenantDb;

  constructor(@Inject(PG_POOL) pool: pg.Pool) {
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
        })
        .from(tenantSettings)
        .limit(1),
    );
    const settings = rows[0];
    if (!settings) {
      throw new ProblemException({ status: 404, code: 'NOT_FOUND', title: 'Not Found' });
    }
    return Storefront.parse({
      name: settings.storeName,
      // No data source yet: branding (logo, colour) is Phase 2 task 28; promo, social links and
      // the returns page are planned in no table; categories arrive with the catalog (Phase 2).
      logoUrl: null,
      brandColor: null,
      promo: null,
      categories: [],
      contact: { phone: settings.contactPhone, email: settings.contactEmail },
      social: [],
      returnsUrl: null,
    });
  }
}
