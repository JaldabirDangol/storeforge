import { Controller, Get, Header, Param, Query } from '@nestjs/common';
import { ApiNotFoundResponse, ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';
import {
  ShopperOrderListQuery,
  ShopperOrderPage,
  ShopperOrderSummary,
  StoreOrder,
  type Page,
} from '@storeforge/contracts';
import { z } from 'zod';
import { CurrentShopper, ShopperRoute, type Shopper } from '../customers/index.js';
import { CheckoutService } from './checkout.service.js';

/**
 * Order history of the signed-in shopper (roadmap task 22): their orders at this store, guest
 * orders claimed at sign-in included.
 */
@ApiTags('store')
@ShopperRoute()
@Controller('store/me/orders')
export class ShopperOrdersController {
  constructor(private readonly checkout: CheckoutService) {}

  @Get()
  @Header('Cache-Control', 'no-store')
  @ApiOperation({ summary: 'Orders of the signed-in shopper, newest first (cursor pagination)' })
  @ApiResponse({ status: 200, description: 'A page of orders', standardSchema: ShopperOrderPage })
  list(
    @CurrentShopper() shopper: Shopper,
    @Query({ schema: ShopperOrderListQuery }) query: ShopperOrderListQuery,
  ): Promise<Page<ShopperOrderSummary>> {
    return this.checkout.shopperOrders(shopper, query);
  }

  @Get(':id')
  @Header('Cache-Control', 'no-store')
  @ApiOperation({ summary: 'One order of the signed-in shopper' })
  @ApiResponse({ status: 200, description: 'The order', standardSchema: StoreOrder })
  @ApiNotFoundResponse({ description: 'No such order of this shopper' })
  get(
    @CurrentShopper() shopper: Shopper,
    @Param('id', { schema: z.uuid() }) id: string,
  ): Promise<StoreOrder> {
    return this.checkout.shopperOrder(shopper, id);
  }
}
