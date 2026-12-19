import { Body, Controller, Delete, Get, HttpCode, Param, Patch, Post, Query } from '@nestjs/common';
import {
  ApiNoContentResponse,
  ApiNotFoundResponse,
  ApiOperation,
  ApiResponse,
  ApiTags,
} from '@nestjs/swagger';
import {
  Category,
  CategoryCreate,
  CategoryListQuery,
  CategoryPage,
  CategoryUpdate,
} from '@storeforge/contracts';
import { z } from 'zod';
import {
  CurrentTenant,
  RequirePermission,
  type TenantContextOf,
} from '../../platform/auth/index.js';
import { CategoriesService } from './categories.service.js';

const Id = z.uuid();

@ApiTags('catalog')
@Controller('admin/categories')
export class CategoriesController {
  constructor(private readonly categories: CategoriesService) {}

  @Get()
  @RequirePermission('products:read')
  @ApiOperation({ summary: 'List categories (cursor pagination, filters, sort)' })
  @ApiResponse({ status: 200, description: 'A page of categories', standardSchema: CategoryPage })
  list(
    @CurrentTenant() tenant: TenantContextOf,
    @Query({ schema: CategoryListQuery }) query: CategoryListQuery,
  ) {
    return this.categories.list(tenant, query);
  }

  @Post()
  @RequirePermission('products:write')
  @ApiOperation({ summary: 'Create a category' })
  @ApiResponse({ status: 201, description: 'Created', standardSchema: Category })
  create(
    @CurrentTenant() tenant: TenantContextOf,
    @Body({ schema: CategoryCreate }) body: CategoryCreate,
  ) {
    return this.categories.create(tenant, body);
  }

  @Get(':id')
  @RequirePermission('products:read')
  @ApiOperation({ summary: 'One category' })
  @ApiResponse({ status: 200, description: 'The category', standardSchema: Category })
  @ApiNotFoundResponse({ description: 'No such category in this store' })
  get(@CurrentTenant() tenant: TenantContextOf, @Param('id', { schema: Id }) id: string) {
    return this.categories.get(tenant, id);
  }

  @Patch(':id')
  @RequirePermission('products:write')
  @ApiOperation({ summary: 'Change a category' })
  @ApiResponse({ status: 200, description: 'The updated category', standardSchema: Category })
  @ApiNotFoundResponse({ description: 'No such category in this store' })
  update(
    @CurrentTenant() tenant: TenantContextOf,
    @Param('id', { schema: Id }) id: string,
    @Body({ schema: CategoryUpdate }) body: CategoryUpdate,
  ) {
    return this.categories.update(tenant, id, body);
  }

  @Post(':id/publish')
  @HttpCode(200)
  @RequirePermission('products:write')
  @ApiOperation({ summary: 'Show the category in the store' })
  @ApiResponse({ status: 200, description: 'The published category', standardSchema: Category })
  @ApiNotFoundResponse({ description: 'No such category in this store' })
  publish(@CurrentTenant() tenant: TenantContextOf, @Param('id', { schema: Id }) id: string) {
    return this.categories.setPublished(tenant, id, true);
  }

  @Post(':id/unpublish')
  @HttpCode(200)
  @RequirePermission('products:write')
  @ApiOperation({ summary: 'Hide the category from the store' })
  @ApiResponse({ status: 200, description: 'The hidden category', standardSchema: Category })
  @ApiNotFoundResponse({ description: 'No such category in this store' })
  unpublish(@CurrentTenant() tenant: TenantContextOf, @Param('id', { schema: Id }) id: string) {
    return this.categories.setPublished(tenant, id, false);
  }

  @Delete(':id')
  @HttpCode(204)
  @RequirePermission('products:write')
  @ApiOperation({
    summary: 'Delete a category and its product links (products stay); 409 if it has subcategories',
  })
  @ApiNoContentResponse({ description: 'Deleted' })
  @ApiNotFoundResponse({ description: 'No such category in this store' })
  async remove(@CurrentTenant() tenant: TenantContextOf, @Param('id', { schema: Id }) id: string) {
    await this.categories.remove(tenant, id);
  }
}
