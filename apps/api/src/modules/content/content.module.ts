import { Module } from '@nestjs/common';
import { ContentService } from './content.service.js';
import { PagesAdminController, StoreContentController } from './pages.controller.js';

/** The shop's own text pages. Other modules use only {@link ContentService}. */
@Module({
  controllers: [PagesAdminController, StoreContentController],
  providers: [ContentService],
  exports: [ContentService],
})
export class ContentModule {}
