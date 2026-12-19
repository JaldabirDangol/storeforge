import { Controller, Get, Headers, Param, Post, Res, UploadedFile } from '@nestjs/common';
import {
  ApiBody,
  ApiConsumes,
  ApiHeader,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiResponse,
  ApiTags,
} from '@nestjs/swagger';
import { StoreTheme } from '@storeforge/contracts';
import type { Response } from 'express';
import { z } from 'zod';
import {
  CurrentTenant,
  Public,
  RequirePermission,
  type TenantContextOf,
} from '../../platform/auth/index.js';
import { ImageUpload, sendImage } from '../../platform/storage/index.js';
import { CurrentStore, StoreRoute, type StoreContext } from '../../platform/tenancy/index.js';
import { etagOf, notFound, unprocessable } from './problems.js';
import { SettingsService } from './settings.service.js';

const AssetKey = z.string().regex(/^[0-9a-f]{32}$/);
const FileName = z.string().regex(/^w\d{2,5}\.webp$/);

const IMAGE_RESPONSE = {
  description: 'The logo file',
  content: { 'image/webp': { schema: { type: 'string', format: 'binary' } } },
} as const;

@ApiTags('settings')
@Controller('admin/settings/theme/logo')
export class LogoController {
  constructor(private readonly settings: SettingsService) {}

  @Post()
  @RequirePermission('settings:manage')
  @ImageUpload()
  @ApiHeader({
    name: 'If-Match',
    required: false,
    description: 'The theme ETag you last saw; a stale one is refused with 412',
  })
  @ApiOperation({
    summary:
      'Upload the store logo (multipart: `file`). JPEG, PNG, WebP or AVIF by content, up to 10 MB; re-encoded and set as the theme logo',
  })
  @ApiConsumes('multipart/form-data')
  @ApiBody({
    schema: {
      type: 'object',
      required: ['file'],
      properties: { file: { type: 'string', format: 'binary' } },
    },
  })
  @ApiResponse({
    status: 201,
    description: 'The updated theme',
    standardSchema: StoreTheme,
    headers: { ETag: { description: 'Version of the theme', schema: { type: 'string' } } },
  })
  @ApiResponse({ status: 413, description: 'Larger than 10 MB' })
  @ApiResponse({ status: 422, description: 'Not a supported image, or no file sent' })
  async upload(
    @CurrentTenant() tenant: TenantContextOf,
    @UploadedFile() file: Express.Multer.File | undefined,
    @Headers('if-match') ifMatch: string | undefined,
    @Res({ passthrough: true }) res: Response,
  ) {
    if (!file) {
      throw unprocessable('FILE_REQUIRED', 'Send the image as the multipart field "file"', [
        { path: 'file', code: 'required' },
      ]);
    }
    const { body, version } = await this.settings.uploadLogo(tenant, file.buffer, ifMatch);
    res.setHeader('ETag', etagOf(version));
    return body;
  }

  @Get(':assetKey/:file')
  @RequirePermission('settings:manage')
  @ApiOperation({ summary: 'The uploaded logo, for the preview in the dashboard' })
  @ApiOkResponse(IMAGE_RESPONSE)
  @ApiNotFoundResponse({ description: 'Not the logo of this store' })
  async get(
    @CurrentTenant() tenant: TenantContextOf,
    @Param('assetKey', { schema: AssetKey }) assetKey: string,
    @Param('file', { schema: FileName }) file: string,
    @Res() res: Response,
  ): Promise<void> {
    const stored = await this.settings.openLogo(tenant.tenantId, { assetKey, file });
    if (!stored) throw notFound('Logo');
    await sendImage(res, stored, 'image/webp', 'private, max-age=3600');
  }
}

/** The storefront's logo: public, read-only, only the current logo of the host's own store. */
@ApiTags('store')
@Public()
@StoreRoute()
@Controller('store/logo')
export class StoreLogoController {
  constructor(private readonly settings: SettingsService) {}

  @Get(':assetKey/:file')
  @ApiOperation({ summary: "The store's logo" })
  @ApiOkResponse(IMAGE_RESPONSE)
  @ApiNotFoundResponse({ description: 'Not the logo of this store' })
  async get(
    @CurrentStore() store: StoreContext,
    @Param('assetKey', { schema: AssetKey }) assetKey: string,
    @Param('file', { schema: FileName }) file: string,
    @Res() res: Response,
  ): Promise<void> {
    const stored = await this.settings.openLogo(store.tenantId, { assetKey, file });
    if (!stored) throw notFound('Logo');
    await sendImage(res, stored, 'image/webp', 'public, max-age=3600');
  }
}
