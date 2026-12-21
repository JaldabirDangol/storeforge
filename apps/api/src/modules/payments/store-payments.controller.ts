import { Controller, Get, HttpCode, Inject, Param, Post, Req, Res } from '@nestjs/common';
import {
  ApiConflictResponse,
  ApiNotFoundResponse,
  ApiOperation,
  ApiResponse,
  ApiTags,
} from '@nestjs/swagger';
import { ORDER_TOKEN_HEADER, PaymentStart } from '@storeforge/contracts';
import { order } from '@storeforge/db';
import { and, eq, gt } from 'drizzle-orm';
import type { Request, Response } from 'express';
import { createHash } from 'node:crypto';
import { z } from 'zod';
import { Public } from '../../platform/auth/index.js';
import { APP_CONFIG, httpsOrigin, type AppConfig } from '../../platform/config/index.js';
import { Idempotent } from '../../platform/idempotency/index.js';
import { RateLimitService, type RateLimitRule } from '../../platform/rate-limit/index.js';
import { CurrentStore, StoreRoute, type StoreContext } from '../../platform/tenancy/index.js';
import { CurrentShopper, ShopperRoute, type Shopper } from '../customers/index.js';
import { PaymentsService } from './payments.service.js';
import * as problems from './problems.js';

export const PAY_LIMIT: RateLimitRule = { name: 'store-pay', max: 20, windowSeconds: 600 };
export const RETURN_LIMIT: RateLimitRule = { name: 'store-pay-return', max: 60, windowSeconds: 60 };

const Id = z.uuid();
/** As long as the order's status link works. */
const ORDER_ACCESS_MS = 30 * 24 * 60 * 60 * 1000;

function storeOrigin(config: AppConfig, store: StoreContext): string {
  const host = config.deploymentMode === 'single' ? config.storeHost : store.host;
  return httpsOrigin(host, config.publicHttpsPort);
}

@ApiTags('store')
@Public()
@StoreRoute()
@Controller('store')
export class StorePaymentsController {
  constructor(
    private readonly payments: PaymentsService,
    private readonly limits: RateLimitService,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
  ) {}

  @Post('orders/:orderId/pay')
  @HttpCode(200)
  @Idempotent()
  @ApiOperation({
    summary: `Starts the online payment of an order opened with ${ORDER_TOKEN_HEADER}`,
  })
  @ApiResponse({ status: 200, description: 'Where to go to pay', standardSchema: PaymentStart })
  @ApiNotFoundResponse({ description: 'No such order' })
  @ApiConflictResponse({ description: 'PAYMENT_NOT_POSSIBLE or PAYMENT_PENDING' })
  async pay(
    @CurrentStore() store: StoreContext,
    @Param('orderId', { schema: Id }) orderId: string,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ): Promise<PaymentStart> {
    res.setHeader('Cache-Control', 'no-store');
    await this.limit(PAY_LIMIT, store, req, res);
    const token = req.headers[ORDER_TOKEN_HEADER];
    const hash = createHash('sha256')
      .update(typeof token === 'string' ? token : '')
      .digest('hex');
    return this.payments.start(
      store.tenantId,
      and(
        eq(order.id, orderId),
        eq(order.accessTokenHash, hash),
        gt(order.createdAt, new Date(Date.now() - ORDER_ACCESS_MS)),
      )!,
      storeOrigin(this.config, store),
    );
  }

  /**
   * Where the provider sends the shopper back. Whatever it put in the address is ignored: the
   * provider is asked directly, so opening this by hand, late or twice changes nothing wrong.
   */
  @Get('payments/:attemptId/return')
  @ApiOperation({ summary: 'Back from the payment provider: verifies and goes to the order' })
  @ApiResponse({ status: 303, description: 'To the order page' })
  @ApiNotFoundResponse({ description: 'No such payment' })
  async back(
    @CurrentStore() store: StoreContext,
    @Param('attemptId', { schema: Id }) attemptId: string,
    @Req() req: Request,
    @Res() res: Response,
  ): Promise<void> {
    await this.limit(RETURN_LIMIT, store, req, res);
    const checked = await this.payments.check(store.tenantId, attemptId);
    if (!checked) throw problems.paymentNotFound();
    res.setHeader('Cache-Control', 'no-store');
    res.redirect(
      303,
      `${storeOrigin(this.config, store)}/orders/${checked.orderId}?payment=${checked.state}`,
    );
  }

  private limit(rule: RateLimitRule, store: StoreContext, req: Request, res: Response) {
    return this.limits.consume(rule, `${store.tenantId}|${req.ip ?? ''}`, (seconds) =>
      res.setHeader('Retry-After', seconds),
    );
  }
}

/** The same for a signed-in shopper, from their order history. */
@ApiTags('store')
@ShopperRoute()
@Controller('store/me/orders')
export class ShopperPaymentsController {
  constructor(
    private readonly payments: PaymentsService,
    private readonly limits: RateLimitService,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
  ) {}

  @Post(':id/pay')
  @HttpCode(200)
  @Idempotent()
  @ApiOperation({ summary: 'Starts the online payment of one of the shopper’s orders' })
  @ApiResponse({ status: 200, description: 'Where to go to pay', standardSchema: PaymentStart })
  @ApiNotFoundResponse({ description: 'No such order of this shopper' })
  @ApiConflictResponse({ description: 'PAYMENT_NOT_POSSIBLE or PAYMENT_PENDING' })
  async pay(
    @CurrentStore() store: StoreContext,
    @CurrentShopper() shopper: Shopper,
    @Param('id', { schema: Id }) id: string,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ): Promise<PaymentStart> {
    res.setHeader('Cache-Control', 'no-store');
    await this.limits.consume(PAY_LIMIT, `${shopper.tenantId}|${req.ip ?? ''}`, (seconds) =>
      res.setHeader('Retry-After', seconds),
    );
    return this.payments.start(
      shopper.tenantId,
      and(eq(order.id, id), eq(order.customerId, shopper.customerId))!,
      storeOrigin(this.config, store),
    );
  }
}
