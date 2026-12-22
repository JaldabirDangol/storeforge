import { Body, Controller, Get, Header, HttpCode, Param, Post, Put } from '@nestjs/common';
import { ApiNotFoundResponse, ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';
import {
  AdminLoyaltyAccount,
  LoyaltyAdjust,
  LoyaltySettings,
  StoreLoyalty,
} from '@storeforge/contracts';
import { z } from 'zod';
import {
  CurrentTenant,
  RequirePermission,
  type TenantContextOf,
} from '../../platform/auth/index.js';
import { CurrentShopper, ShopperRoute, type Shopper } from '../customers/index.js';
import { LoyaltyService } from './loyalty.service.js';

const Id = z.uuid();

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

  @Get('customers/:id')
  @RequirePermission('customers:read')
  @ApiOperation({ summary: 'A customer’s points balance and newest ledger entries' })
  @ApiResponse({ status: 200, description: 'The points', standardSchema: AdminLoyaltyAccount })
  @ApiNotFoundResponse({ description: 'No such customer in this store' })
  account(@CurrentTenant() ctx: TenantContextOf, @Param('id', { schema: Id }) id: string) {
    return this.loyalty.account(ctx, id);
  }

  @Post('customers/:id/adjust')
  @HttpCode(200)
  @RequirePermission('loyalty:adjust')
  @ApiOperation({ summary: 'Adds or takes off points, with a reason (owner and admin only)' })
  @ApiResponse({ status: 200, description: 'The points now', standardSchema: AdminLoyaltyAccount })
  @ApiNotFoundResponse({ description: 'No such customer in this store' })
  adjust(
    @CurrentTenant() ctx: TenantContextOf,
    @Param('id', { schema: Id }) id: string,
    @Body({ schema: LoyaltyAdjust }) body: LoyaltyAdjust,
  ) {
    return this.loyalty.adjust(ctx, id, body);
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
