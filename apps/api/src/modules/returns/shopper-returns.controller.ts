import {
  Body,
  Controller,
  Get,
  Header,
  Headers,
  HttpCode,
  Param,
  Post,
  Req,
  Res,
  UploadedFile,
  applyDecorators,
} from '@nestjs/common';
import {
  ApiBody,
  ApiConflictResponse,
  ApiConsumes,
  ApiNotFoundResponse,
  ApiOperation,
  ApiResponse,
  ApiTags,
} from '@nestjs/swagger';
import { ORDER_TOKEN_HEADER, ReturnCreate, StoreOrderReturns } from '@storeforge/contracts';
import type { Request, Response } from 'express';
import { z } from 'zod';
import { Public } from '../../platform/auth/index.js';
import { RateLimitService, type RateLimitRule } from '../../platform/rate-limit/index.js';
import { ImageUpload, PHOTO_UPLOAD_BODY } from '../../platform/storage/index.js';
import { CurrentStore, StoreRoute, type StoreContext } from '../../platform/tenancy/index.js';
import { CurrentShopper, ShopperRoute, type Shopper } from '../customers/index.js';
import * as problems from './problems.js';
import { ShopperReturnsService, type ReturnAccess } from './returns.service.js';

export const RETURN_VIEW_LIMIT: RateLimitRule = {
  name: 'store-return-view',
  max: 60,
  windowSeconds: 60,
};
/** Requests, cancellations and photos together. */
export const RETURN_WRITE_LIMIT: RateLimitRule = {
  name: 'store-return-write',
  max: 30,
  windowSeconds: 600,
};

const Id = z.uuid();

const Answers = (status: number) =>
  applyDecorators(
    HttpCode(status),
    Header('Cache-Control', 'no-store'),
    ApiResponse({
      status,
      description: 'What can be returned, and the returns so far',
      standardSchema: StoreOrderReturns,
    }),
    ApiNotFoundResponse({ description: 'No such order or return for this shopper' }),
    ApiConflictResponse({
      description: 'RETURN_NOT_ALLOWED, INVALID_RETURN_STATE or PHOTO_LIMIT_REACHED',
    }),
  );
const Photo = () =>
  applyDecorators(ImageUpload(), ApiConsumes('multipart/form-data'), ApiBody(PHOTO_UPLOAD_BODY));

function limit(
  limits: RateLimitService,
  rule: RateLimitRule,
  tenantId: string,
  req: Request,
  res: Response,
): Promise<void> {
  return limits.consume(rule, `${tenantId}|${req.ip ?? ''}`, (seconds) =>
    res.setHeader('Retry-After', seconds),
  );
}

/** Returns of the signed-in shopper's orders. */
@ApiTags('store')
@ShopperRoute()
@Controller('store/me/orders/:orderId/returns')
export class AccountReturnsController {
  constructor(
    private readonly returns: ShopperReturnsService,
    private readonly limits: RateLimitService,
  ) {}

  @Get()
  @Answers(200)
  @ApiOperation({ summary: 'Returns of one of the shopper’s orders' })
  view(@CurrentShopper() shopper: Shopper, @Param('orderId', { schema: Id }) orderId: string) {
    return this.returns.view(access(shopper, orderId));
  }

  @Post()
  @Answers(201)
  @ApiOperation({ summary: 'Ask to return items of a delivered order' })
  async create(
    @CurrentShopper() shopper: Shopper,
    @Param('orderId', { schema: Id }) orderId: string,
    @Body({ schema: ReturnCreate }) body: ReturnCreate,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ) {
    await limit(this.limits, RETURN_WRITE_LIMIT, shopper.tenantId, req, res);
    return this.returns.create(access(shopper, orderId), body);
  }

  @Post(':returnId/cancel')
  @Answers(200)
  @ApiOperation({ summary: 'Withdraw a return the store has not received' })
  async cancel(
    @CurrentShopper() shopper: Shopper,
    @Param('orderId', { schema: Id }) orderId: string,
    @Param('returnId', { schema: Id }) returnId: string,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ) {
    await limit(this.limits, RETURN_WRITE_LIMIT, shopper.tenantId, req, res);
    return this.returns.cancel(access(shopper, orderId), returnId);
  }

  @Post(':returnId/photos')
  @Answers(201)
  @Photo()
  @ApiOperation({ summary: 'Attach a photo (multipart `file`) to a return not yet answered' })
  async photo(
    @CurrentShopper() shopper: Shopper,
    @Param('orderId', { schema: Id }) orderId: string,
    @Param('returnId', { schema: Id }) returnId: string,
    @UploadedFile() file: Express.Multer.File | undefined,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ) {
    await limit(this.limits, RETURN_WRITE_LIMIT, shopper.tenantId, req, res);
    if (!file) throw problems.noFile();
    return this.returns.addPhoto(access(shopper, orderId), returnId, file.buffer);
  }
}

const access = (shopper: Shopper, orderId: string): ReturnAccess => ({
  tenantId: shopper.tenantId,
  customerId: shopper.customerId,
  orderId,
});

const guest = (store: StoreContext, orderId: string, token: string | undefined): ReturnAccess => ({
  tenantId: store.tenantId,
  orderId,
  token: token ?? '',
});

/** The same for a guest, who holds the order's link token. */
@ApiTags('store')
@Public()
@StoreRoute()
@Controller('store/orders/:orderId/returns')
export class GuestReturnsController {
  constructor(
    private readonly returns: ShopperReturnsService,
    private readonly limits: RateLimitService,
  ) {}

  @Get()
  @Answers(200)
  @ApiOperation({ summary: `Returns of an order, opened with ${ORDER_TOKEN_HEADER}` })
  async view(
    @CurrentStore() store: StoreContext,
    @Param('orderId', { schema: Id }) orderId: string,
    @Headers(ORDER_TOKEN_HEADER) token: string | undefined,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ) {
    await limit(this.limits, RETURN_VIEW_LIMIT, store.tenantId, req, res);
    return this.returns.view(guest(store, orderId, token));
  }

  @Post()
  @Answers(201)
  @ApiOperation({ summary: 'Ask to return items, with the order link token' })
  async create(
    @CurrentStore() store: StoreContext,
    @Param('orderId', { schema: Id }) orderId: string,
    @Headers(ORDER_TOKEN_HEADER) token: string | undefined,
    @Body({ schema: ReturnCreate }) body: ReturnCreate,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ) {
    await limit(this.limits, RETURN_WRITE_LIMIT, store.tenantId, req, res);
    return this.returns.create(guest(store, orderId, token), body);
  }

  @Post(':returnId/cancel')
  @Answers(200)
  @ApiOperation({ summary: 'Withdraw a return, with the order link token' })
  async cancel(
    @CurrentStore() store: StoreContext,
    @Param('orderId', { schema: Id }) orderId: string,
    @Param('returnId', { schema: Id }) returnId: string,
    @Headers(ORDER_TOKEN_HEADER) token: string | undefined,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ) {
    await limit(this.limits, RETURN_WRITE_LIMIT, store.tenantId, req, res);
    return this.returns.cancel(guest(store, orderId, token), returnId);
  }

  @Post(':returnId/photos')
  @Answers(201)
  @Photo()
  @ApiOperation({ summary: 'Attach a photo, with the order link token' })
  async photo(
    @CurrentStore() store: StoreContext,
    @Param('orderId', { schema: Id }) orderId: string,
    @Param('returnId', { schema: Id }) returnId: string,
    @Headers(ORDER_TOKEN_HEADER) token: string | undefined,
    @UploadedFile() file: Express.Multer.File | undefined,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ) {
    await limit(this.limits, RETURN_WRITE_LIMIT, store.tenantId, req, res);
    if (!file) throw problems.noFile();
    return this.returns.addPhoto(guest(store, orderId, token), returnId, file.buffer);
  }
}
