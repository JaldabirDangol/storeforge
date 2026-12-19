import { Module } from '@nestjs/common';
import { CustomersModule } from '../customers/index.js';
import { AdminReviewsController, ShopperReviewsController } from './reviews.controller.js';
import { ReviewsService } from './reviews.service.js';

/** Product reviews by verified buyers, and their moderation. */
@Module({
  imports: [CustomersModule],
  controllers: [ShopperReviewsController, AdminReviewsController],
  providers: [ReviewsService],
  exports: [ReviewsService],
})
export class ReviewsModule {}
