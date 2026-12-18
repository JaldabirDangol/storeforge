import 'reflect-metadata';
import {
  Body,
  Controller,
  Delete,
  Get,
  type LoggerService,
  Patch,
  Post,
  Put,
  Query,
  type Type,
} from '@nestjs/common';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { Test } from '@nestjs/testing';
import { Money, PageQuery } from '@storeforge/contracts';
import { z } from 'zod';
import { AppModule } from '../../src/app.module.js';
import { Public } from '../../src/platform/auth/index.js';
import type { AppConfig } from '../../src/platform/config/index.js';
import { configureApp } from '../../src/platform/http/index.js';

export const EchoBody = z.object({
  name: z.string().min(1),
  price: Money,
  items: z.array(z.object({ quantity: z.number().int().min(1).max(10) })),
});

export const LooseBody = z.object({ name: z.string(), metadata: z.looseObject({}) });

/** Routes that exist only in tests, to exercise the platform layer. Public: no staff session. */
@Public()
@Controller('__test')
export class PlatformTestController {
  @Post('echo')
  echo(@Body({ schema: EchoBody }) body: z.infer<typeof EchoBody>) {
    return body;
  }

  @Post('loose')
  loose(@Body({ schema: LooseBody }) body: z.infer<typeof LooseBody>) {
    return body;
  }

  @Get('page')
  page(@Query({ schema: PageQuery }) query: PageQuery) {
    return query;
  }

  @Post('plain')
  plain() {
    return { ok: true };
  }

  @Put('plain')
  plainPut() {
    return { ok: true };
  }

  @Patch('plain')
  plainPatch() {
    return { ok: true };
  }

  @Delete('plain')
  plainDelete() {
    return { ok: true };
  }

  @Get('boom')
  boom(): never {
    const err = new Error(
      'relation "secret_customer_table" does not exist: select * from secret_customer_table' +
        " where token = 'tok-in-sql-0006'",
    );
    Object.assign(err, { code: '42P01', detail: 'SQL internals' });
    throw err;
  }
}

/**
 * The real AppModule and the same configureApp as main.ts, plus optional
 * test-only controllers. Initialized, not listening: supertest binds it.
 */
export async function createTestApp(
  config: AppConfig,
  controllers: Type[] = [],
  options: { logger?: LoggerService | false } = {},
): Promise<NestExpressApplication> {
  const moduleRef = await Test.createTestingModule({
    imports: [AppModule.forRoot(config)],
    controllers,
  }).compile();
  const app = moduleRef.createNestApplication<NestExpressApplication>({
    bodyParser: false,
    logger: options.logger ?? false,
  });
  configureApp(app, config);
  await app.init();
  return app;
}
