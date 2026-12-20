import { Inject, Injectable } from '@nestjs/common';
import {
  MAX_COLLECTIONS,
  type Collection,
  type CollectionCreate,
  type CollectionList,
  type CollectionUpdate,
} from '@storeforge/contracts';
import {
  collection,
  collectionProduct,
  createTenantDb,
  product,
  uuidv7,
  type TenantDb,
  type TenantTx,
} from '@storeforge/db';
import { and, asc, eq, inArray } from 'drizzle-orm';
import type pg from 'pg';
import type { TenantContextOf } from '../../platform/auth/index.js';
import { PG_POOL } from '../../platform/db/index.js';
import { audit } from './audit.js';
import { SLUG_TAKEN, conflict, mapConstraintError, notFound, unprocessable } from './problems.js';
import { slugify } from './slug.js';

const SLUG_CONSTRAINTS = { collection_slug_key: SLUG_TAKEN('collection') };

@Injectable()
export class CollectionsService {
  private readonly tenantDb: TenantDb;

  constructor(@Inject(PG_POOL) pool: pg.Pool) {
    this.tenantDb = createTenantDb(pool);
  }

  list(ctx: TenantContextOf): Promise<CollectionList> {
    return this.tenantDb.run(ctx, async (tx) => ({ items: await this.read(tx) }));
  }

  get(ctx: TenantContextOf, id: string): Promise<Collection> {
    return this.tenantDb.run(ctx, (tx) => this.one(tx, id));
  }

  async create(ctx: TenantContextOf, input: CollectionCreate): Promise<Collection> {
    try {
      return await this.tenantDb.run(ctx, async (tx) => {
        const taken = new Set(
          (await tx.select({ slug: collection.slug }).from(collection)).map((r) => r.slug),
        );
        if (taken.size >= MAX_COLLECTIONS) {
          throw conflict('TOO_MANY_COLLECTIONS', `A store has at most ${MAX_COLLECTIONS}`);
        }
        let slug = input.slug;
        if (!slug) {
          const base = slugify(input.name, 'collection').slice(0, 76);
          slug = base;
          for (let n = 2; taken.has(slug); n += 1) slug = `${base}-${n}`;
        }
        const id = uuidv7();
        await tx.insert(collection).values({
          tenantId: ctx.tenantId,
          id,
          name: input.name,
          slug,
          description: input.description || null,
          published: input.published ?? false,
        });
        await this.place(tx, ctx, id, input.productIds ?? []);
        await audit(tx, ctx, 'collection.create', 'collection', id, { slug });
        return this.one(tx, id);
      });
    } catch (err) {
      return mapConstraintError(err, SLUG_CONSTRAINTS);
    }
  }

  async update(ctx: TenantContextOf, id: string, input: CollectionUpdate): Promise<Collection> {
    const { productIds, ...fields } = input;
    try {
      return await this.tenantDb.run(ctx, async (tx) => {
        const [row] = await tx
          .update(collection)
          .set({ ...fields, updatedAt: new Date() })
          .where(eq(collection.id, id))
          .returning({ id: collection.id });
        if (!row) throw notFound('Collection');
        if (productIds) await this.place(tx, ctx, id, productIds);
        await audit(tx, ctx, 'collection.update', 'collection', id, {
          fields: Object.keys(input),
        });
        return this.one(tx, id);
      });
    } catch (err) {
      return mapConstraintError(err, SLUG_CONSTRAINTS);
    }
  }

  async remove(ctx: TenantContextOf, id: string): Promise<void> {
    await this.tenantDb.run(ctx, async (tx) => {
      const [row] = await tx
        .delete(collection)
        .where(eq(collection.id, id))
        .returning({ id: collection.id });
      if (!row) throw notFound('Collection');
      await audit(tx, ctx, 'collection.delete', 'collection', id);
    });
  }

  /** Replaces the products, keeping the order given. */
  private async place(tx: TenantTx, ctx: TenantContextOf, id: string, productIds: string[]) {
    if (productIds.length > 0) {
      const found = await tx
        .select({ id: product.id })
        .from(product)
        .where(inArray(product.id, productIds));
      if (found.length !== productIds.length) {
        throw unprocessable('UNKNOWN_PRODUCT', 'A chosen product no longer exists', [
          { path: 'productIds', code: 'unknown_product' },
        ]);
      }
    }
    await tx.delete(collectionProduct).where(eq(collectionProduct.collectionId, id));
    if (productIds.length > 0) {
      await tx.insert(collectionProduct).values(
        productIds.map((productId, position) => ({
          tenantId: ctx.tenantId,
          collectionId: id,
          productId,
          position,
        })),
      );
    }
  }

  private async one(tx: TenantTx, id: string): Promise<Collection> {
    const [found] = await this.read(tx, id);
    if (!found) throw notFound('Collection');
    return found;
  }

  private async read(tx: TenantTx, id?: string): Promise<Collection[]> {
    const rows = await tx
      .select()
      .from(collection)
      .where(id ? eq(collection.id, id) : undefined)
      .orderBy(asc(collection.name), asc(collection.id));
    if (rows.length === 0) return [];
    const members = await tx
      .select({
        collectionId: collectionProduct.collectionId,
        id: product.id,
        title: product.title,
        status: product.status,
      })
      .from(collectionProduct)
      .innerJoin(
        product,
        and(
          eq(product.tenantId, collectionProduct.tenantId),
          eq(product.id, collectionProduct.productId),
        ),
      )
      .where(
        inArray(
          collectionProduct.collectionId,
          rows.map((r) => r.id),
        ),
      )
      .orderBy(asc(collectionProduct.position));
    return rows.map((row) => ({
      id: row.id,
      name: row.name,
      slug: row.slug,
      description: row.description,
      published: row.published,
      products: members
        .filter((p) => p.collectionId === row.id)
        .map(({ collectionId: _of, ...p }) => p),
      updatedAt: row.updatedAt.toISOString(),
    }));
  }
}
