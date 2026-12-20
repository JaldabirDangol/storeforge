import { Body, Controller, Delete, Get, HttpCode, Param, Patch, Post } from '@nestjs/common';
import {
  ApiNoContentResponse,
  ApiNotFoundResponse,
  ApiOperation,
  ApiResponse,
  ApiTags,
} from '@nestjs/swagger';
import {
  Collection,
  CollectionCreate,
  CollectionList,
  CollectionUpdate,
} from '@storeforge/contracts';
import { z } from 'zod';
import {
  CurrentTenant,
  RequirePermission,
  type TenantContextOf,
} from '../../platform/auth/index.js';
import { CollectionsService } from './collections.service.js';

const Id = z.uuid();

@ApiTags('catalog')
@Controller('admin/collections')
export class CollectionsController {
  constructor(private readonly collections: CollectionsService) {}

  @Get()
  @RequirePermission('products:read')
  @ApiOperation({ summary: 'Every collection with its products' })
  @ApiResponse({ status: 200, description: 'Collections', standardSchema: CollectionList })
  list(@CurrentTenant() tenant: TenantContextOf) {
    return this.collections.list(tenant);
  }

  @Post()
  @RequirePermission('products:write')
  @ApiOperation({ summary: 'Create a collection' })
  @ApiResponse({ status: 201, description: 'Created', standardSchema: Collection })
  create(
    @CurrentTenant() tenant: TenantContextOf,
    @Body({ schema: CollectionCreate }) body: CollectionCreate,
  ) {
    return this.collections.create(tenant, body);
  }

  @Get(':id')
  @RequirePermission('products:read')
  @ApiOperation({ summary: 'One collection' })
  @ApiResponse({ status: 200, description: 'The collection', standardSchema: Collection })
  @ApiNotFoundResponse({ description: 'No such collection in this store' })
  get(@CurrentTenant() tenant: TenantContextOf, @Param('id', { schema: Id }) id: string) {
    return this.collections.get(tenant, id);
  }

  @Patch(':id')
  @RequirePermission('products:write')
  @ApiOperation({ summary: 'Change a collection; productIds replaces its products' })
  @ApiResponse({ status: 200, description: 'The updated collection', standardSchema: Collection })
  @ApiNotFoundResponse({ description: 'No such collection in this store' })
  update(
    @CurrentTenant() tenant: TenantContextOf,
    @Param('id', { schema: Id }) id: string,
    @Body({ schema: CollectionUpdate }) body: CollectionUpdate,
  ) {
    return this.collections.update(tenant, id, body);
  }

  @Delete(':id')
  @HttpCode(204)
  @RequirePermission('products:write')
  @ApiOperation({ summary: 'Delete a collection; its products stay' })
  @ApiNoContentResponse({ description: 'Deleted' })
  @ApiNotFoundResponse({ description: 'No such collection in this store' })
  async remove(@CurrentTenant() tenant: TenantContextOf, @Param('id', { schema: Id }) id: string) {
    await this.collections.remove(tenant, id);
  }
}
