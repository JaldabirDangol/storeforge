import { Inject, Injectable, Logger } from '@nestjs/common';
import {
  MAX_PRODUCT_IMAGES,
  type ProductImage,
  type ProductImageOrder,
  type ProductImageUpdate,
} from '@storeforge/contracts';
import {
  createTenantDb,
  product,
  productImage,
  uuidv7,
  type ImageVariantFile,
  type TenantDb,
  type TenantTx,
} from '@storeforge/db';
import { and, asc, eq, sql } from 'drizzle-orm';
import { randomBytes } from 'node:crypto';
import type pg from 'pg';
import type { TenantContextOf } from '../../platform/auth/index.js';
import { PG_POOL } from '../../platform/db/index.js';
import {
  ImageRejectedError,
  StorageService,
  processImage,
  type ProcessedImage,
} from '../../platform/storage/index.js';
import { audit } from './audit.js';
import { imageFileName, imageStorageKey, toImage } from './image-store.js';
import { conflict, notFound, unprocessable } from './problems.js';
import { lockProduct, touchProduct } from './product-store.js';

const REJECTIONS = {
  unsupported_type: {
    code: 'UNSUPPORTED_IMAGE_TYPE',
    title: 'Only JPEG, PNG, WebP and AVIF images are accepted',
  },
  too_large_dimensions: {
    code: 'IMAGE_TOO_LARGE',
    title: 'The image has too many pixels',
  },
  corrupt: { code: 'INVALID_IMAGE', title: 'The file is not a readable image' },
} as const;

export interface ImageFile {
  buffer: Buffer;
}

/** A served file: where it is stored and what to say about it. */
export interface ServedImageFile {
  storageKey: string;
  contentType: string;
  bytes: number;
}

@Injectable()
export class ImagesService {
  private readonly tenantDb: TenantDb;
  private readonly logger = new Logger('ProductImages');

  constructor(
    @Inject(PG_POOL) pool: pg.Pool,
    private readonly storage: StorageService,
  ) {
    this.tenantDb = createTenantDb(pool);
  }

  async list(ctx: TenantContextOf, productId: string): Promise<ProductImage[]> {
    return this.tenantDb.run(ctx, async (tx) => {
      await assertProduct(tx, productId);
      return (await imagesOf(tx, productId)).map(toImage);
    });
  }

  /**
   * Stores an uploaded picture: checks it by magic bytes, re-encodes it (EXIF and anything
   * appended are gone), writes the generated sizes under a random key and appends it to the
   * gallery. The upload's file name never reaches the disk or the database.
   */
  async upload(
    ctx: TenantContextOf,
    productId: string,
    file: ImageFile,
    altText: string | undefined,
    ifMatch: string | undefined,
  ): Promise<{ image: ProductImage; version: number }> {
    // Refuse a foreign product or a full gallery before spending CPU on the picture.
    await this.tenantDb.run(ctx, async (tx) => {
      await assertProduct(tx, productId);
      await assertRoom(tx, productId);
    });
    const processed = await decode(file.buffer);
    const assetKey = randomBytes(16).toString('hex');
    const keys = processed.files.map((f) => imageStorageKey(ctx.tenantId, assetKey, f.name));
    try {
      for (const [i, f] of processed.files.entries()) await this.storage.put(keys[i]!, f.data);
      return await this.tenantDb.run(ctx, async (tx) => {
        const locked = await lockProduct(tx, productId, ifMatch);
        const count = await assertRoom(tx, productId);
        const now = new Date();
        const id = uuidv7();
        const variants: ImageVariantFile[] = processed.files.map((f) => ({
          width: f.width,
          height: f.height,
          format: f.format,
          bytes: f.data.length,
        }));
        const [row] = await tx
          .insert(productImage)
          .values({
            tenantId: ctx.tenantId,
            id,
            productId,
            assetKey,
            altText: altText ?? null,
            position: count,
            width: processed.width,
            height: processed.height,
            sourceFormat: processed.sourceFormat,
            variants,
            createdAt: now,
            updatedAt: now,
          })
          .returning();
        await touchProduct(tx, productId);
        await audit(tx, ctx, 'image.add', 'product', productId, { imageId: id });
        return { image: toImage(row!), version: locked.version + 1 };
      });
    } catch (err) {
      await this.discard(keys);
      throw err;
    }
  }

  async update(
    ctx: TenantContextOf,
    productId: string,
    imageId: string,
    input: ProductImageUpdate,
    ifMatch: string | undefined,
  ): Promise<{ image: ProductImage; version: number }> {
    return this.tenantDb.run(ctx, async (tx) => {
      const locked = await lockProduct(tx, productId, ifMatch);
      const [row] = await tx
        .update(productImage)
        .set({ altText: input.altText === '' ? null : input.altText, updatedAt: new Date() })
        .where(and(eq(productImage.id, imageId), eq(productImage.productId, productId)))
        .returning();
      if (!row) throw notFound('Image');
      await touchProduct(tx, productId);
      await audit(tx, ctx, 'image.update', 'product', productId, { imageId });
      return { image: toImage(row), version: locked.version + 1 };
    });
  }

  /** Sets the gallery order. The ids must be exactly the product's images. */
  async reorder(
    ctx: TenantContextOf,
    productId: string,
    input: ProductImageOrder,
    ifMatch: string | undefined,
  ): Promise<{ images: ProductImage[]; version: number }> {
    return this.tenantDb.run(ctx, async (tx) => {
      const locked = await lockProduct(tx, productId, ifMatch);
      const current = await imagesOf(tx, productId);
      const have = new Set(current.map((i) => i.id));
      const wrong =
        current.length !== input.imageIds.length || input.imageIds.some((id) => !have.has(id));
      if (wrong) {
        throw unprocessable('IMAGE_ORDER_MISMATCH', 'List every image of the product once', [
          { path: 'imageIds', code: 'image_order_mismatch' },
        ]);
      }
      for (const [position, id] of input.imageIds.entries()) {
        await tx
          .update(productImage)
          .set({ position, updatedAt: new Date() })
          .where(and(eq(productImage.id, id), eq(productImage.productId, productId)));
      }
      await touchProduct(tx, productId);
      await audit(tx, ctx, 'image.reorder', 'product', productId, { imageIds: input.imageIds });
      return { images: (await imagesOf(tx, productId)).map(toImage), version: locked.version + 1 };
    });
  }

  async remove(
    ctx: TenantContextOf,
    productId: string,
    imageId: string,
    ifMatch: string | undefined,
  ): Promise<number> {
    const { keys, version } = await this.tenantDb.run(ctx, async (tx) => {
      const locked = await lockProduct(tx, productId, ifMatch);
      const [row] = await tx
        .delete(productImage)
        .where(and(eq(productImage.id, imageId), eq(productImage.productId, productId)))
        .returning();
      if (!row) throw notFound('Image');
      // Close the gap so positions stay 0..n-1.
      const rest = await imagesOf(tx, productId);
      for (const [position, image] of rest.entries()) {
        if (image.position !== position) {
          await tx.update(productImage).set({ position }).where(eq(productImage.id, image.id));
        }
      }
      await touchProduct(tx, productId);
      await audit(tx, ctx, 'image.delete', 'product', productId, { imageId });
      return {
        version: locked.version + 1,
        keys: row.variants.map((v) =>
          imageStorageKey(ctx.tenantId, row.assetKey, imageFileName(v.width, v.format)),
        ),
      };
    });
    // After the commit: a failed delete leaves an orphan file, never a dangling row.
    await this.discard(keys);
    return version;
  }

  /**
   * The file `name` of the image with `assetKey` in this store, for the dashboard (any product
   * of the store) or the storefront (`publishedOnly`: only while its product is published).
   * Null for anything else: another store's key, an unlisted size, an unpublished product.
   */
  async findFile(
    tenantId: string,
    assetKey: string,
    name: string,
    publishedOnly: boolean,
  ): Promise<ServedImageFile | null> {
    const rows = await this.tenantDb.run({ tenantId }, (tx) =>
      tx
        .select({ variants: productImage.variants, status: product.status })
        .from(productImage)
        .innerJoin(
          product,
          sql`${product.tenantId} = ${productImage.tenantId} and ${product.id} = ${productImage.productId}`,
        )
        .where(eq(productImage.assetKey, assetKey)),
    );
    const row = rows[0];
    if (!row || (publishedOnly && row.status !== 'published')) return null;
    const variant = row.variants.find((v) => imageFileName(v.width, v.format) === name);
    if (!variant) return null;
    return {
      storageKey: imageStorageKey(tenantId, assetKey, name),
      contentType: variant.format === 'avif' ? 'image/avif' : 'image/webp',
      bytes: variant.bytes,
    };
  }

  private async discard(keys: string[]): Promise<void> {
    try {
      await this.storage.remove(keys);
    } catch (err) {
      this.logger.warn(`Could not remove ${keys.length} image files: ${String(err)}`);
    }
  }
}

async function decode(buffer: Buffer): Promise<ProcessedImage> {
  try {
    return await processImage(buffer);
  } catch (err) {
    if (err instanceof ImageRejectedError) {
      const { code, title } = REJECTIONS[err.reason];
      throw unprocessable(code, title, [{ path: 'file', code: err.reason }]);
    }
    throw err;
  }
}

async function assertProduct(tx: TenantTx, productId: string): Promise<void> {
  const [row] = await tx.select({ id: product.id }).from(product).where(eq(product.id, productId));
  if (!row) throw notFound('Product');
}

/** The number of images the product has; 409 when the gallery is full. */
async function assertRoom(tx: TenantTx, productId: string): Promise<number> {
  const [row] = await tx
    .select({ n: sql<number>`count(*)::int` })
    .from(productImage)
    .where(eq(productImage.productId, productId));
  const n = row?.n ?? 0;
  if (n >= MAX_PRODUCT_IMAGES) {
    throw conflict(
      'IMAGE_LIMIT_REACHED',
      'The product already has the most images allowed',
      `A product can have at most ${MAX_PRODUCT_IMAGES} images.`,
    );
  }
  return n;
}

export function imagesOf(tx: TenantTx, productId: string) {
  return tx
    .select()
    .from(productImage)
    .where(eq(productImage.productId, productId))
    .orderBy(asc(productImage.position), asc(productImage.id));
}
