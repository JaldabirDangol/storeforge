import { Inject, Injectable } from '@nestjs/common';
import {
  STORE_PAGE_SLUGS,
  TEMPLATE_MARKER,
  type AdminStorePage,
  type PublicStorePage,
  type StorePageSlug,
  type StorePageUpdate,
} from '@storeforge/contracts';
import { auditLog, createTenantDb, storePage, tenantSettings, type TenantDb } from '@storeforge/db';
import { and, eq, sql } from 'drizzle-orm';
import type pg from 'pg';
import type { TenantContextOf } from '../../platform/auth/index.js';
import { PG_POOL } from '../../platform/db/index.js';
import { ProblemException } from '../../platform/http/index.js';
import { ifMatchTags } from '../../platform/http/if-match.js';
import { template } from './templates.js';

type Row = typeof storePage.$inferSelect;

const notFound = () => new ProblemException({ status: 404, code: 'NOT_FOUND', title: 'Not Found' });
const stale = () =>
  new ProblemException({
    status: 412,
    code: 'PRECONDITION_FAILED',
    title: 'The page changed since you loaded it',
    detail: 'Reload the page and apply your change again.',
  });

function toAdmin(slug: StorePageSlug, row: Row | undefined, store: string): AdminStorePage {
  if (row) {
    const { title, body, published, updatedAt } = row;
    return { slug, title, body, published, template: false, updatedAt: updatedAt.toISOString() };
  }
  return {
    slug,
    ...template(slug, store),
    published: false,
    template: true,
    updatedAt: null,
  };
}

export interface Versioned {
  body: AdminStorePage;
  version: number;
}

@Injectable()
export class ContentService {
  private readonly tenantDb: TenantDb;

  constructor(@Inject(PG_POOL) pool: pg.Pool) {
    this.tenantDb = createTenantDb(pool);
  }

  /** All five pages: the saved text, or the starting template. */
  async list(ctx: TenantContextOf): Promise<AdminStorePage[]> {
    return this.tenantDb.run(ctx, async (tx) => {
      const rows = await tx.select().from(storePage);
      const [settings] = await tx.select({ name: tenantSettings.storeName }).from(tenantSettings);
      return STORE_PAGE_SLUGS.map((slug) =>
        toAdmin(
          slug,
          rows.find((r) => r.slug === slug),
          settings?.name ?? 'our shop',
        ),
      );
    });
  }

  /** A page never saved has version 0. */
  async get(ctx: TenantContextOf, slug: StorePageSlug): Promise<Versioned> {
    return this.tenantDb.run(ctx, async (tx) => {
      const [row] = await tx.select().from(storePage).where(eq(storePage.slug, slug));
      const [settings] = await tx.select({ name: tenantSettings.storeName }).from(tenantSettings);
      return {
        body: toAdmin(slug, row, settings?.name ?? 'our shop'),
        version: row?.version ?? 0,
      };
    });
  }

  async save(
    ctx: TenantContextOf,
    slug: StorePageSlug,
    input: StorePageUpdate,
    ifMatch: string | undefined,
  ): Promise<Versioned> {
    if (input.published && input.body.includes(TEMPLATE_MARKER)) {
      throw new ProblemException({
        status: 422,
        code: 'PAGE_NOT_REVIEWED',
        title: 'Review the template before publishing it',
        errors: [{ path: 'body', code: 'template_not_reviewed' }],
      });
    }
    return this.tenantDb.run(ctx, async (tx) => {
      const [current] = await tx
        .select({ version: storePage.version })
        .from(storePage)
        .where(eq(storePage.slug, slug))
        .for('update');
      if (ifMatch !== undefined && ifMatch.trim() !== '*') {
        if (!ifMatchTags(ifMatch).includes(`"${current?.version ?? 0}"`)) throw stale();
      }
      const [row] = await tx
        .insert(storePage)
        .values({ tenantId: ctx.tenantId, slug, ...input, updatedAt: new Date() })
        .onConflictDoUpdate({
          target: [storePage.tenantId, storePage.slug],
          set: { ...input, version: sql`${storePage.version} + 1`, updatedAt: new Date() },
        })
        .returning();
      // The text itself stays out of the audit data.
      await tx.insert(auditLog).values({
        tenantId: ctx.tenantId,
        actorUserId: ctx.userId,
        action: 'page.update',
        entityType: 'store_page',
        entityId: ctx.tenantId,
        data: { slug, published: input.published },
      });
      return { body: toAdmin(slug, row, ''), version: row!.version };
    });
  }

  /** The published pages of one store, in the fixed order. */
  async published(tenantId: string): Promise<{ slug: string; title: string; updatedAt: Date }[]> {
    const rows = await this.tenantDb.run({ tenantId }, (tx) =>
      tx
        .select({ slug: storePage.slug, title: storePage.title, updatedAt: storePage.updatedAt })
        .from(storePage)
        .where(eq(storePage.published, true)),
    );
    const at = (slug: string) => (STORE_PAGE_SLUGS as readonly string[]).indexOf(slug);
    return rows.sort((a, b) => at(a.slug) - at(b.slug));
  }

  async publicPage(tenantId: string, slug: StorePageSlug): Promise<PublicStorePage> {
    const [row] = await this.tenantDb.run({ tenantId }, (tx) =>
      tx
        .select()
        .from(storePage)
        .where(and(eq(storePage.slug, slug), eq(storePage.published, true))),
    );
    if (!row) throw notFound();
    return { slug, title: row.title, body: row.body, updatedAt: row.updatedAt.toISOString() };
  }
}
