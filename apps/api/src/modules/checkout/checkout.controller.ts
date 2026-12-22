import { Body, Controller, Get, HttpCode, Inject, Param, Post, Req, Res } from '@nestjs/common';
import {
  ApiConflictResponse,
  ApiOperation,
  ApiResponse,
  ApiTags,
  ApiTooManyRequestsResponse,
} from '@nestjs/swagger';
import {
  CheckoutQuote,
  CheckoutQuoteRequest,
  CheckoutRequest,
  CheckoutResult,
  IDEMPOTENCY_KEY_HEADER,
  ORDER_TOKEN_HEADER,
  StoreOrder,
} from '@storeforge/contracts';
import type { Request, Response } from 'express';
import { z } from 'zod';
import { Public } from '../../platform/auth/index.js';
import { APP_CONFIG, httpsOrigin, type AppConfig } from '../../platform/config/index.js';
import { Idempotent, hashIdempotentRequest } from '../../platform/idempotency/index.js';
import { RateLimitService, type RateLimitRule } from '../../platform/rate-limit/index.js';
import { CurrentStore, StoreRoute, type StoreContext } from '../../platform/tenancy/index.js';
import { ApiCartTokenHeader, cartTokenOf } from '../cart/index.js';
import { ShopperSessions } from '../customers/index.js';
import { ActivityService } from '../recommendations/index.js';
import { CheckoutService } from './checkout.service.js';

/** Quotes per client address and store. Generous: mobile carriers share addresses. */
export const QUOTE_LIMIT: RateLimitRule = { name: 'store-quote', max: 120, windowSeconds: 60 };
/** Quotes that try a discount code: what stops codes being guessed. */
export const CODE_LIMIT: RateLimitRule = { name: 'store-code', max: 20, windowSeconds: 600 };
/** Quotes that try a referral code. Looser: a followed link is sent with every quote. */
export const REFERRAL_LIMIT: RateLimitRule = {
  name: 'store-referral',
  max: 60,
  windowSeconds: 600,
};
export const CHECKOUT_LIMIT: RateLimitRule = {
  name: 'store-checkout',
  max: 20,
  windowSeconds: 600,
};
/** Cash on delivery orders of one phone number at one store. */
export const COD_PHONE_LIMIT: RateLimitRule = {
  name: 'store-cod-phone',
  max: 5,
  windowSeconds: 86_400,
};
/** Online orders of one phone number at one store: each holds stock until paid or expired. */
export const ONLINE_PHONE_LIMIT: RateLimitRule = {
  name: 'store-online-phone',
  max: 10,
  windowSeconds: 86_400,
};
export const ORDER_VIEW_LIMIT: RateLimitRule = {
  name: 'store-order-view',
  max: 60,
  windowSeconds: 60,
};

const Id = z.uuid();

@ApiTags('store')
@Public()
@StoreRoute()
@Controller('store')
export class CheckoutController {
  constructor(
    private readonly checkout: CheckoutService,
    private readonly shoppers: ShopperSessions,
    private readonly limits: RateLimitService,
    private readonly activity: ActivityService,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
  ) {}

  @Post('checkout/quote')
  @HttpCode(200)
  @ApiOperation({ summary: 'Delivery options, discount and total of the cart as it is now' })
  @ApiCartTokenHeader()
  @ApiResponse({ status: 200, description: 'The quote', standardSchema: CheckoutQuote })
  @ApiTooManyRequestsResponse({ description: 'Too many requests from this address' })
  async quote(
    @CurrentStore() store: StoreContext,
    @Body({ schema: CheckoutQuoteRequest }) body: CheckoutQuoteRequest,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ): Promise<CheckoutQuote> {
    res.setHeader('Cache-Control', 'no-store');
    await this.limit(QUOTE_LIMIT, store, req.ip, res);
    if (body.discountCode !== undefined) await this.limit(CODE_LIMIT, store, req.ip, res);
    if (body.referralCode !== undefined) await this.limit(REFERRAL_LIMIT, store, req.ip, res);
    const shopper = await this.shoppers.identify(store.tenantId, req);
    return this.checkout.quote(store.tenantId, cartTokenOf(req, this.config), shopper, body);
  }

  @Post('checkout')
  @Idempotent()
  @ApiOperation({ summary: 'Places the order for the cart; safe to retry with the same key' })
  @ApiCartTokenHeader()
  @ApiResponse({ status: 201, description: 'The order placed', standardSchema: CheckoutResult })
  @ApiConflictResponse({
    description: 'CART_EMPTY, ITEM_UNAVAILABLE, INSUFFICIENT_STOCK or PRICE_CHANGED',
  })
  @ApiTooManyRequestsResponse({ description: 'Too many orders from this address or phone' })
  async place(
    @CurrentStore() store: StoreContext,
    @Body({ schema: CheckoutRequest }) body: CheckoutRequest,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ): Promise<CheckoutResult> {
    res.setHeader('Cache-Control', 'no-store');
    await this.limit(CHECKOUT_LIMIT, store, req.ip, res);
    if (body.discountCode !== undefined) await this.limit(CODE_LIMIT, store, req.ip, res);
    if (body.paymentMethod !== 'bank_transfer') {
      const rule = body.paymentMethod === 'cod' ? COD_PHONE_LIMIT : ONLINE_PHONE_LIMIT;
      await this.limit(rule, store, body.phone.replace(/\D/g, '').slice(-10), res);
    }
    const shopper = await this.shoppers.identify(store.tenantId, req);
    const placed = await this.checkout.place(
      store.tenantId,
      cartTokenOf(req, this.config),
      shopper,
      body,
      {
        tenantId: store.tenantId,
        // The interceptor has already checked and claimed this key.
        key: req.headers[IDEMPOTENCY_KEY_HEADER.toLowerCase()] as string,
        requestHash: hashIdempotentRequest(req.method, req.originalUrl, req.body),
      },
      this.storeOrigin(store),
    );
    // Not waited for, and it cannot fail the order.
    void this.activity.purchased(store.tenantId, req, placed.orderId);
    return placed;
  }

  @Get('orders/:orderId')
  @ApiOperation({ summary: `An order, opened with its access token in ${ORDER_TOKEN_HEADER}` })
  @ApiResponse({ status: 200, description: 'The order', standardSchema: StoreOrder })
  async view(
    @CurrentStore() store: StoreContext,
    @Param('orderId', { schema: Id }) orderId: string,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ): Promise<StoreOrder> {
    res.setHeader('Cache-Control', 'no-store');
    await this.limit(ORDER_VIEW_LIMIT, store, req.ip, res);
    const token = req.headers[ORDER_TOKEN_HEADER];
    return this.checkout.view(store.tenantId, orderId, typeof token === 'string' ? token : '');
  }

  /**
   * Where the order mail's status link points: the host the shopper ordered on. Single mode keeps
   * STORE_HOST as configured (it may carry a port); the dev proxy port is added when set.
   */
  private storeOrigin(store: StoreContext): string {
    const host = this.config.deploymentMode === 'single' ? this.config.storeHost : store.host;
    return httpsOrigin(host, this.config.publicHttpsPort);
  }

  private limit(
    rule: RateLimitRule,
    store: StoreContext,
    subject: string | undefined,
    res: Response,
  ): Promise<void> {
    return this.limits.consume(rule, `${store.tenantId}|${subject ?? ''}`, (seconds) =>
      res.setHeader('Retry-After', seconds),
    );
  }
}
