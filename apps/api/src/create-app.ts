import { type LogLevel, type LoggerService } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { AppModule } from './app.module.js';
import type { AppConfig } from './platform/config/index.js';
import { configureApp } from './platform/http/index.js';
import { JsonLogger } from './platform/logging/index.js';
import { captureLogEntry, initMonitoring } from './platform/monitoring/index.js';

export interface CreateAppOptions {
  /** Defaults to one redacted JSON line per entry on stdout ({@link JsonLogger}). */
  logger?: false | LogLevel[] | LoggerService;
}

/** Creates and configures the HTTP app without listening. */
export async function createApp(
  config: AppConfig,
  options: CreateAppOptions = {},
): Promise<NestExpressApplication> {
  initMonitoring(config.monitoring, 'api');
  const app = await NestFactory.create<NestExpressApplication>(AppModule.forRoot(config), {
    bodyParser: false,
    logger: options.logger ?? new JsonLogger({ report: captureLogEntry }),
  });
  configureApp(app, config);
  return app;
}
