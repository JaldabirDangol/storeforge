import { Body, Controller, Delete, Get, HttpCode, Param, Post } from '@nestjs/common';
import { ApiNotFoundResponse, ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';
import { BlockContactRequest, BlockedContact, BlockedContactList } from '@storeforge/contracts';
import { z } from 'zod';
import {
  CurrentTenant,
  RequirePermission,
  type TenantContextOf,
} from '../../platform/auth/index.js';
import { BlockedContactsService } from './blocked-contacts.js';

@ApiTags('orders')
@Controller('admin/blocked-contacts')
export class BlockedContactsController {
  constructor(private readonly contacts: BlockedContactsService) {}

  @Get()
  @RequirePermission('orders:fulfil')
  @ApiOperation({ summary: 'Phone numbers and emails the store refuses orders from' })
  @ApiResponse({ status: 200, description: 'The list', standardSchema: BlockedContactList })
  list(@CurrentTenant() tenant: TenantContextOf) {
    return this.contacts.list(tenant);
  }

  @Post()
  @HttpCode(200)
  @RequirePermission('orders:fulfil')
  @ApiOperation({ summary: 'Refuses further orders from a phone number or email' })
  @ApiResponse({ status: 200, description: 'The entry', standardSchema: BlockedContact })
  block(
    @CurrentTenant() tenant: TenantContextOf,
    @Body({ schema: BlockContactRequest }) body: BlockContactRequest,
  ) {
    return this.contacts.block(tenant, body);
  }

  @Delete(':id')
  @HttpCode(204)
  @RequirePermission('orders:fulfil')
  @ApiOperation({ summary: 'Accepts orders from it again' })
  @ApiNotFoundResponse({ description: 'No such entry in this store' })
  unblock(@CurrentTenant() tenant: TenantContextOf, @Param('id', { schema: z.uuid() }) id: string) {
    return this.contacts.unblock(tenant, id);
  }
}
