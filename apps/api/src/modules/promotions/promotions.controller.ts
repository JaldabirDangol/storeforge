import { Body, Controller, Delete, Get, HttpCode, Param, Post, Put, Query } from '@nestjs/common';
import {
  ApiNoContentResponse,
  ApiNotFoundResponse,
  ApiOperation,
  ApiResponse,
  ApiTags,
} from '@nestjs/swagger';
import {
  Promotion,
  PromotionInput,
  PromotionListQuery,
  PromotionPage,
} from '@storeforge/contracts';
import { z } from 'zod';
import {
  CurrentTenant,
  RequirePermission,
  type TenantContextOf,
} from '../../platform/auth/index.js';
import { PromotionsService } from './promotions.service.js';

const Id = z.uuid();

@ApiTags('promotions')
@Controller('admin/promotions')
export class PromotionsController {
  constructor(private readonly promotions: PromotionsService) {}

  @Get()
  @RequirePermission('discounts:manage')
  @ApiOperation({ summary: 'Automatic offers, newest first (cursor pagination)' })
  @ApiResponse({ status: 200, description: 'A page of offers', standardSchema: PromotionPage })
  list(
    @CurrentTenant() tenant: TenantContextOf,
    @Query({ schema: PromotionListQuery }) query: PromotionListQuery,
  ) {
    return this.promotions.list(tenant, query);
  }

  @Post()
  @RequirePermission('discounts:manage')
  @ApiOperation({ summary: 'Create an offer' })
  @ApiResponse({ status: 201, description: 'Created', standardSchema: Promotion })
  create(
    @CurrentTenant() tenant: TenantContextOf,
    @Body({ schema: PromotionInput }) body: PromotionInput,
  ) {
    return this.promotions.create(tenant, body);
  }

  @Get(':id')
  @RequirePermission('discounts:manage')
  @ApiOperation({ summary: 'One offer' })
  @ApiResponse({ status: 200, description: 'The offer', standardSchema: Promotion })
  @ApiNotFoundResponse({ description: 'No such offer in this store' })
  get(@CurrentTenant() tenant: TenantContextOf, @Param('id', { schema: Id }) id: string) {
    return this.promotions.get(tenant, id);
  }

  @Put(':id')
  @RequirePermission('discounts:manage')
  @ApiOperation({ summary: "Replace an offer's settings" })
  @ApiResponse({ status: 200, description: 'The updated offer', standardSchema: Promotion })
  @ApiNotFoundResponse({ description: 'No such offer in this store' })
  update(
    @CurrentTenant() tenant: TenantContextOf,
    @Param('id', { schema: Id }) id: string,
    @Body({ schema: PromotionInput }) body: PromotionInput,
  ) {
    return this.promotions.update(tenant, id, body);
  }

  @Delete(':id')
  @HttpCode(204)
  @RequirePermission('discounts:manage')
  @ApiOperation({ summary: 'Delete an unused offer (409 once an order used it)' })
  @ApiNoContentResponse({ description: 'Deleted' })
  @ApiNotFoundResponse({ description: 'No such offer in this store' })
  async remove(@CurrentTenant() tenant: TenantContextOf, @Param('id', { schema: Id }) id: string) {
    await this.promotions.remove(tenant, id);
  }
}
