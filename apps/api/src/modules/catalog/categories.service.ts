import { Inject, Injectable } from '@nestjs/common';
import {
  CATEGORY_SORT_FIELDS,
  type Category,
  type CategoryCreate,
  type CategoryListQuery,
  type CategoryUpdate,
  type Page,
} from '@storeforge/contracts';
import {
  category,
  createTenantDb,
  productCategory,
  uuidv7,
  type TenantDb,
  type TenantTx,
} from '@storeforge/db';
import { and, eq, ilike, isNull, sql } from 'drizzle-orm';
import type pg from 'pg';
import { z } from 'zod';
import type { TenantContextOf } from '../../platform/auth/index.js';
import { PG_POOL } from '../../platform/db/index.js';
import { buildPage, cursorCodec, type CursorCodec } from '../../platform/http/index.js';
import { audit } from './audit.js';
import { keyset, likeContains } from './keyset.js';
import { SLUG_TAKEN, conflict, mapConstraintError, notFound, unprocessable } from './problems.js';
import { freeSlug, slugify } from './slug.js';

type CategoryRow = typeof category.$inferSelect;

/** A cursor holds the sort value of the last row (a number, text or ISO time) and its id. */
type CategoryKey = readonly [string | number, string];
const cursors: Record<(typeof CATEGORY_SORT_FIELDS)[number], CursorCodec<CategoryKey>> = {
  position: cursorCodec('admin.categories.position', z.tuple([z.number().int(), z.uuid()])),
  name: cursorCodec('admin.categories.name', z.tuple([z.string().max(200), z.uuid()])),
  createdAt: cursorCodec('admin.categories.createdAt', z.tuple([z.iso.datetime(), z.uuid()])),
};

export function toCategory(row: CategoryRow): Category {
  return {
    id: row.id,
    name: row.name,
    slug: row.slug,
    description: row.description,
    parentId: row.parentId,
    position: row.position,
    published: row.published,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

const SLUG_CONSTRAINTS = { category_slug_key: SLUG_TAKEN('category') };

@Injectable()
export class CategoriesService {
  private readonly tenantDb: TenantDb;

  constructor(@Inject(PG_POOL) pool: pg.Pool) {
    this.tenantDb = createTenantDb(pool);
  }

  async list(ctx: TenantContextOf, query: CategoryListQuery): Promise<Page<Category>> {
    const { field, direction } = query.sort;
    const codec = cursors[field];
    const after = codec.decode(query.cursor);
    const sortColumn = {
      position: category.position,
      name: category.name,
      createdAt: category.createdAt,
    }[field];
    const afterValue =
      after && field === 'createdAt' ? ([new Date(after[0] as string), after[1]] as const) : after;
    const { where, orderBy } = keyset(sortColumn, category.id, direction, afterValue);
    const rows = await this.tenantDb.run(ctx, (tx) =>
      tx
        .select()
        .from(category)
        .where(
          and(
            where,
            query.parentId === 'none' ? isNull(category.parentId) : undefined,
            query.parentId && query.parentId !== 'none'
              ? eq(category.parentId, query.parentId)
              : undefined,
            query.published === undefined ? undefined : eq(category.published, query.published),
            query.q ? ilike(category.name, likeContains(query.q)) : undefined,
          ),
        )
        .orderBy(...orderBy)
        .limit(query.limit + 1),
    );
    return buildPage(
      rows.map(toCategory),
      query.limit,
      (c): CategoryKey =>
        field === 'position'
          ? [c.position, c.id]
          : field === 'name'
            ? [c.name, c.id]
            : [c.createdAt, c.id],
      codec,
    );
  }

  async get(ctx: TenantContextOf, id: string): Promise<Category> {
    const [row] = await this.tenantDb.run(ctx, (tx) =>
      tx.select().from(category).where(eq(category.id, id)),
    );
    if (!row) throw notFound('Category');
    return toCategory(row);
  }

  async create(ctx: TenantContextOf, input: CategoryCreate): Promise<Category> {
    try {
      return await this.tenantDb.run(ctx, async (tx) => {
        if (input.parentId) await this.assertCanBeParent(tx, input.parentId, undefined);
        const slug =
          input.slug ?? (await freeSlug(tx, 'category', slugify(input.name, 'category')));
        const now = new Date();
        const [row] = await tx
          .insert(category)
          .values({
            tenantId: ctx.tenantId,
            id: uuidv7(),
            name: input.name,
            slug,
            description: input.description ?? null,
            parentId: input.parentId ?? null,
            position: input.position ?? 0,
            published: input.published ?? false,
            createdAt: now,
            updatedAt: now,
          })
          .returning();
        await audit(tx, ctx, 'category.create', 'category', row!.id, { slug });
        return toCategory(row!);
      });
    } catch (err) {
      return mapConstraintError(err, SLUG_CONSTRAINTS);
    }
  }

  async update(ctx: TenantContextOf, id: string, input: CategoryUpdate): Promise<Category> {
    try {
      return await this.tenantDb.run(ctx, async (tx) => {
        const [current] = await tx.select().from(category).where(eq(category.id, id)).for('update');
        if (!current) throw notFound('Category');
        if (input.parentId !== undefined && input.parentId !== null) {
          await this.assertCanBeParent(tx, input.parentId, id);
        }
        const [row] = await tx
          .update(category)
          .set({
            ...(input.name !== undefined && { name: input.name }),
            ...(input.slug !== undefined && { slug: input.slug }),
            ...(input.description !== undefined && { description: input.description }),
            ...(input.parentId !== undefined && { parentId: input.parentId }),
            ...(input.position !== undefined && { position: input.position }),
            ...(input.published !== undefined && { published: input.published }),
            updatedAt: new Date(),
          })
          .where(eq(category.id, id))
          .returning();
        await audit(tx, ctx, 'category.update', 'category', id, { fields: Object.keys(input) });
        return toCategory(row!);
      });
    } catch (err) {
      return mapConstraintError(err, SLUG_CONSTRAINTS);
    }
  }

  /** Publishing is idempotent: the category keeps its place and only `published` changes. */
  async setPublished(ctx: TenantContextOf, id: string, published: boolean): Promise<Category> {
    return this.tenantDb.run(ctx, async (tx) => {
      const [row] = await tx
        .update(category)
        .set({ published, updatedAt: new Date() })
        .where(eq(category.id, id))
        .returning();
      if (!row) throw notFound('Category');
      await audit(tx, ctx, published ? 'category.publish' : 'category.unpublish', 'category', id);
      return toCategory(row);
    });
  }

  /** Removes the category and its product links. Products stay. A category with children stays. */
  async remove(ctx: TenantContextOf, id: string): Promise<void> {
    await this.tenantDb.run(ctx, async (tx) => {
      const [current] = await tx.select().from(category).where(eq(category.id, id)).for('update');
      if (!current) throw notFound('Category');
      const [child] = await tx
        .select({ id: category.id })
        .from(category)
        .where(eq(category.parentId, id))
        .limit(1);
      if (child) {
        throw conflict(
          'CATEGORY_HAS_CHILDREN',
          'Category has subcategories',
          'Move or delete its subcategories first.',
        );
      }
      const [counted] = await tx
        .select({ n: sql<number>`count(*)::int` })
        .from(productCategory)
        .where(eq(productCategory.categoryId, id));
      await tx.delete(category).where(eq(category.id, id));
      await audit(tx, ctx, 'category.delete', 'category', id, {
        slug: current.slug,
        products: counted?.n ?? 0,
      });
    });
  }

  /** Two levels at most: a parent must exist in this store, be top-level, and not be the category itself. */
  private async assertCanBeParent(tx: TenantTx, parentId: string, selfId: string | undefined) {
    const fail = (message: string) =>
      unprocessable('INVALID_PARENT', 'Invalid parent category', [
        { path: 'parentId', code: message },
      ]);
    if (parentId === selfId) throw fail('own_parent');
    const [parent] = await tx.select().from(category).where(eq(category.id, parentId));
    if (!parent) throw fail('unknown_category');
    if (parent.parentId !== null) throw fail('parent_not_top_level');
    if (selfId) {
      const [child] = await tx
        .select({ id: category.id })
        .from(category)
        .where(eq(category.parentId, selfId))
        .limit(1);
      if (child) throw fail('has_children');
    }
  }
}
