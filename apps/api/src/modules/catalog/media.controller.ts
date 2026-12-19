import { Controller, Get, Param, Res } from '@nestjs/common';
import { ApiNotFoundResponse, ApiOkResponse, ApiOperation, ApiTags } from '@nestjs/swagger';
import type { Response } from 'express';
import { pipeline } from 'node:stream/promises';
import { z } from 'zod';
import {
  CurrentTenant,
  Public,
  RequirePermission,
  type TenantContextOf,
} from '../../platform/auth/index.js';
import { StorageService } from '../../platform/storage/index.js';
import { CurrentStore, StoreRoute, type StoreContext } from '../../platform/tenancy/index.js';
import { ImagesService } from './images.service.js';
import { notFound } from './problems.js';

const AssetKey = z.string().regex(/^[0-9a-f]{32}$/);
const FileName = z.string().regex(/^w\d{2,5}\.(webp|avif)$/);

const IMAGE_RESPONSE = {
  description: 'The image file',
  content: { 'image/webp': { schema: { type: 'string', format: 'binary' } } },
} as const;

/** Sends a stored image with the headers that keep it an image and nothing else. */
async function send(
  res: Response,
  storage: StorageService,
  file: { storageKey: string; contentType: string },
  cacheControl: string,
): Promise<void> {
  const stored = await storage.open(file.storageKey);
  if (!stored) throw notFound('Image');
  res.status(200);
  res.setHeader('Content-Type', file.contentType);
  res.setHeader('Content-Length', String(stored.size));
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Content-Security-Policy', "default-src 'none'; sandbox");
  res.setHeader('Cache-Control', cacheControl);
  try {
    await pipeline(stored.stream, res);
  } catch {
    // Headers are out already: all that is left is to drop the connection.
    res.destroy();
  }
}

/** The dashboard's view of product images, draft products included. Needs a staff session. */
@ApiTags('catalog')
@Controller('admin/media')
export class AdminMediaController {
  constructor(
    private readonly images: ImagesService,
    private readonly storage: StorageService,
  ) {}

  @Get(':assetKey/:file')
  @RequirePermission('products:read')
  @ApiOperation({ summary: 'A generated file of a product image, for previews in the dashboard' })
  @ApiOkResponse(IMAGE_RESPONSE)
  @ApiNotFoundResponse({ description: 'No such image in this store' })
  async get(
    @CurrentTenant() tenant: TenantContextOf,
    @Param('assetKey', { schema: AssetKey }) assetKey: string,
    @Param('file', { schema: FileName }) name: string,
    @Res() res: Response,
  ): Promise<void> {
    const file = await this.images.findFile(tenant.tenantId, assetKey, name, false);
    if (!file) throw notFound('Image');
    await send(res, this.storage, file, 'private, max-age=3600');
  }
}

/**
 * The storefront's product images: public and read-only, on the store host, and only while the
 * product is published. The key is random and the file name must be one the image was generated
 * with, so no request value ever becomes a path.
 */
@ApiTags('store')
@Public()
@StoreRoute()
@Controller('store/media')
export class StoreMediaController {
  constructor(
    private readonly images: ImagesService,
    private readonly storage: StorageService,
  ) {}

  @Get(':assetKey/:file')
  @ApiOperation({ summary: 'A generated file of a published product image' })
  @ApiOkResponse(IMAGE_RESPONSE)
  @ApiNotFoundResponse({ description: 'No such image, or its product is not published' })
  async get(
    @CurrentStore() store: StoreContext,
    @Param('assetKey', { schema: AssetKey }) assetKey: string,
    @Param('file', { schema: FileName }) name: string,
    @Res() res: Response,
  ): Promise<void> {
    const file = await this.images.findFile(store.tenantId, assetKey, name, true);
    if (!file) throw notFound('Image');
    // The file never changes under its key, but the product may be unpublished: a short cache.
    await send(res, this.storage, file, 'public, max-age=300');
  }
}
