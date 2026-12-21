import { Module } from '@nestjs/common';
import { RateLimitService } from '../../platform/rate-limit/index.js';
import { CustomersModule } from '../customers/index.js';
import {
  AdminReviewsController,
  ShopperReviewsController,
  StoreReviewPhotosController,
} from './reviews.controller.js';
import { ReviewsService } from './reviews.service.js';

/** Product reviews by verified buyers, and their moderation. */
@Module({
  imports: [CustomersModule],
  controllers: [ShopperReviewsController, AdminReviewsController, StoreReviewPhotosController],
  providers: [ReviewsService, RateLimitService],
  exports: [ReviewsService],
})
export class ReviewsModule {}
