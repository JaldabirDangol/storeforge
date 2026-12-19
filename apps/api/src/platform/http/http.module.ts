import { Module } from '@nestjs/common';
import { APP_FILTER, APP_GUARD, APP_PIPE } from '@nestjs/core';
import { HostAudienceGuard } from './host-audience.guard.js';
import { OriginGuard } from './origin.guard.js';
import { ProblemDetailsFilter } from './problem.filter.js';
import { ZodValidationPipe } from './zod-validation.pipe.js';

/** Registers the global problem+json filter, Zod validation pipe, host and Origin guards. */
@Module({
  providers: [
    { provide: APP_FILTER, useClass: ProblemDetailsFilter },
    { provide: APP_PIPE, useFactory: () => new ZodValidationPipe() },
    // Before the Origin and staff guards: a wrong host is a 404 whatever else is wrong.
    { provide: APP_GUARD, useClass: HostAudienceGuard },
    { provide: APP_GUARD, useClass: OriginGuard },
  ],
})
export class HttpPlatformModule {}
