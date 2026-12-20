import { Controller, Get, Param, Query, Req, Res } from '@nestjs/common';
import { ApiOperation, ApiResponse, ApiTags, ApiTooManyRequestsResponse } from '@nestjs/swagger';
import {
  RecommendationListQuery,
  RecommendationStrategy,
  Recommendations,
  RecommendationsQuery,
} from '@storeforge/contracts';
import type { Request, Response } from 'express';
import { Public } from '../../platform/auth/index.js';
import { RateLimitService, type RateLimitRule } from '../../platform/rate-limit/index.js';
import { CurrentStore, StoreRoute, type StoreContext } from '../../platform/tenancy/index.js';
import { ActivityService, RecommendationsService, type Picked } from '../recommendations/index.js';
import { StorePagesService } from './pages.service.js';

/** Per client address and store. Generous: mobile carriers share addresses. */
export const RECOMMENDATIONS_LIMIT: RateLimitRule = {
  name: 'store-recommendations',
  max: 300,
  windowSeconds: 60,
};

/** Product suggestions. They follow the shopper's own cookie; nobody can ask for another's. */
@ApiTags('store')
@Public()
@StoreRoute()
@Controller('store/recommendations')
export class StoreRecommendationsController {
  constructor(
    private readonly recommendations: RecommendationsService,
    private readonly activity: ActivityService,
    private readonly pages: StorePagesService,
    private readonly limits: RateLimitService,
  ) {}

  @Get()
  @ApiOperation({ summary: 'The suggestion lists for one place in the store, without repeats' })
  @ApiResponse({ status: 200, description: 'The lists', standardSchema: Recommendations })
  @ApiTooManyRequestsResponse({ description: 'Too many requests from this address' })
  async forPlacement(
    @CurrentStore() store: StoreContext,
    @Query({ schema: RecommendationsQuery }) query: RecommendationsQuery,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ): Promise<Recommendations> {
    const visitor = await this.visitor(store, req, res);
    const { placement, product } = query;
    const picked = await this.recommendations.forPlacement(
      store.tenantId,
      visitor,
      placement,
      product,
    );
    return this.withCards(store, picked);
  }

  @Get(':strategy')
  @ApiOperation({ summary: 'One list by how it is made, such as trending, similar or recent' })
  @ApiResponse({ status: 200, description: 'The list', standardSchema: Recommendations })
  @ApiTooManyRequestsResponse({ description: 'Too many requests from this address' })
  async one(
    @CurrentStore() store: StoreContext,
    @Param('strategy', { schema: RecommendationStrategy }) strategy: RecommendationStrategy,
    @Query({ schema: RecommendationListQuery }) { product, limit }: RecommendationListQuery,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ): Promise<Recommendations> {
    const visitor = await this.visitor(store, req, res);
    const picked = await this.recommendations.one(
      store.tenantId,
      visitor,
      strategy,
      product,
      limit,
    );
    return this.withCards(store, picked);
  }

  private async visitor(store: StoreContext, req: Request, res: Response) {
    // One shopper's lists must never be served to another.
    res.setHeader('Cache-Control', 'private, no-store');
    await this.limits.consume(
      RECOMMENDATIONS_LIMIT,
      `${store.tenantId}|${req.ip ?? ''}`,
      (seconds) => res.setHeader('Retry-After', seconds),
    );
    return this.activity.visitorOf(store.tenantId, req);
  }

  private async withCards(store: StoreContext, picked: Picked): Promise<Recommendations> {
    const cards = await this.pages.cardsOf(
      store.tenantId,
      picked.sections.flatMap((s) => s.productIds),
    );
    return Recommendations.parse({
      personalised: picked.personalised,
      sections: picked.sections
        .map(({ strategy, title, productIds }) => ({
          strategy,
          title,
          products: productIds.flatMap((id) => cards.get(id) ?? []),
        }))
        .filter((s) => s.products.length > 0),
    });
  }
}
