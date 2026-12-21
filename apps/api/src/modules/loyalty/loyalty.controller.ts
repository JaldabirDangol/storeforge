import { Body, Controller, Get, Header, Put } from '@nestjs/common';
import { ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';
import { LoyaltySettings, StoreLoyalty } from '@storeforge/contracts';
import {
  CurrentTenant,
  RequirePermission,
  type TenantContextOf,
} from '../../platform/auth/index.js';
import { CurrentShopper, ShopperRoute, type Shopper } from '../customers/index.js';
import { LoyaltyService } from './loyalty.service.js';

@ApiTags('admin')
@Controller('admin/loyalty')
export class AdminLoyaltyController {
  constructor(private readonly loyalty: LoyaltyService) {}

  @Get()
  @RequirePermission('settings:manage')
  @ApiOperation({ summary: 'Loyalty points and referral rules' })
  @ApiResponse({ status: 200, description: 'The rules', standardSchema: LoyaltySettings })
  get(@CurrentTenant() ctx: TenantContextOf): Promise<LoyaltySettings> {
    return this.loyalty.settings(ctx);
  }

  @Put()
  @RequirePermission('settings:manage')
  @ApiOperation({ summary: 'Change the loyalty points and referral rules' })
  @ApiResponse({ status: 200, description: 'The rules', standardSchema: LoyaltySettings })
  save(
    @CurrentTenant() ctx: TenantContextOf,
    @Body({ schema: LoyaltySettings }) body: LoyaltySettings,
  ): Promise<LoyaltySettings> {
    return this.loyalty.save(ctx, body);
  }
}

@ApiTags('store')
@ShopperRoute()
@Controller('store/me/loyalty')
export class ShopperLoyaltyController {
  constructor(private readonly loyalty: LoyaltyService) {}

  @Get()
  @Header('Cache-Control', 'no-store')
  @ApiOperation({ summary: 'The signed-in shopper’s points and referral code' })
  @ApiResponse({ status: 200, description: 'The points', standardSchema: StoreLoyalty })
  mine(@CurrentShopper() shopper: Shopper): Promise<StoreLoyalty> {
    return this.loyalty.mine(shopper);
  }
}
