import { Body, Controller, Delete, Get, HttpCode, Post, Put, Req, Res } from '@nestjs/common';
import {
  ApiNoContentResponse,
  ApiOperation,
  ApiResponse,
  ApiTags,
  ApiTooManyRequestsResponse,
} from '@nestjs/swagger';
import { ActivityBatch, ActivityState, ActivityStateUpdate } from '@storeforge/contracts';
import type { Request, Response } from 'express';
import { Public } from '../../platform/auth/index.js';
import { RateLimitService, type RateLimitRule } from '../../platform/rate-limit/index.js';
import { CurrentStore, StoreRoute, type StoreContext } from '../../platform/tenancy/index.js';
import { ACTIVITY_COOKIE, ActivityService, PROFILE_COOKIE } from './activity.service.js';
import { RECOMMENDATION_CONFIG } from './config.js';

/** Batches per client address and store. Generous: mobile carriers share addresses. */
export const ACTIVITY_LIMIT: RateLimitRule = {
  name: 'store-activity',
  max: 240,
  windowSeconds: 60,
};
/** New profiles per client address and store: what bounds database growth. */
export const ACTIVITY_CREATE_LIMIT: RateLimitRule = {
  name: 'store-activity-create',
  max: 120,
  windowSeconds: 3600,
};

const COOKIE = { httpOnly: true, secure: true, sameSite: 'lax', path: '/' } as const;
const DAY_MS = 24 * 60 * 60 * 1000;

/** What a shopper does in the store, and their say over whether it is used. */
@ApiTags('store')
@Public()
@StoreRoute()
@Controller('store/activity')
export class ActivityController {
  constructor(
    private readonly activity: ActivityService,
    private readonly limits: RateLimitService,
  ) {}

  @Post()
  @HttpCode(204)
  @ApiOperation({
    summary: 'Records what the shopper did. Safe to send again; does nothing when turned off',
  })
  @ApiNoContentResponse({ description: 'Recorded, or not wanted' })
  @ApiTooManyRequestsResponse({ description: 'Too many requests from this address' })
  async record(
    @CurrentStore() store: StoreContext,
    @Body({ schema: ActivityBatch }) body: ActivityBatch,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ): Promise<void> {
    res.setHeader('Cache-Control', 'no-store');
    const subject = `${store.tenantId}|${req.ip ?? ''}`;
    const retryAfter = (seconds: string) => res.setHeader('Retry-After', seconds);
    await this.limits.consume(ACTIVITY_LIMIT, subject, retryAfter);
    const visitor = await this.activity.visitorOf(store.tenantId, req);
    if (visitor.off) return;
    if (!(await this.activity.profileOf(store.tenantId, visitor))) {
      await this.limits.consume(ACTIVITY_CREATE_LIMIT, subject, retryAfter);
    }
    const token = await this.activity.record(store.tenantId, visitor, body);
    if (token) {
      const maxAge = RECOMMENDATION_CONFIG.retention.profileDays * DAY_MS;
      res.cookie(PROFILE_COOKIE, token, { ...COOKIE, maxAge });
    }
  }

  @Get()
  @ApiOperation({ summary: 'Whether suggestions use this shopper’s activity' })
  @ApiResponse({ status: 200, description: 'The choice', standardSchema: ActivityState })
  async state(
    @CurrentStore() store: StoreContext,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ): Promise<ActivityState> {
    res.setHeader('Cache-Control', 'no-store');
    const visitor = await this.activity.visitorOf(store.tenantId, req);
    return {
      personalised: visitor.off === null,
      offBecause: visitor.off,
      hasHistory: (await this.activity.profileOf(store.tenantId, visitor)) !== null,
    };
  }

  @Put()
  @HttpCode(204)
  @ApiOperation({ summary: 'Turns personal suggestions on, or off and forgets the activity' })
  @ApiNoContentResponse({ description: 'Saved in this browser' })
  async choose(
    @CurrentStore() store: StoreContext,
    @Body({ schema: ActivityStateUpdate }) { personalised }: ActivityStateUpdate,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ): Promise<void> {
    res.setHeader('Cache-Control', 'no-store');
    if (personalised) {
      res.clearCookie(ACTIVITY_COOKIE, COOKIE);
      return;
    }
    await this.forgetAll(store, req, res);
    res.cookie(ACTIVITY_COOKIE, 'off', { ...COOKIE, maxAge: 365 * DAY_MS });
  }

  @Delete()
  @HttpCode(204)
  @ApiOperation({ summary: 'Forgets everything kept about this shopper’s activity' })
  @ApiNoContentResponse({ description: 'Forgotten' })
  async clear(
    @CurrentStore() store: StoreContext,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ): Promise<void> {
    res.setHeader('Cache-Control', 'no-store');
    await this.forgetAll(store, req, res);
  }

  private async forgetAll(store: StoreContext, req: Request, res: Response): Promise<void> {
    const visitor = await this.activity.visitorOf(store.tenantId, req);
    await this.activity.forget(store.tenantId, visitor);
    res.clearCookie(PROFILE_COOKIE, COOKIE);
  }
}
