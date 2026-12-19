import { Body, Controller, Get, Header, Patch } from '@nestjs/common';
import { ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';
import { ShopperProfile, ShopperProfileUpdate } from '@storeforge/contracts';
import { CustomersService } from './customers.service.js';
import { CurrentShopper, ShopperRoute } from './shopper.decorators.js';
import type { Shopper } from './shopper-sessions.service.js';

@ApiTags('store')
@ShopperRoute()
@Controller('store/me')
export class ShopperMeController {
  constructor(private readonly customers: CustomersService) {}

  @Get()
  @Header('Cache-Control', 'no-store')
  @ApiOperation({ summary: 'The signed-in shopper' })
  @ApiResponse({ status: 200, description: 'The profile', standardSchema: ShopperProfile })
  get(@CurrentShopper() shopper: Shopper): Promise<ShopperProfile> {
    return this.customers.profile(shopper);
  }

  @Patch()
  @Header('Cache-Control', 'no-store')
  @ApiOperation({ summary: 'Change the name or phone number' })
  @ApiResponse({ status: 200, description: 'The profile', standardSchema: ShopperProfile })
  update(
    @CurrentShopper() shopper: Shopper,
    @Body({ schema: ShopperProfileUpdate }) body: ShopperProfileUpdate,
  ): Promise<ShopperProfile> {
    return this.customers.update(shopper, body);
  }
}
