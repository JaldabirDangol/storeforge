import { Module } from '@nestjs/common';
import { APP_INTERCEPTOR } from '@nestjs/core';
import { CLOCK, systemClock } from './clock.js';
import { IdempotencyInterceptor } from './idempotency.interceptor.js';
import { IdempotencyService } from './idempotency.service.js';

/** Registers the global interceptor that serves `@Idempotent()` routes. */
@Module({
  providers: [
    { provide: CLOCK, useValue: systemClock },
    IdempotencyService,
    { provide: APP_INTERCEPTOR, useClass: IdempotencyInterceptor },
  ],
  exports: [IdempotencyService, CLOCK],
})
export class IdempotencyModule {}
