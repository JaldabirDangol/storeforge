import {
  Body,
  Controller,
  Delete,
  Get,
  Headers,
  HttpCode,
  Param,
  Patch,
  Post,
  Put,
  Res,
  UploadedFile,
} from '@nestjs/common';
import {
  ApiBody,
  ApiConsumes,
  ApiHeader,
  ApiNoContentResponse,
  ApiNotFoundResponse,
  ApiOperation,
  ApiResponse,
  ApiTags,
} from '@nestjs/swagger';
import {
  IMAGE_ALT_MAX,
  ProductImage,
  ProductImageList,
  ProductImageOrder,
  ProductImageUpdate,
} from '@storeforge/contracts';
import type { Response } from 'express';
import { z } from 'zod';
import {
  CurrentTenant,
  RequirePermission,
  type TenantContextOf,
} from '../../platform/auth/index.js';
import { ImageUpload } from '../../platform/storage/index.js';
import { ImagesService } from './images.service.js';
import { etagOf, unprocessable } from './problems.js';

const Id = z.uuid();

/** Text fields that may accompany the file in the multipart body. */
const UploadFields = z.object({ altText: z.string().trim().max(IMAGE_ALT_MAX).optional() });

const IfMatch = () =>
  ApiHeader({
    name: 'If-Match',
    required: false,
    description: 'The product ETag you last saw; a stale one is refused with 412',
  });
const ETagHeader = { ETag: { description: 'Version of the product', schema: { type: 'string' } } };

@ApiTags('catalog')
@Controller('admin/products/:id/images')
export class ImagesController {
  constructor(private readonly images: ImagesService) {}

  @Get()
  @RequirePermission('products:read')
  @ApiOperation({ summary: "A product's images in gallery order" })
  @ApiResponse({ status: 200, description: 'The images', standardSchema: ProductImageList })
  @ApiNotFoundResponse({ description: 'No such product in this store' })
  async list(@CurrentTenant() tenant: TenantContextOf, @Param('id', { schema: Id }) id: string) {
    return { data: await this.images.list(tenant, id) };
  }

  @Post()
  @RequirePermission('products:write')
  @IfMatch()
  @ImageUpload()
  @ApiOperation({
    summary:
      'Upload an image (multipart: `file`, optional `altText`). JPEG, PNG, WebP or AVIF by content, up to 10 MB; re-encoded, appended to the gallery',
  })
  @ApiConsumes('multipart/form-data')
  @ApiBody({
    schema: {
      type: 'object',
      required: ['file'],
      properties: {
        file: { type: 'string', format: 'binary' },
        altText: { type: 'string', maxLength: IMAGE_ALT_MAX },
      },
    },
  })
  @ApiResponse({
    status: 201,
    description: 'Created',
    standardSchema: ProductImage,
    headers: ETagHeader,
  })
  @ApiResponse({ status: 413, description: 'Larger than 10 MB' })
  @ApiResponse({ status: 422, description: 'Not a supported image, or no file sent' })
  @ApiNotFoundResponse({ description: 'No such product in this store' })
  async upload(
    @CurrentTenant() tenant: TenantContextOf,
    @Param('id', { schema: Id }) id: string,
    @UploadedFile() file: Express.Multer.File | undefined,
    @Body({ schema: UploadFields }) fields: z.infer<typeof UploadFields>,
    @Headers('if-match') ifMatch: string | undefined,
    @Res({ passthrough: true }) res: Response,
  ) {
    if (!file) {
      throw unprocessable('FILE_REQUIRED', 'Send the image as the multipart field "file"', [
        { path: 'file', code: 'required' },
      ]);
    }
    const { image, version } = await this.images.upload(
      tenant,
      id,
      { buffer: file.buffer },
      fields.altText || undefined,
      ifMatch,
    );
    res.setHeader('ETag', etagOf(version));
    return image;
  }

  @Put('order')
  @RequirePermission('products:write')
  @IfMatch()
  @ApiOperation({ summary: 'Set the gallery order: every image id of the product, once' })
  @ApiResponse({
    status: 200,
    description: 'The images in their new order',
    standardSchema: ProductImageList,
    headers: ETagHeader,
  })
  @ApiNotFoundResponse({ description: 'No such product in this store' })
  async reorder(
    @CurrentTenant() tenant: TenantContextOf,
    @Param('id', { schema: Id }) id: string,
    @Body({ schema: ProductImageOrder }) body: ProductImageOrder,
    @Headers('if-match') ifMatch: string | undefined,
    @Res({ passthrough: true }) res: Response,
  ) {
    const { images, version } = await this.images.reorder(tenant, id, body, ifMatch);
    res.setHeader('ETag', etagOf(version));
    return { data: images };
  }

  @Patch(':imageId')
  @RequirePermission('products:write')
  @IfMatch()
  @ApiOperation({ summary: "Change an image's alt text" })
  @ApiResponse({
    status: 200,
    description: 'The updated image',
    standardSchema: ProductImage,
    headers: ETagHeader,
  })
  @ApiNotFoundResponse({ description: 'No such product or image in this store' })
  async update(
    @CurrentTenant() tenant: TenantContextOf,
    @Param('id', { schema: Id }) id: string,
    @Param('imageId', { schema: Id }) imageId: string,
    @Body({ schema: ProductImageUpdate }) body: ProductImageUpdate,
    @Headers('if-match') ifMatch: string | undefined,
    @Res({ passthrough: true }) res: Response,
  ) {
    const { image, version } = await this.images.update(tenant, id, imageId, body, ifMatch);
    res.setHeader('ETag', etagOf(version));
    return image;
  }

  @Delete(':imageId')
  @HttpCode(204)
  @RequirePermission('products:write')
  @IfMatch()
  @ApiOperation({ summary: 'Delete an image and its files' })
  @ApiNoContentResponse({ description: 'Deleted', headers: ETagHeader })
  @ApiNotFoundResponse({ description: 'No such product or image in this store' })
  async remove(
    @CurrentTenant() tenant: TenantContextOf,
    @Param('id', { schema: Id }) id: string,
    @Param('imageId', { schema: Id }) imageId: string,
    @Headers('if-match') ifMatch: string | undefined,
    @Res({ passthrough: true }) res: Response,
  ) {
    res.setHeader('ETag', etagOf(await this.images.remove(tenant, id, imageId, ifMatch)));
  }
}
