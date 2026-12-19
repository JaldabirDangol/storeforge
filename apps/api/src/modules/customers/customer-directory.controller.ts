import { Controller, Get, Param, Query } from '@nestjs/common';
import { ApiNotFoundResponse, ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';
import {
  CustomerDetail,
  CustomerListQuery,
  CustomerOrderPage,
  CustomerPage,
  PageQuery,
} from '@storeforge/contracts';
import { z } from 'zod';
import {
  CurrentTenant,
  RequirePermission,
  type TenantContextOf,
} from '../../platform/auth/index.js';
import { CustomerDirectoryService } from './customer-directory.service.js';

const Id = z.uuid();

@ApiTags('customers')
@Controller('admin/customers')
export class CustomerDirectoryController {
  constructor(private readonly directory: CustomerDirectoryService) {}

  @Get()
  @RequirePermission('customers:read')
  @ApiOperation({ summary: 'Customers, newest first (cursor pagination, search)' })
  @ApiResponse({ status: 200, description: 'A page of customers', standardSchema: CustomerPage })
  list(
    @CurrentTenant() tenant: TenantContextOf,
    @Query({ schema: CustomerListQuery }) query: CustomerListQuery,
  ) {
    return this.directory.list(tenant, query);
  }

  @Get(':id')
  @RequirePermission('customers:read')
  @ApiOperation({ summary: 'One customer with order totals and last delivery address' })
  @ApiResponse({ status: 200, description: 'The customer', standardSchema: CustomerDetail })
  @ApiNotFoundResponse({ description: 'No such customer in this store' })
  get(@CurrentTenant() tenant: TenantContextOf, @Param('id', { schema: Id }) id: string) {
    return this.directory.get(tenant, id);
  }

  @Get(':id/orders')
  @RequirePermission('customers:read')
  @ApiOperation({ summary: "A customer's orders, newest first (cursor pagination)" })
  @ApiResponse({ status: 200, description: 'A page of orders', standardSchema: CustomerOrderPage })
  @ApiNotFoundResponse({ description: 'No such customer in this store' })
  orders(
    @CurrentTenant() tenant: TenantContextOf,
    @Param('id', { schema: Id }) id: string,
    @Query({ schema: PageQuery }) query: PageQuery,
  ) {
    return this.directory.orders(tenant, id, query);
  }
}
