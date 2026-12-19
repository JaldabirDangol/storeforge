import { Controller, Get, Inject, Req } from '@nestjs/common';
import { ApiExcludeController } from '@nestjs/swagger';
import type { Request } from 'express';
import { Public } from '../auth/decorators.js';
import { APP_CONFIG, type AppConfig } from '../config/index.js';
import { ProblemException } from '../http/problem.exception.js';
import { isInternalCaller } from './internal-caller.js';
import { storeHostOf } from './store-host.js';
import { StoreTenantResolver } from './store-tenant.resolver.js';

/** Outside the global `api/v1` prefix, so no public host forwards it (configure-app.ts). */
export const TLS_ASK_PATH = 'internal/tls/ask';

/**
 * Caddy's on-demand TLS question: `GET /internal/tls/ask?domain=<host>`. It requests a
 * certificate only on a 2xx answer, so this says yes to nothing but a verified `tenant_domain`
 * store host of this install (single mode: `STORE_HOST` only), and answers only callers on the
 * internal hop. Everything else is the same 404 as an unknown route.
 */
@ApiExcludeController()
@Public()
@Controller('internal/tls')
export class TlsAskController {
  constructor(
    @Inject(APP_CONFIG) private readonly config: AppConfig,
    private readonly resolver: StoreTenantResolver,
  ) {}

  @Get('ask')
  async ask(@Req() req: Request): Promise<void> {
    const { domain } = req.query;
    const host =
      isInternalCaller(req) && typeof domain === 'string'
        ? storeHostOf({ hostname: domain }, this.config)
        : null;
    if (!host || !(await this.resolver.resolve(host))) {
      throw new ProblemException({ status: 404, code: 'NOT_FOUND', title: 'Not Found' });
    }
  }
}
