import { Module } from '@nestjs/common';
import { SearchAdminController } from './search.controller.js';
import { SearchService } from './search.service.js';

/** Synonyms and search counts. Other modules use only {@link SearchService}. */
@Module({
  controllers: [SearchAdminController],
  providers: [SearchService],
  exports: [SearchService],
})
export class SearchModule {}
