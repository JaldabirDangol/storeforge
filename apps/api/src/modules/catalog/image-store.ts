import { IMAGE_ALT_MAX, type ProductImage } from '@storeforge/contracts';
import { productImage } from '@storeforge/db';

export { IMAGE_ALT_MAX };

type ImageRow = typeof productImage.$inferSelect;

/** Where the dashboard reads a product image's files (needs the staff session). */
export const adminImagePath = (assetKey: string, name: string) =>
  `/api/v1/admin/media/${assetKey}/${name}`;

/** Where the storefront reads them, on the store host; only for a published product. */
export const storeImagePath = (assetKey: string, name: string) =>
  `/api/v1/store/media/${assetKey}/${name}`;

/** `w640.webp`: the file name of a generated width and format. */
export const imageFileName = (width: number, format: string) => `w${width}.${format}`;

/** Storage key of one file. Starts with the tenant id so a store's files stay together. */
export const imageStorageKey = (tenantId: string, assetKey: string, name: string) =>
  `${tenantId}/product-images/${assetKey}/${name}`;

export function toImage(row: ImageRow): ProductImage {
  return {
    id: row.id,
    assetKey: row.assetKey,
    altText: row.altText,
    position: row.position,
    width: row.width,
    height: row.height,
    files: row.variants.map((v) => ({
      width: v.width,
      height: v.height,
      format: v.format,
      bytes: v.bytes,
      url: adminImagePath(row.assetKey, imageFileName(v.width, v.format)),
    })),
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}
