import { Logger } from '@nestjs/common';
import { randomBytes } from 'node:crypto';
import type { StorageService } from './storage.service.js';
import { decodeImageUpload } from './upload.js';

/**
 * Photos shoppers attach (returns, reviews): the same checks and re-encoding as product images,
 * kept as one WebP file. EXIF, so also where the picture was taken, does not survive.
 */
const PHOTO_WIDTH = 1600;

export interface StoredPhoto {
  assetKey: string;
  width: number;
  height: number;
}

export const photoKey = (tenantId: string, folder: string, assetKey: string, width: number) =>
  `${tenantId}/${folder}/${assetKey}/w${width}.webp`;

export async function storePhoto(
  storage: StorageService,
  tenantId: string,
  folder: string,
  upload: Buffer,
): Promise<StoredPhoto> {
  const image = await decodeImageUpload(upload, { widths: [PHOTO_WIDTH], formats: ['webp'] });
  const assetKey = randomBytes(16).toString('hex');
  await storage.put(photoKey(tenantId, folder, assetKey, image.width), image.files[0]!.data);
  return { assetKey, width: image.width, height: image.height };
}

/** Best effort, after the rows are gone: a failed delete leaves an orphan file, nothing else. */
export async function discardFiles(storage: StorageService, keys: string[]): Promise<void> {
  if (keys.length === 0) return;
  try {
    await storage.remove(keys);
  } catch (err) {
    new Logger('Storage').warn(`Could not remove ${keys.length} files: ${String(err)}`);
  }
}
