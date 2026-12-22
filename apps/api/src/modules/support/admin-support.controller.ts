import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  Patch,
  Post,
  Put,
  Query,
} from '@nestjs/common';
import { ApiNotFoundResponse, ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';
import {
  AdminMessageWrite,
  AdminQuestion,
  AdminQuestionListQuery,
  AdminQuestionPage,
  AdminTicket,
  AdminTicketListQuery,
  AdminTicketPage,
  AdminTicketUpdate,
  FaqEntry,
  FaqList,
  FaqWrite,
  QuestionModeration,
  SupportAssigneeList,
  SupportSettings,
  type AdminMessageData,
} from '@storeforge/contracts';
import { z } from 'zod';
import {
  CurrentTenant,
  RequirePermission,
  type TenantContextOf,
} from '../../platform/auth/index.js';
import { AdminTicketsService } from './admin-tickets.service.js';
import { SupportContentService } from './content.service.js';

const Id = z.uuid();

@ApiTags('support')
@Controller('admin/support')
export class AdminSupportController {
  constructor(
    private readonly tickets: AdminTicketsService,
    private readonly content: SupportContentService,
  ) {}

  @Get('tickets')
  @RequirePermission('support:handle')
  @ApiOperation({ summary: 'Tickets and chats, newest activity first' })
  @ApiResponse({ status: 200, description: 'A page of tickets', standardSchema: AdminTicketPage })
  list(
    @CurrentTenant() tenant: TenantContextOf,
    @Query({ schema: AdminTicketListQuery }) query: AdminTicketListQuery,
  ) {
    return this.tickets.list(tenant, query);
  }

  @Get('tickets/:id')
  @RequirePermission('support:handle')
  @ApiOperation({ summary: 'A ticket with its thread, internal notes included' })
  @ApiResponse({ status: 200, description: 'The ticket', standardSchema: AdminTicket })
  @ApiNotFoundResponse({ description: 'No such ticket in this store' })
  get(@CurrentTenant() tenant: TenantContextOf, @Param('id', { schema: Id }) id: string) {
    return this.tickets.get(tenant, id);
  }

  @Post('tickets/:id/messages')
  @HttpCode(200)
  @RequirePermission('support:handle')
  @ApiOperation({ summary: 'Reply to the shopper, or add an internal note' })
  @ApiResponse({ status: 200, description: 'The ticket', standardSchema: AdminTicket })
  @ApiNotFoundResponse({ description: 'No such ticket in this store' })
  write(
    @CurrentTenant() tenant: TenantContextOf,
    @Param('id', { schema: Id }) id: string,
    @Body({ schema: AdminMessageWrite }) body: AdminMessageData,
  ) {
    return this.tickets.write(tenant, id, body);
  }

  @Patch('tickets/:id')
  @RequirePermission('support:handle')
  @ApiOperation({ summary: 'Status, priority, assignee or linked order' })
  @ApiResponse({ status: 200, description: 'The ticket', standardSchema: AdminTicket })
  @ApiNotFoundResponse({ description: 'No such ticket in this store' })
  update(
    @CurrentTenant() tenant: TenantContextOf,
    @Param('id', { schema: Id }) id: string,
    @Body({ schema: AdminTicketUpdate }) body: AdminTicketUpdate,
  ) {
    return this.tickets.update(tenant, id, body);
  }

  @Get('assignees')
  @RequirePermission('support:handle')
  @ApiOperation({ summary: 'Staff a ticket can be assigned to' })
  @ApiResponse({ status: 200, description: 'Staff', standardSchema: SupportAssigneeList })
  assignees(@CurrentTenant() tenant: TenantContextOf) {
    return this.tickets.assignees(tenant);
  }

  @Get('settings')
  @RequirePermission('support:handle')
  @ApiOperation({ summary: 'Whether live chat is on' })
  @ApiResponse({ status: 200, description: 'Settings', standardSchema: SupportSettings })
  settings(@CurrentTenant() tenant: TenantContextOf) {
    return this.tickets.settings(tenant);
  }

  @Put('settings')
  @RequirePermission('settings:manage')
  @ApiOperation({ summary: 'Switches live chat on or off' })
  @ApiResponse({ status: 200, description: 'Settings', standardSchema: SupportSettings })
  saveSettings(
    @CurrentTenant() tenant: TenantContextOf,
    @Body({ schema: SupportSettings }) body: SupportSettings,
  ) {
    return this.tickets.saveSettings(tenant, body);
  }

  @Post('presence')
  @HttpCode(204)
  @RequirePermission('support:handle')
  @ApiOperation({ summary: 'Heartbeat: this staff member is taking chats (send every 20 s)' })
  online(@CurrentTenant() tenant: TenantContextOf) {
    return this.tickets.online(tenant);
  }

  @Delete('presence')
  @HttpCode(204)
  @RequirePermission('support:handle')
  @ApiOperation({ summary: 'Stop taking chats' })
  offline(@CurrentTenant() tenant: TenantContextOf) {
    return this.tickets.offline(tenant);
  }

  @Get('questions')
  @RequirePermission('support:handle')
  @ApiOperation({ summary: 'Product questions, newest first' })
  @ApiResponse({ status: 200, description: 'A page', standardSchema: AdminQuestionPage })
  questions(
    @CurrentTenant() tenant: TenantContextOf,
    @Query({ schema: AdminQuestionListQuery }) query: AdminQuestionListQuery,
  ) {
    return this.content.listQuestions(tenant, query);
  }

  @Patch('questions/:id')
  @RequirePermission('support:handle')
  @ApiOperation({ summary: 'Answer a question, publish or reject it' })
  @ApiResponse({ status: 200, description: 'The question', standardSchema: AdminQuestion })
  @ApiNotFoundResponse({ description: 'No such question in this store' })
  moderate(
    @CurrentTenant() tenant: TenantContextOf,
    @Param('id', { schema: Id }) id: string,
    @Body({ schema: QuestionModeration }) body: QuestionModeration,
  ) {
    return this.content.moderate(tenant, id, body);
  }

  @Delete('questions/:id')
  @HttpCode(204)
  @RequirePermission('support:handle')
  @ApiOperation({ summary: 'Delete a question' })
  @ApiNotFoundResponse({ description: 'No such question in this store' })
  removeQuestion(
    @CurrentTenant() tenant: TenantContextOf,
    @Param('id', { schema: Id }) id: string,
  ) {
    return this.content.removeQuestion(tenant, id);
  }

  @Get('faq')
  @RequirePermission('support:handle')
  @ApiOperation({ summary: 'The FAQ, hidden entries included' })
  @ApiResponse({ status: 200, description: 'Entries', standardSchema: FaqList })
  faq(@CurrentTenant() tenant: TenantContextOf) {
    return this.content.faq(tenant.tenantId, false);
  }

  @Post('faq')
  @RequirePermission('settings:manage')
  @ApiOperation({ summary: 'Add a FAQ entry' })
  @ApiResponse({ status: 201, description: 'The entry', standardSchema: FaqEntry })
  createFaq(@CurrentTenant() tenant: TenantContextOf, @Body({ schema: FaqWrite }) body: FaqWrite) {
    return this.content.createFaq(tenant, body);
  }

  @Put('faq/:id')
  @RequirePermission('settings:manage')
  @ApiOperation({ summary: 'Rewrite a FAQ entry' })
  @ApiResponse({ status: 200, description: 'The entry', standardSchema: FaqEntry })
  @ApiNotFoundResponse({ description: 'No such entry in this store' })
  updateFaq(
    @CurrentTenant() tenant: TenantContextOf,
    @Param('id', { schema: Id }) id: string,
    @Body({ schema: FaqWrite }) body: FaqWrite,
  ) {
    return this.content.updateFaq(tenant, id, body);
  }

  @Delete('faq/:id')
  @HttpCode(204)
  @RequirePermission('settings:manage')
  @ApiOperation({ summary: 'Delete a FAQ entry' })
  @ApiNotFoundResponse({ description: 'No such entry in this store' })
  removeFaq(@CurrentTenant() tenant: TenantContextOf, @Param('id', { schema: Id }) id: string) {
    return this.content.removeFaq(tenant, id);
  }
}
