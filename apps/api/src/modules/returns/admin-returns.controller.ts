import { Body, Controller, Get, HttpCode, Param, Post, Put, Query, Res } from '@nestjs/common';
import {
  ApiConflictResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiResponse,
  ApiTags,
} from '@nestjs/swagger';
import {
  AdminReturn,
  AdminReturnListQuery,
  AdminReturnPage,
  ProductReturnEligibility,
  RefundPaidRequest,
  ReturnDecision,
  ReturnPolicy,
  ReturnReceive,
  ReturnRefundRequest,
  StaffReturnCreate,
} from '@storeforge/contracts';
import type { Response } from 'express';
import { z } from 'zod';
import {
  CurrentTenant,
  RequirePermission,
  type TenantContextOf,
} from '../../platform/auth/index.js';
import { sendImage } from '../../platform/storage/index.js';
import { AdminReturnsService } from './admin-returns.service.js';
import { ShopperReturnsService } from './returns.service.js';
import * as problems from './problems.js';

const Id = z.uuid();
const AssetKey = z.string().regex(/^[0-9a-f]{32}$/);
const FileName = z.string().regex(/^w\d{2,5}\.webp$/);

const ONE = { status: 200, description: 'The return', standardSchema: AdminReturn };
const MISSING = { description: 'No such return in this store' };
const STATE = { description: 'INVALID_RETURN_STATE or PAYMENT_NOT_RECEIVED' };

@ApiTags('returns')
@Controller('admin/returns')
export class AdminReturnsController {
  constructor(
    private readonly returns: AdminReturnsService,
    private readonly filing: ShopperReturnsService,
  ) {}

  @Post()
  @HttpCode(201)
  @RequirePermission('orders:fulfil')
  @ApiOperation({
    summary: 'Files a return for a shopper who asked by phone or at the counter',
    description:
      'The order must be delivered and paid, inside the return window, with nothing waiting for an answer; each line is limited to what is left to return. The refund is capped later, when it is decided.',
  })
  @ApiResponse({
    status: 201,
    description: 'The return, waiting for approval',
    standardSchema: AdminReturn,
  })
  @ApiNotFoundResponse({ description: 'No such order in this store' })
  @ApiConflictResponse({ description: 'RETURN_NOT_ALLOWED: the order cannot be returned now' })
  async create(
    @CurrentTenant() tenant: TenantContextOf,
    @Body({ schema: StaffReturnCreate }) body: StaffReturnCreate,
  ) {
    const { orderId, ...input } = body;
    const id = await this.filing.createForShopper(tenant.tenantId, orderId, tenant.userId, input);
    return this.returns.get(tenant, id);
  }

  @Get()
  @RequirePermission('orders:read')
  @ApiOperation({ summary: 'Returns, newest first' })
  @ApiResponse({ status: 200, description: 'A page of returns', standardSchema: AdminReturnPage })
  list(
    @CurrentTenant() tenant: TenantContextOf,
    @Query({ schema: AdminReturnListQuery }) query: AdminReturnListQuery,
  ) {
    return this.returns.list(tenant, query);
  }

  // The fixed paths come before `:id`.
  @Get('policy')
  @RequirePermission('orders:read')
  @ApiOperation({ summary: 'Whether shoppers can ask for returns, and for how long' })
  @ApiResponse({ status: 200, description: 'The policy', standardSchema: ReturnPolicy })
  policy(@CurrentTenant() tenant: TenantContextOf) {
    return this.returns.policy(tenant);
  }

  @Put('policy')
  @RequirePermission('settings:manage')
  @ApiOperation({ summary: 'Turn returns on or off and set the window' })
  @ApiResponse({ status: 200, description: 'The policy', standardSchema: ReturnPolicy })
  setPolicy(
    @CurrentTenant() tenant: TenantContextOf,
    @Body({ schema: ReturnPolicy }) body: ReturnPolicy,
  ) {
    return this.returns.setPolicy(tenant, body);
  }

  @Get('products/:productId')
  @RequirePermission('products:read')
  @ApiOperation({ summary: 'Whether a product can be returned' })
  @ApiResponse({
    status: 200,
    description: 'Eligibility',
    standardSchema: ProductReturnEligibility,
  })
  @ApiNotFoundResponse({ description: 'No such product in this store' })
  eligibility(
    @CurrentTenant() tenant: TenantContextOf,
    @Param('productId', { schema: Id }) productId: string,
  ) {
    return this.returns.eligibility(tenant, productId);
  }

  @Put('products/:productId')
  @RequirePermission('products:write')
  @ApiOperation({ summary: 'Allow or refuse returns of a product, for orders placed from now on' })
  @ApiResponse({
    status: 200,
    description: 'Eligibility',
    standardSchema: ProductReturnEligibility,
  })
  @ApiNotFoundResponse({ description: 'No such product in this store' })
  setEligibility(
    @CurrentTenant() tenant: TenantContextOf,
    @Param('productId', { schema: Id }) productId: string,
    @Body({ schema: ProductReturnEligibility }) body: ProductReturnEligibility,
  ) {
    return this.returns.setEligibility(tenant, productId, body);
  }

  @Get('photos/:assetKey/:file')
  @RequirePermission('orders:read')
  @ApiOperation({ summary: 'A photo attached to a return' })
  @ApiOkResponse({
    description: 'The photo',
    content: { 'image/webp': { schema: { type: 'string', format: 'binary' } } },
  })
  @ApiNotFoundResponse({ description: 'No such photo in this store' })
  async photo(
    @CurrentTenant() tenant: TenantContextOf,
    @Param('assetKey', { schema: AssetKey }) assetKey: string,
    @Param('file', { schema: FileName }) file: string,
    @Res() res: Response,
  ): Promise<void> {
    const stored = await this.returns.photo(tenant.tenantId, assetKey, file);
    if (!stored) throw problems.photoNotFound();
    await sendImage(res, stored, 'image/webp', 'private, max-age=3600');
  }

  @Get(':id')
  @RequirePermission('orders:read')
  @ApiOperation({ summary: 'One return' })
  @ApiResponse(ONE)
  @ApiNotFoundResponse(MISSING)
  get(@CurrentTenant() tenant: TenantContextOf, @Param('id', { schema: Id }) id: string) {
    return this.returns.get(tenant, id);
  }

  @Post(':id/approve')
  @HttpCode(200)
  @RequirePermission('orders:fulfil')
  @ApiOperation({ summary: 'Approves a requested return' })
  @ApiResponse(ONE)
  @ApiNotFoundResponse(MISSING)
  @ApiConflictResponse(STATE)
  approve(
    @CurrentTenant() tenant: TenantContextOf,
    @Param('id', { schema: Id }) id: string,
    @Body({ schema: ReturnDecision }) body: ReturnDecision,
  ) {
    return this.returns.approve(tenant, id, body);
  }

  @Post(':id/reject')
  @HttpCode(200)
  @RequirePermission('orders:fulfil')
  @ApiOperation({ summary: 'Declines a requested return' })
  @ApiResponse(ONE)
  @ApiNotFoundResponse(MISSING)
  @ApiConflictResponse(STATE)
  reject(
    @CurrentTenant() tenant: TenantContextOf,
    @Param('id', { schema: Id }) id: string,
    @Body({ schema: ReturnDecision }) body: ReturnDecision,
  ) {
    return this.returns.reject(tenant, id, body);
  }

  @Post(':id/cancel')
  @HttpCode(200)
  @RequirePermission('orders:fulfil')
  @ApiOperation({ summary: 'Closes an approved return whose items never arrived' })
  @ApiResponse(ONE)
  @ApiNotFoundResponse(MISSING)
  @ApiConflictResponse(STATE)
  cancel(
    @CurrentTenant() tenant: TenantContextOf,
    @Param('id', { schema: Id }) id: string,
    @Body({ schema: ReturnDecision }) body: ReturnDecision,
  ) {
    return this.returns.cancel(tenant, id, body);
  }

  @Post(':id/receive')
  @HttpCode(200)
  @RequirePermission('orders:fulfil')
  @ApiOperation({ summary: 'Records the items received: each restocked or written off' })
  @ApiResponse(ONE)
  @ApiNotFoundResponse(MISSING)
  @ApiConflictResponse(STATE)
  receive(
    @CurrentTenant() tenant: TenantContextOf,
    @Param('id', { schema: Id }) id: string,
    @Body({ schema: ReturnReceive }) body: ReturnReceive,
  ) {
    return this.returns.receive(tenant, id, body);
  }

  @Post(':id/refund')
  @HttpCode(200)
  @RequirePermission('orders:refund')
  @ApiOperation({ summary: 'Sets the refund of a received return (0 for none) and finishes it' })
  @ApiResponse(ONE)
  @ApiNotFoundResponse(MISSING)
  @ApiConflictResponse(STATE)
  refund(
    @CurrentTenant() tenant: TenantContextOf,
    @Param('id', { schema: Id }) id: string,
    @Body({ schema: ReturnRefundRequest }) body: ReturnRefundRequest,
  ) {
    return this.returns.refund(tenant, id, body);
  }

  @Post(':id/refund/paid')
  @HttpCode(200)
  @RequirePermission('orders:refund')
  @ApiOperation({ summary: 'Records that the refund was sent back' })
  @ApiResponse(ONE)
  @ApiNotFoundResponse(MISSING)
  @ApiConflictResponse(STATE)
  payRefund(
    @CurrentTenant() tenant: TenantContextOf,
    @Param('id', { schema: Id }) id: string,
    @Body({ schema: RefundPaidRequest }) body: RefundPaidRequest,
  ) {
    return this.returns.payRefund(tenant, id, body.reference);
  }
}
