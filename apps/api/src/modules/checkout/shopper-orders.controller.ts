import {
  Controller,
  Get,
  Header,
  HttpCode,
  Inject,
  Param,
  Post,
  Query,
  Req,
  Res,
} from '@nestjs/common';
import {
  ApiConflictResponse,
  ApiNotFoundResponse,
  ApiOperation,
  ApiResponse,
  ApiTags,
} from '@nestjs/swagger';
import {
  ReorderResult,
  ShopperOrderListQuery,
  ShopperOrderPage,
  ShopperOrderSummary,
  StoreOrder,
  type Page,
} from '@storeforge/contracts';
import type { Request, Response } from 'express';
import { z } from 'zod';
import { APP_CONFIG, type AppConfig } from '../../platform/config/index.js';
import { RateLimitService } from '../../platform/rate-limit/index.js';
import {
  ApiCartTokenHeader,
  CART_CREATE_LIMIT,
  CART_TOKEN_RESPONSE_HEADERS,
  CART_WRITE_LIMIT,
  cartTokenOf,
  sendCartToken,
} from '../cart/index.js';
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
  constructor(
    private readonly checkout: CheckoutService,
    private readonly limits: RateLimitService,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
  ) {}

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

  @Post(':id/cancel')
  @HttpCode(200)
  @Header('Cache-Control', 'no-store')
  @ApiOperation({ summary: 'Cancel an order the store has not confirmed yet' })
  @ApiResponse({ status: 200, description: 'The cancelled order', standardSchema: StoreOrder })
  @ApiNotFoundResponse({ description: 'No such order of this shopper' })
  @ApiConflictResponse({ description: 'ORDER_NOT_CANCELLABLE' })
  cancel(
    @CurrentShopper() shopper: Shopper,
    @Param('id', { schema: z.uuid() }) id: string,
  ): Promise<StoreOrder> {
    return this.checkout.cancelByShopper(shopper, id);
  }

  @Post(':id/reorder')
  @HttpCode(200)
  @Header('Cache-Control', 'no-store')
  @ApiOperation({ summary: 'Put the items of an order into the bag, as far as they can be bought' })
  @ApiCartTokenHeader()
  @ApiResponse({
    status: 200,
    description: 'The bag, and what was left out',
    standardSchema: ReorderResult,
    headers: CART_TOKEN_RESPONSE_HEADERS,
  })
  @ApiNotFoundResponse({ description: 'No such order of this shopper' })
  async reorder(
    @CurrentShopper() shopper: Shopper,
    @Param('id', { schema: z.uuid() }) id: string,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ): Promise<ReorderResult> {
    const token = cartTokenOf(req, this.config);
    const subject = `${shopper.tenantId}|${req.ip ?? ''}`;
    const retryAfter = (seconds: string) => res.setHeader('Retry-After', seconds);
    await this.limits.consume(CART_WRITE_LIMIT, subject, retryAfter);
    if (!token) await this.limits.consume(CART_CREATE_LIMIT, subject, retryAfter);
    const { result, newToken } = await this.checkout.reorder(shopper, id, token);
    const current = newToken ?? token;
    if (current) sendCartToken(req, res, this.config, current);
    return result;
  }
}
