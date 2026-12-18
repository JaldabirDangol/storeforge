import type { NestExpressApplication } from '@nestjs/platform-express';
import type { AppConfig } from '../config/index.js';
import { accessLogMiddleware } from '../logging/access-log.js';
import { requestContextMiddleware } from './request-context.js';
import { requestIdMiddleware } from './request-id.js';
import { setupOpenApi } from './openapi.js';

export const GLOBAL_PREFIX = 'api/v1';
export const JSON_BODY_LIMIT = '1mb';

/**
 * Express and Nest settings shared by main.ts, the OpenAPI emitter and the
 * tests, so tests exercise the same app that runs in production. The app must
 * be created with `bodyParser: false`; the JSON parser is added here, after the
 * request id middleware.
 */
export function configureApp(app: NestExpressApplication, config: AppConfig): void {
  app.disable('x-powered-by');
  // Caddy runs on the internal Docker network. Trust X-Forwarded-* only from
  // loopback and private addresses, never from the public internet.
  app.set('trust proxy', 'loopback, linklocal, uniquelocal');
  app.use(requestIdMiddleware);
  app.use(accessLogMiddleware);
  // JSON only: no urlencoded or text parsers, so an HTML form cannot post a body.
  app.useBodyParser('json', { limit: JSON_BODY_LIMIT });
  // After the body parser, which would drop an async context entered before it.
  app.use(requestContextMiddleware);
  app.setGlobalPrefix(GLOBAL_PREFIX);
  setupOpenApi(app, config);
}
