import { Module } from '@nestjs/common';
import { APP_FILTER, APP_GUARD, APP_PIPE } from '@nestjs/core';
import { OriginGuard } from './origin.guard.js';
import { ProblemDetailsFilter } from './problem.filter.js';
import { ZodValidationPipe } from './zod-validation.pipe.js';

/** Registers the global problem+json filter, Zod validation pipe and Origin guard. */
@Module({
  providers: [
    { provide: APP_FILTER, useClass: ProblemDetailsFilter },
    { provide: APP_PIPE, useFactory: () => new ZodValidationPipe() },
    { provide: APP_GUARD, useClass: OriginGuard },
  ],
})
export class HttpPlatformModule {}
