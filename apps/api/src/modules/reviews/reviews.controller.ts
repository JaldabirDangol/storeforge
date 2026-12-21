import {
  Body,
  Controller,
  Delete,
  Get,
  Header,
  Param,
  Patch,
  Post,
  Put,
  Query,
  Req,
  Res,
  UploadedFile,
} from '@nestjs/common';
import {
  ApiBody,
  ApiConflictResponse,
  ApiConsumes,
  ApiForbiddenResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiResponse,
  ApiTags,
} from '@nestjs/swagger';
import {
  AdminReview,
  AdminReviewListQuery,
  AdminReviewPage,
  MyReview,
  ReviewModeration,
  ReviewWrite,
  Slug,
} from '@storeforge/contracts';
import type { Request, Response } from 'express';
import { z } from 'zod';
import {
  CurrentTenant,
  Public,
  RequirePermission,
  type TenantContextOf,
} from '../../platform/auth/index.js';
import { RateLimitService, type RateLimitRule } from '../../platform/rate-limit/index.js';
import { ImageUpload, PHOTO_UPLOAD_BODY, sendImage } from '../../platform/storage/index.js';
import { CurrentStore, StoreRoute, type StoreContext } from '../../platform/tenancy/index.js';
import { CurrentShopper, ShopperRoute, type Shopper } from '../customers/index.js';
import { ProblemException } from '../../platform/http/index.js';
import { ReviewsService } from './reviews.service.js';

const AssetKey = z.string().regex(/^[0-9a-f]{32}$/);
const FileName = z.string().regex(/^w\d{2,5}\.webp$/);
const PHOTO_LIMIT: RateLimitRule = { name: 'store-review-photo', max: 30, windowSeconds: 600 };
const PHOTO_RESPONSE = {
  description: 'The photo',
  content: { 'image/webp': { schema: { type: 'string', format: 'binary' } } },
} as const;
const missing = () => new ProblemException({ status: 404, code: 'NOT_FOUND', title: 'Not Found' });

@ApiTags('store')
@ShopperRoute()
@Controller('store/me/reviews')
export class ShopperReviewsController {
  constructor(
    private readonly reviews: ReviewsService,
    private readonly limits: RateLimitService,
  ) {}

  @Post(':slug/photos')
  @Header('Cache-Control', 'no-store')
  @ImageUpload()
  @ApiConsumes('multipart/form-data')
  @ApiBody(PHOTO_UPLOAD_BODY)
  @ApiOperation({ summary: 'Add a photo (multipart `file`) to the shopper’s review' })
  @ApiResponse({ status: 201, description: 'Added', standardSchema: MyReview })
  @ApiNotFoundResponse({ description: 'No such published product, or no review yet' })
  @ApiConflictResponse({ description: 'PHOTO_LIMIT_REACHED' })
  async addPhoto(
    @CurrentShopper() shopper: Shopper,
    @Param('slug', { schema: Slug }) slug: string,
    @UploadedFile() file: Express.Multer.File | undefined,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ): Promise<MyReview> {
    await this.limits.consume(PHOTO_LIMIT, `${shopper.tenantId}|${req.ip ?? ''}`, (seconds) =>
      res.setHeader('Retry-After', seconds),
    );
    if (!file) {
      throw new ProblemException({
        status: 422,
        code: 'NO_FILE',
        title: 'Choose a photo',
        errors: [{ path: 'file', code: 'required' }],
      });
    }
    return this.reviews.addPhoto(shopper, slug, file.buffer);
  }

  @Delete(':slug/photos/:photoId')
  @Header('Cache-Control', 'no-store')
  @ApiOperation({ summary: 'Remove one of the shopper’s review photos' })
  @ApiResponse({ status: 200, description: 'Removed', standardSchema: MyReview })
  @ApiNotFoundResponse({ description: 'No such photo of this shopper' })
  removePhoto(
    @CurrentShopper() shopper: Shopper,
    @Param('slug', { schema: Slug }) slug: string,
    @Param('photoId', { schema: z.uuid() }) photoId: string,
  ): Promise<MyReview> {
    return this.reviews.removePhoto(shopper, slug, photoId);
  }

  @Get(':slug')
  @Header('Cache-Control', 'no-store')
  @ApiOperation({ summary: 'Whether the shopper may review this product, and their review' })
  @ApiResponse({ status: 200, description: 'Own review', standardSchema: MyReview })
  @ApiNotFoundResponse({ description: 'No such published product' })
  mine(
    @CurrentShopper() shopper: Shopper,
    @Param('slug', { schema: Slug }) slug: string,
  ): Promise<MyReview> {
    return this.reviews.mine(shopper, slug);
  }

  @Put(':slug')
  @Header('Cache-Control', 'no-store')
  @ApiOperation({ summary: 'Write or rewrite the review of a product received' })
  @ApiResponse({ status: 200, description: 'Saved', standardSchema: MyReview })
  @ApiForbiddenResponse({ description: 'No delivered order with this product' })
  @ApiNotFoundResponse({ description: 'No such published product' })
  save(
    @CurrentShopper() shopper: Shopper,
    @Param('slug', { schema: Slug }) slug: string,
    @Body({ schema: ReviewWrite }) body: ReviewWrite,
  ): Promise<MyReview> {
    return this.reviews.save(shopper, slug, body);
  }
}

@ApiTags('reviews')
@Controller('admin/reviews')
export class AdminReviewsController {
  constructor(private readonly reviews: ReviewsService) {}

  @Get()
  @RequirePermission('products:read')
  @ApiOperation({ summary: 'Product reviews, newest first, hidden ones included' })
  @ApiResponse({ status: 200, description: 'A page of reviews', standardSchema: AdminReviewPage })
  list(
    @CurrentTenant() tenant: TenantContextOf,
    @Query({ schema: AdminReviewListQuery }) query: AdminReviewListQuery,
  ) {
    return this.reviews.list(tenant, query);
  }

  @Get('photos/:assetKey/:file')
  @RequirePermission('products:read')
  @ApiOperation({ summary: 'A review photo, hidden reviews included' })
  @ApiOkResponse(PHOTO_RESPONSE)
  @ApiNotFoundResponse({ description: 'No such photo in this store' })
  async photo(
    @CurrentTenant() tenant: TenantContextOf,
    @Param('assetKey', { schema: AssetKey }) assetKey: string,
    @Param('file', { schema: FileName }) file: string,
    @Res() res: Response,
  ): Promise<void> {
    const stored = await this.reviews.photo(tenant.tenantId, assetKey, file, false);
    if (!stored) throw missing();
    await sendImage(res, stored, 'image/webp', 'private, max-age=3600');
  }

  @Patch(':id')
  @RequirePermission('products:write')
  @ApiOperation({ summary: 'Hide a review from the store, or show it again' })
  @ApiResponse({ status: 200, description: 'The review', standardSchema: AdminReview })
  @ApiNotFoundResponse({ description: 'No such review in this store' })
  moderate(
    @CurrentTenant() tenant: TenantContextOf,
    @Param('id', { schema: z.uuid() }) id: string,
    @Body({ schema: ReviewModeration }) body: ReviewModeration,
  ) {
    return this.reviews.moderate(tenant, id, body.hidden);
  }
}

/** Photos of shown reviews, for the product page. */
@ApiTags('store')
@Public()
@StoreRoute()
@Controller('store/review-photos')
export class StoreReviewPhotosController {
  constructor(private readonly reviews: ReviewsService) {}

  @Get(':assetKey/:file')
  @ApiOperation({ summary: 'A photo of a shown review of a published product' })
  @ApiOkResponse(PHOTO_RESPONSE)
  @ApiNotFoundResponse({ description: 'No such photo, or it is not shown' })
  async get(
    @CurrentStore() store: StoreContext,
    @Param('assetKey', { schema: AssetKey }) assetKey: string,
    @Param('file', { schema: FileName }) file: string,
    @Res() res: Response,
  ): Promise<void> {
    const stored = await this.reviews.photo(store.tenantId, assetKey, file, true);
    if (!stored) throw missing();
    // Short: staff can hide the review.
    await sendImage(res, stored, 'image/webp', 'public, max-age=300');
  }
}
