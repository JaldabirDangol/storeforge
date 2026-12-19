import { Body, Controller, Delete, Get, HttpCode, Param, Patch, Post } from '@nestjs/common';
import {
  ApiNoContentResponse,
  ApiNotFoundResponse,
  ApiOperation,
  ApiResponse,
  ApiTags,
} from '@nestjs/swagger';
import {
  ShippingZone,
  ShippingZoneCreate,
  ShippingZoneList,
  ShippingZoneUpdate,
} from '@storeforge/contracts';
import { z } from 'zod';
import {
  CurrentTenant,
  RequirePermission,
  type TenantContextOf,
} from '../../platform/auth/index.js';
import { ShippingService } from './shipping.service.js';

const Id = z.uuid();

@ApiTags('settings')
@Controller('admin/shipping-zones')
export class ShippingController {
  constructor(private readonly shipping: ShippingService) {}

  @Get()
  @RequirePermission('settings:manage')
  @ApiOperation({ summary: 'All delivery zones with their flat rates' })
  @ApiResponse({ status: 200, description: 'The zones', standardSchema: ShippingZoneList })
  list(@CurrentTenant() tenant: TenantContextOf) {
    return this.shipping.list(tenant);
  }

  @Post()
  @RequirePermission('settings:manage')
  @ApiOperation({ summary: 'Create a delivery zone, optionally with its rates' })
  @ApiResponse({ status: 201, description: 'Created', standardSchema: ShippingZone })
  create(
    @CurrentTenant() tenant: TenantContextOf,
    @Body({ schema: ShippingZoneCreate }) body: ShippingZoneCreate,
  ) {
    return this.shipping.create(tenant, body);
  }

  @Get(':id')
  @RequirePermission('settings:manage')
  @ApiOperation({ summary: 'One delivery zone with its rates' })
  @ApiResponse({ status: 200, description: 'The zone', standardSchema: ShippingZone })
  @ApiNotFoundResponse({ description: 'No such zone in this store' })
  get(@CurrentTenant() tenant: TenantContextOf, @Param('id', { schema: Id }) id: string) {
    return this.shipping.get(tenant, id);
  }

  @Patch(':id')
  @RequirePermission('settings:manage')
  @ApiOperation({
    summary:
      'Change a delivery zone; `rates`, when sent, is the full list (rates left out are deleted)',
  })
  @ApiResponse({ status: 200, description: 'The updated zone', standardSchema: ShippingZone })
  @ApiNotFoundResponse({ description: 'No such zone in this store' })
  update(
    @CurrentTenant() tenant: TenantContextOf,
    @Param('id', { schema: Id }) id: string,
    @Body({ schema: ShippingZoneUpdate }) body: ShippingZoneUpdate,
  ) {
    return this.shipping.update(tenant, id, body);
  }

  @Delete(':id')
  @HttpCode(204)
  @RequirePermission('settings:manage')
  @ApiOperation({ summary: 'Delete a delivery zone and its rates' })
  @ApiNoContentResponse({ description: 'Deleted' })
  @ApiNotFoundResponse({ description: 'No such zone in this store' })
  async remove(@CurrentTenant() tenant: TenantContextOf, @Param('id', { schema: Id }) id: string) {
    await this.shipping.remove(tenant, id);
  }
}
