import { Body, Controller, Delete, Get, HttpCode, Param, Patch, Post, Query } from '@nestjs/common';
import {
  ApiNoContentResponse,
  ApiNotFoundResponse,
  ApiOperation,
  ApiResponse,
  ApiTags,
} from '@nestjs/swagger';
import {
  Discount,
  DiscountCreate,
  DiscountListQuery,
  DiscountPage,
  DiscountUpdate,
} from '@storeforge/contracts';
import { z } from 'zod';
import {
  CurrentTenant,
  RequirePermission,
  type TenantContextOf,
} from '../../platform/auth/index.js';
import { DiscountsService } from './discounts.service.js';

const Id = z.uuid();

@ApiTags('discounts')
@Controller('admin/discounts')
export class DiscountsController {
  constructor(private readonly discounts: DiscountsService) {}

  @Get()
  @RequirePermission('discounts:manage')
  @ApiOperation({ summary: 'Discount codes, newest first (cursor pagination, search by code)' })
  @ApiResponse({ status: 200, description: 'A page of codes', standardSchema: DiscountPage })
  list(
    @CurrentTenant() tenant: TenantContextOf,
    @Query({ schema: DiscountListQuery }) query: DiscountListQuery,
  ) {
    return this.discounts.list(tenant, query);
  }

  @Post()
  @RequirePermission('discounts:manage')
  @ApiOperation({ summary: 'Create a discount code (409 if the code exists)' })
  @ApiResponse({ status: 201, description: 'Created', standardSchema: Discount })
  create(
    @CurrentTenant() tenant: TenantContextOf,
    @Body({ schema: DiscountCreate }) body: DiscountCreate,
  ) {
    return this.discounts.create(tenant, body);
  }

  @Get(':id')
  @RequirePermission('discounts:manage')
  @ApiOperation({ summary: 'One discount code' })
  @ApiResponse({ status: 200, description: 'The code', standardSchema: Discount })
  @ApiNotFoundResponse({ description: 'No such discount code in this store' })
  get(@CurrentTenant() tenant: TenantContextOf, @Param('id', { schema: Id }) id: string) {
    return this.discounts.get(tenant, id);
  }

  @Patch(':id')
  @RequirePermission('discounts:manage')
  @ApiOperation({ summary: 'Change a discount code' })
  @ApiResponse({ status: 200, description: 'The updated code', standardSchema: Discount })
  @ApiNotFoundResponse({ description: 'No such discount code in this store' })
  update(
    @CurrentTenant() tenant: TenantContextOf,
    @Param('id', { schema: Id }) id: string,
    @Body({ schema: DiscountUpdate }) body: DiscountUpdate,
  ) {
    return this.discounts.update(tenant, id, body);
  }

  @Delete(':id')
  @HttpCode(204)
  @RequirePermission('discounts:manage')
  @ApiOperation({ summary: 'Delete an unused code (409 once an order used it)' })
  @ApiNoContentResponse({ description: 'Deleted' })
  @ApiNotFoundResponse({ description: 'No such discount code in this store' })
  async remove(@CurrentTenant() tenant: TenantContextOf, @Param('id', { schema: Id }) id: string) {
    await this.discounts.remove(tenant, id);
  }
}
