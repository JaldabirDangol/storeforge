import {
  Body,
  Controller,
  Get,
  Header,
  Headers,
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
  ApiHeader,
  ApiNotFoundResponse,
  ApiOperation,
  ApiResponse,
  ApiTags,
} from '@nestjs/swagger';
import {
  FaqList,
  QuestionWrite,
  ShopperMessageWrite,
  Slug,
  StoreQuestionList,
  StoreSupportStatus,
  StoreTicket,
  StoreTicketList,
  TICKET_TOKEN_HEADER,
  TicketCreate,
  TicketCreated,
  TicketPollQuery,
  TicketVerify,
  type TicketCreateData,
} from '@storeforge/contracts';
import { uuidv7 } from '@storeforge/db';
import type { Request, Response } from 'express';
import { randomBytes, randomInt } from 'node:crypto';
import { z } from 'zod';
import { Public } from '../../platform/auth/index.js';
import { APP_CONFIG, httpsOrigin, type AppConfig } from '../../platform/config/index.js';
import { RateLimitService, type RateLimitRule } from '../../platform/rate-limit/index.js';
import { CurrentStore, StoreRoute, type StoreContext } from '../../platform/tenancy/index.js';
import { CurrentShopper, ShopperRoute, ShopperSessions, type Shopper } from '../customers/index.js';
import { SupportContentService } from './content.service.js';
import { ShopperTicketsService } from './shopper-tickets.service.js';

const Id = z.uuid();
/** New tickets and chats from one address. */
const TICKET_LIMIT: RateLimitRule = { name: 'support-ticket', max: 5, windowSeconds: 600 };
/** And to one email address, so nobody can be flooded with confirmations. */
const TICKET_EMAIL_LIMIT: RateLimitRule = {
  name: 'support-ticket-email',
  max: 10,
  windowSeconds: 86_400,
};
/** And for one store in all, whatever they come from. */
const TICKET_STORE_LIMIT: RateLimitRule = {
  name: 'support-ticket-store',
  max: 200,
  windowSeconds: 3600,
};
/** Codes and wrong tries on one chat. */
const VERIFY_LIMIT: RateLimitRule = { name: 'support-verify', max: 20, windowSeconds: 900 };
const RESEND_LIMIT: RateLimitRule = { name: 'support-resend', max: 3, windowSeconds: 900 };
const MESSAGE_LIMIT: RateLimitRule = { name: 'support-message', max: 40, windowSeconds: 600 };
const QUESTION_LIMIT: RateLimitRule = { name: 'support-question', max: 10, windowSeconds: 86_400 };

/** Contact form, ticket threads, live chat, questions and FAQ on the storefront. */
@ApiTags('store')
@Public()
@StoreRoute()
@Controller('store/support')
export class StoreSupportController {
  constructor(
    private readonly tickets: ShopperTicketsService,
    private readonly content: SupportContentService,
    private readonly sessions: ShopperSessions,
    private readonly limits: RateLimitService,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
  ) {}

  @Get('status')
  @Header('Cache-Control', 'no-store')
  @ApiOperation({ summary: 'Whether somebody can chat right now' })
  @ApiResponse({ status: 200, description: 'The state', standardSchema: StoreSupportStatus })
  status(@CurrentStore() store: StoreContext): Promise<StoreSupportStatus> {
    return this.tickets.status(store.tenantId);
  }

  @Post('tickets')
  @Header('Cache-Control', 'no-store')
  @ApiOperation({ summary: 'Send the contact form, or start a live chat' })
  @ApiResponse({ status: 201, description: 'The ticket', standardSchema: TicketCreated })
  @ApiConflictResponse({ description: 'CHAT_OFFLINE, TOO_MANY_OPEN_TICKETS' })
  async create(
    @CurrentStore() store: StoreContext,
    @Body({ schema: TicketCreate }) body: TicketCreateData,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ): Promise<TicketCreated> {
    const { tenantId, host } = store;
    const retryAfter = (seconds: string) => res.setHeader('Retry-After', seconds);
    await this.limits.consume(TICKET_LIMIT, `${tenantId}|${req.ip ?? ''}`, retryAfter);
    // The hidden field was filled in: a bot. It is told all went well, and nothing is kept.
    if (body.website) {
      return {
        id: uuidv7(),
        number: randomInt(1, 1000),
        verified: body.channel !== 'chat',
        // As a real guest is answered.
        ...(body.channel === 'chat' ? { token: randomBytes(32).toString('base64url') } : {}),
      };
    }
    const shopper = await this.sessions.identify(tenantId, req);
    const email = shopper?.email ?? body.email?.toLowerCase();
    if (email) await this.limits.consume(TICKET_EMAIL_LIMIT, `${tenantId}|${email}`, retryAfter);
    await this.limits.consume(TICKET_STORE_LIMIT, tenantId, retryAfter);
    return this.tickets.create(
      tenantId,
      body,
      shopper,
      httpsOrigin(host, this.config.publicHttpsPort),
    );
  }

  @Get('tickets/:id')
  @Header('Cache-Control', 'no-store')
  @ApiHeader({ name: TICKET_TOKEN_HEADER, required: false, description: 'From the ticket link' })
  @ApiOperation({ summary: 'A ticket and its messages after `after`; poll this during a chat' })
  @ApiResponse({ status: 200, description: 'The ticket', standardSchema: StoreTicket })
  @ApiNotFoundResponse({ description: 'No such ticket for this link or shopper' })
  async read(
    @CurrentStore() store: StoreContext,
    @Param('id', { schema: Id }) id: string,
    @Query({ schema: TicketPollQuery }) query: TicketPollQuery,
    @Headers(TICKET_TOKEN_HEADER) token: string | undefined,
    @Req() req: Request,
  ): Promise<StoreTicket> {
    const shopper = await this.sessions.identify(store.tenantId, req);
    return this.tickets.read(store.tenantId, id, { token, shopper }, query.after);
  }

  @Post('tickets/:id/messages')
  @HttpCode(200)
  @Header('Cache-Control', 'no-store')
  @ApiHeader({ name: TICKET_TOKEN_HEADER, required: false, description: 'From the ticket link' })
  @ApiOperation({ summary: 'Reply on a ticket' })
  @ApiResponse({ status: 200, description: 'The new messages', standardSchema: StoreTicket })
  @ApiNotFoundResponse({ description: 'No such ticket for this link or shopper' })
  @ApiConflictResponse({ description: 'TICKET_CLOSED' })
  async reply(
    @CurrentStore() store: StoreContext,
    @Param('id', { schema: Id }) id: string,
    @Body({ schema: ShopperMessageWrite }) body: ShopperMessageWrite,
    @Headers(TICKET_TOKEN_HEADER) token: string | undefined,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ): Promise<StoreTicket> {
    await this.limits.consume(MESSAGE_LIMIT, `${store.tenantId}|${req.ip ?? ''}`, (seconds) =>
      res.setHeader('Retry-After', seconds),
    );
    const shopper = await this.sessions.identify(store.tenantId, req);
    return this.tickets.reply(store.tenantId, id, { token, shopper }, body.body);
  }

  @Post('tickets/:id/verify')
  @HttpCode(200)
  @Header('Cache-Control', 'no-store')
  @ApiHeader({ name: TICKET_TOKEN_HEADER, required: true, description: 'From the chat' })
  @ApiOperation({ summary: 'Prove a guest chat’s email address with the mailed code' })
  @ApiResponse({
    status: 200,
    description: 'The ticket, now with staff replies',
    standardSchema: StoreTicket,
  })
  @ApiNotFoundResponse({ description: 'No such ticket for this link or shopper' })
  async verify(
    @CurrentStore() store: StoreContext,
    @Param('id', { schema: Id }) id: string,
    @Body({ schema: TicketVerify }) body: TicketVerify,
    @Headers(TICKET_TOKEN_HEADER) token: string | undefined,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ): Promise<StoreTicket> {
    await this.limits.consume(VERIFY_LIMIT, `${store.tenantId}|${id}`, (seconds) =>
      res.setHeader('Retry-After', seconds),
    );
    const shopper = await this.sessions.identify(store.tenantId, req);
    return this.tickets.verify(store.tenantId, id, { token, shopper }, body.code);
  }

  @Post('tickets/:id/verify/resend')
  @HttpCode(204)
  @ApiHeader({ name: TICKET_TOKEN_HEADER, required: true, description: 'From the chat' })
  @ApiOperation({ summary: 'Mail a new code for a guest chat' })
  @ApiNotFoundResponse({ description: 'No such ticket for this link or shopper' })
  async resend(
    @CurrentStore() store: StoreContext,
    @Param('id', { schema: Id }) id: string,
    @Headers(TICKET_TOKEN_HEADER) token: string | undefined,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ): Promise<void> {
    await this.limits.consume(RESEND_LIMIT, `${store.tenantId}|${id}`, (seconds) =>
      res.setHeader('Retry-After', seconds),
    );
    const shopper = await this.sessions.identify(store.tenantId, req);
    await this.tickets.resendCode(store.tenantId, id, { token, shopper });
  }

  @Get('questions/:slug')
  @ApiOperation({ summary: 'Answered questions about a product' })
  @ApiResponse({ status: 200, description: 'Questions', standardSchema: StoreQuestionList })
  @ApiNotFoundResponse({ description: 'No such published product' })
  questions(
    @CurrentStore() store: StoreContext,
    @Param('slug', { schema: Slug }) slug: string,
  ): Promise<StoreQuestionList> {
    return this.content.questions(store.tenantId, slug);
  }

  @Get('faq')
  @ApiOperation({ summary: 'The published FAQ' })
  @ApiResponse({ status: 200, description: 'Entries', standardSchema: FaqList })
  faq(@CurrentStore() store: StoreContext): Promise<FaqList> {
    return this.content.faq(store.tenantId, true);
  }
}

@ApiTags('store')
@ShopperRoute()
@Controller('store/me')
export class ShopperSupportController {
  constructor(
    private readonly tickets: ShopperTicketsService,
    private readonly content: SupportContentService,
    private readonly limits: RateLimitService,
  ) {}

  @Get('tickets')
  @Header('Cache-Control', 'no-store')
  @ApiOperation({ summary: 'The signed-in shopper’s tickets, newest activity first' })
  @ApiResponse({ status: 200, description: 'Tickets', standardSchema: StoreTicketList })
  mine(@CurrentShopper() shopper: Shopper): Promise<StoreTicketList> {
    return this.tickets.mine(shopper);
  }

  @Post('questions/:slug')
  @HttpCode(204)
  @ApiOperation({ summary: 'Ask about a product; shown once the store answers' })
  @ApiNotFoundResponse({ description: 'No such published product' })
  @ApiConflictResponse({ description: 'TOO_MANY_QUESTIONS' })
  async ask(
    @CurrentShopper() shopper: Shopper,
    @Param('slug', { schema: Slug }) slug: string,
    @Body({ schema: QuestionWrite }) body: QuestionWrite,
    @Res({ passthrough: true }) res: Response,
  ): Promise<void> {
    await this.limits.consume(
      QUESTION_LIMIT,
      `${shopper.tenantId}|${shopper.customerId}`,
      (seconds) => res.setHeader('Retry-After', seconds),
    );
    await this.content.ask(shopper, slug, body);
  }
}
