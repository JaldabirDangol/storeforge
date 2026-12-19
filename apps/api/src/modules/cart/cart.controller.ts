import { Body, Controller, Delete, Get, Param, Patch, Post, Req, Res } from '@nestjs/common';
import {
  ApiConflictResponse,
  ApiOperation,
  ApiResponse,
  ApiTags,
  ApiTooManyRequestsResponse,
} from '@nestjs/swagger';
import { Cart, CartItemAdd, CartItemUpdate } from '@storeforge/contracts';
import type { Request, Response } from 'express';
import { z } from 'zod';
import { Public } from '../../platform/auth/index.js';
import { RateLimitService, type RateLimitRule } from '../../platform/rate-limit/index.js';
import { CurrentStore, StoreRoute, type StoreContext } from '../../platform/tenancy/index.js';
import { CART_COOKIE, CART_TTL_SECONDS, cartTokenFrom } from './cart-token.js';
import { CartService, type CartResult } from './cart.service.js';

/** Cart changes per client address and store. Generous: mobile carriers share addresses. */
export const CART_WRITE_LIMIT: RateLimitRule = {
  name: 'store-cart-write',
  max: 120,
  windowSeconds: 60,
};
/** New carts per client address and store: what bounds database growth. */
export const CART_CREATE_LIMIT: RateLimitRule = {
  name: 'store-cart-create',
  max: 60,
  windowSeconds: 3600,
};

const ItemId = z.uuid();

const COOKIE_OPTIONS = { httpOnly: true, secure: true, sameSite: 'lax', path: '/' } as const;

const CART = { description: 'The cart as it is now', standardSchema: Cart };

/**
 * The shopper's cart on a store host. The cart is named by the `__Host-store_cart` cookie, never
 * by an id in the URL; state-changing calls must come from the store's own origin (OriginGuard).
 */
@ApiTags('store')
@Public()
@StoreRoute()
@Controller('store/cart')
export class CartController {
  constructor(
    private readonly carts: CartService,
    private readonly limits: RateLimitService,
  ) {}

  @Get()
  @ApiOperation({ summary: 'The cart of this shopper, empty when there is none' })
  @ApiResponse({ status: 200, ...CART })
  async get(
    @CurrentStore() store: StoreContext,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ): Promise<Cart> {
    res.setHeader('Cache-Control', 'no-store');
    const token = cartTokenFrom(req.headers.cookie);
    const cart = await this.carts.get(store.tenantId, token);
    // A cart that expired or never existed: tell the browser to forget the cookie.
    if (token && cart.expiresAt === null) res.clearCookie(CART_COOKIE, COOKIE_OPTIONS);
    return cart;
  }

  @Post()
  @ApiOperation({ summary: 'Creates an empty cart, or returns the one the shopper has' })
  @ApiResponse({ status: 201, ...CART })
  @ApiTooManyRequestsResponse({ description: 'Too many requests from this address' })
  create(
    @CurrentStore() store: StoreContext,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ): Promise<Cart> {
    return this.write(store, req, res, true, (token) => this.carts.create(store.tenantId, token));
  }

  @Post('items')
  @ApiOperation({ summary: 'Adds a variant to the cart, creating the cart when needed' })
  @ApiResponse({ status: 201, ...CART })
  @ApiConflictResponse({ description: 'INSUFFICIENT_STOCK' })
  @ApiTooManyRequestsResponse({ description: 'Too many requests from this address' })
  add(
    @CurrentStore() store: StoreContext,
    @Body({ schema: CartItemAdd }) body: CartItemAdd,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ): Promise<Cart> {
    return this.write(store, req, res, true, (token) =>
      this.carts.addItem(store.tenantId, token, body),
    );
  }

  @Patch('items/:itemId')
  @ApiOperation({ summary: 'Sets the quantity of a line' })
  @ApiResponse({ status: 200, ...CART })
  @ApiConflictResponse({ description: 'INSUFFICIENT_STOCK or ITEM_UNAVAILABLE' })
  @ApiTooManyRequestsResponse({ description: 'Too many requests from this address' })
  update(
    @CurrentStore() store: StoreContext,
    @Param('itemId', { schema: ItemId }) itemId: string,
    @Body({ schema: CartItemUpdate }) body: CartItemUpdate,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ): Promise<Cart> {
    return this.write(store, req, res, false, (token) =>
      this.carts.updateItem(store.tenantId, token, itemId, body),
    );
  }

  @Delete('items/:itemId')
  @ApiOperation({ summary: 'Removes a line' })
  @ApiResponse({ status: 200, ...CART })
  @ApiTooManyRequestsResponse({ description: 'Too many requests from this address' })
  remove(
    @CurrentStore() store: StoreContext,
    @Param('itemId', { schema: ItemId }) itemId: string,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ): Promise<Cart> {
    return this.write(store, req, res, false, (token) =>
      this.carts.removeItem(store.tenantId, token, itemId),
    );
  }

  /** Rate limits, runs the change and sends the cookie with its life renewed. */
  private async write(
    store: StoreContext,
    req: Request,
    res: Response,
    mayCreate: boolean,
    change: (token: string | null) => Promise<CartResult>,
  ): Promise<Cart> {
    res.setHeader('Cache-Control', 'no-store');
    const token = cartTokenFrom(req.headers.cookie);
    const subject = `${store.tenantId}|${req.ip ?? ''}`;
    const retryAfter = (seconds: string) => res.setHeader('Retry-After', seconds);
    await this.limits.consume(CART_WRITE_LIMIT, subject, retryAfter);
    if (mayCreate && !(token && (await this.carts.exists(store.tenantId, token)))) {
      await this.limits.consume(CART_CREATE_LIMIT, subject, retryAfter);
    }
    const result = await change(token);
    const current = result.newToken ?? token;
    if (current) {
      res.cookie(CART_COOKIE, current, { ...COOKIE_OPTIONS, maxAge: CART_TTL_SECONDS * 1000 });
    }
    return result.cart;
  }
}
