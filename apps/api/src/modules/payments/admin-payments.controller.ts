import { Body, Controller, Get, HttpCode, Param, Post, Put, Query } from '@nestjs/common';
import {
  ApiConflictResponse,
  ApiNotFoundResponse,
  ApiOperation,
  ApiResponse,
  ApiTags,
} from '@nestjs/swagger';
import {
  AdminOrderPayments,
  AdminPaymentAttempt,
  AdminPaymentListQuery,
  AdminPaymentPage,
  PaymentResolveRequest,
  PaymentSettings,
  PaymentSettingsUpdate,
  RefundCreateRequest,
  RefundSendRequest,
} from '@storeforge/contracts';
import { z } from 'zod';
import {
  CurrentTenant,
  RequirePermission,
  type TenantContextOf,
} from '../../platform/auth/index.js';
import { Idempotent } from '../../platform/idempotency/index.js';
import { PaymentsService } from './payments.service.js';
import { RefundService } from './refunds.service.js';

const Id = z.uuid();

@ApiTags('payments')
@Controller('admin')
export class AdminPaymentsController {
  constructor(
    private readonly payments: PaymentsService,
    private readonly refunds: RefundService,
  ) {}

  @Get('payments')
  @RequirePermission('orders:read')
  @ApiOperation({ summary: 'Online payment attempts, newest first' })
  @ApiResponse({ status: 200, description: 'A page of attempts', standardSchema: AdminPaymentPage })
  list(
    @CurrentTenant() tenant: TenantContextOf,
    @Query({ schema: AdminPaymentListQuery }) query: AdminPaymentListQuery,
  ) {
    return this.payments.list(tenant, query);
  }

  @Post('payments/:attemptId/check')
  @HttpCode(200)
  @RequirePermission('payments:confirm')
  @ApiOperation({ summary: 'Asks the provider about one payment attempt now' })
  @ApiResponse({ status: 200, description: 'The attempt', standardSchema: AdminPaymentAttempt })
  @ApiNotFoundResponse({ description: 'No such payment in this store' })
  check(
    @CurrentTenant() tenant: TenantContextOf,
    @Param('attemptId', { schema: Id }) attemptId: string,
  ) {
    return this.payments.checkForStaff(tenant, attemptId);
  }

  @Post('payments/:attemptId/resolve')
  @HttpCode(200)
  @RequirePermission('payments:confirm')
  @ApiOperation({ summary: 'Closes a payment that needed a person, with a note of what was done' })
  @ApiResponse({ status: 200, description: 'The attempt', standardSchema: AdminPaymentAttempt })
  @ApiNotFoundResponse({ description: 'No such payment in this store' })
  @ApiConflictResponse({ description: 'PAYMENT_NOT_IN_REVIEW' })
  resolve(
    @CurrentTenant() tenant: TenantContextOf,
    @Param('attemptId', { schema: Id }) attemptId: string,
    @Body({ schema: PaymentResolveRequest }) body: PaymentResolveRequest,
  ) {
    return this.payments.resolve(tenant, attemptId, body.note);
  }

  @Get('orders/:id/payments')
  @RequirePermission('orders:read')
  @ApiOperation({ summary: "An order's online payment attempts and refunds" })
  @ApiResponse({ status: 200, description: 'Both', standardSchema: AdminOrderPayments })
  @ApiNotFoundResponse({ description: 'No such order in this store' })
  ofOrder(@CurrentTenant() tenant: TenantContextOf, @Param('id', { schema: Id }) id: string) {
    return this.refunds.ofOrder(tenant, id);
  }

  @Post('orders/:id/refunds')
  @RequirePermission('orders:refund')
  @Idempotent()
  @ApiOperation({ summary: 'Records that part or all of what was paid is owed back' })
  @ApiResponse({ status: 201, description: 'The refunds', standardSchema: AdminOrderPayments })
  @ApiNotFoundResponse({ description: 'No such order in this store' })
  create(
    @CurrentTenant() tenant: TenantContextOf,
    @Param('id', { schema: Id }) id: string,
    @Body({ schema: RefundCreateRequest }) body: RefundCreateRequest,
  ) {
    return this.refunds.create(tenant, id, body);
  }

  @Post('orders/:id/refunds/:refundId/send')
  @HttpCode(200)
  @RequirePermission('orders:refund')
  @Idempotent()
  @ApiOperation({ summary: 'Sends a refund through the payment provider (Khalti)' })
  @ApiResponse({ status: 200, description: 'How it went', standardSchema: AdminOrderPayments })
  @ApiNotFoundResponse({ description: 'No such refund in this store' })
  @ApiConflictResponse({ description: 'REFUND_NOT_SENDABLE' })
  send(
    @CurrentTenant() tenant: TenantContextOf,
    @Param('id', { schema: Id }) id: string,
    @Param('refundId', { schema: Id }) refundId: string,
    @Body({ schema: RefundSendRequest }) body: RefundSendRequest,
  ) {
    return this.refunds.send(tenant, id, refundId, body);
  }

  @Get('settings/payments')
  @RequirePermission('settings:manage')
  @ApiOperation({ summary: 'Online payment providers: which are set up and which are offered' })
  @ApiResponse({ status: 200, description: 'The providers', standardSchema: PaymentSettings })
  settings(@CurrentTenant() tenant: TenantContextOf) {
    return this.payments.settings(tenant);
  }

  @Put('settings/payments')
  @RequirePermission('settings:manage')
  @ApiOperation({ summary: 'Chooses the online providers offered at checkout' })
  @ApiResponse({ status: 200, description: 'The providers', standardSchema: PaymentSettings })
  saveSettings(
    @CurrentTenant() tenant: TenantContextOf,
    @Body({ schema: PaymentSettingsUpdate }) body: PaymentSettingsUpdate,
  ) {
    return this.payments.saveSettings(tenant, body);
  }
}
