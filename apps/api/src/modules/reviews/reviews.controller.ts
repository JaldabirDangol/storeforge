import { Body, Controller, Get, Header, Param, Patch, Put, Query } from '@nestjs/common';
import {
  ApiForbiddenResponse,
  ApiNotFoundResponse,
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
import { z } from 'zod';
import {
  CurrentTenant,
  RequirePermission,
  type TenantContextOf,
} from '../../platform/auth/index.js';
import { CurrentShopper, ShopperRoute, type Shopper } from '../customers/index.js';
import { ReviewsService } from './reviews.service.js';

@ApiTags('store')
@ShopperRoute()
@Controller('store/me/reviews')
export class ShopperReviewsController {
  constructor(private readonly reviews: ReviewsService) {}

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
