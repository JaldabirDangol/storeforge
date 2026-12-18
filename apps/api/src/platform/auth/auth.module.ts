import { Global, Module } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { PROBLEM_CONTENT_TYPE } from '@storeforge/contracts';
import { createDb } from '@storeforge/db';
import { AuthModule as BetterAuthNestModule } from '@thallesp/nestjs-better-auth';
import type { NextFunction, Request, Response } from 'express';
import type pg from 'pg';
import { APP_CONFIG, type AppConfig } from '../config/index.js';
import { PG_POOL } from '../db/index.js';
import { requestIdOf } from '../http/request-id.js';
import { createStaffAuth, type StaffAuth } from './better-auth.js';
import { AUTH_MAILER, UnconfiguredAuthMailer, type AuthMailer } from './mailer.js';
import { StaffAuthGuard } from './staff-auth.guard.js';
import { StaffMeController } from './staff-me.controller.js';
import { StaffStore } from './staff-store.js';
import { STAFF_AUTH, STAFF_STORE } from './tokens.js';

/**
 * Better Auth's handler answers only on the dashboard host, so the staff cookie is never set on
 * a store host (SEC-AUTH-05). Caddy keeps the original Host header. Anything else gets the same
 * 404 as an unknown route.
 */
export function dashboardHostOnly(config: Pick<AppConfig, 'adminHost'>) {
  return (req: Request, res: Response, next: NextFunction): void => {
    // req.hostname honours 'trust proxy' (loopback and private addresses only): the web server's
    // SSR calls reach the api on its internal address and name the dashboard host in
    // X-Forwarded-Host. Caddy overwrites any X-Forwarded-Host a client sends.
    const host = (req.hostname ?? '').toLowerCase();
    if (host === config.adminHost) {
      next();
      return;
    }
    res
      .status(404)
      .type(PROBLEM_CONTENT_TYPE)
      .setHeader('Cache-Control', 'no-store')
      .send(
        JSON.stringify({
          type: 'about:blank',
          title: 'Not Found',
          status: 404,
          code: 'NOT_FOUND',
          requestId: requestIdOf(req),
        }),
      );
  };
}

/** The Better Auth instance, our staff queries and the mailer, for the guard and the hooks. */
@Global()
@Module({
  providers: [
    {
      provide: AUTH_MAILER,
      inject: [APP_CONFIG],
      useFactory: (config: AppConfig): AuthMailer => new UnconfiguredAuthMailer(config.nodeEnv),
    },
    {
      provide: STAFF_STORE,
      inject: [PG_POOL],
      useFactory: (pool: pg.Pool) => new StaffStore(createDb(pool), pool),
    },
    {
      provide: STAFF_AUTH,
      inject: [APP_CONFIG, PG_POOL, STAFF_STORE, AUTH_MAILER],
      useFactory: (config: AppConfig, pool: pg.Pool, store: StaffStore, mailer: AuthMailer) =>
        createStaffAuth({ config, db: createDb(pool), store, mailer }),
    },
  ],
  exports: [AUTH_MAILER, STAFF_STORE, STAFF_AUTH],
})
export class StaffAuthCoreModule {}

/**
 * Staff authentication (docs/security/authentication.md). The community module only mounts
 * Better Auth's handler at /api/v1/auth; its guard, CORS and body parsers are switched off.
 * Our own layer is the global {@link StaffAuthGuard}, the permission map, the rank rules in
 * the Better Auth hooks, and the Origin guard in platform/http.
 */
@Module({
  imports: [
    StaffAuthCoreModule,
    BetterAuthNestModule.forRootAsync({
      inject: [STAFF_AUTH, APP_CONFIG],
      useFactory: (auth: StaffAuth, config: AppConfig) => ({
        auth,
        // No CORS anywhere: every browser call is same-origin (Issue 3).
        disableTrustedOriginsCors: true,
        // configureApp already parses JSON (1 MB, JSON only); Better Auth reads the parsed body.
        bodyParser: { json: { enabled: false }, urlencoded: { enabled: false } },
        middleware: dashboardHostOnly(config),
      }),
      disableGlobalAuthGuard: true,
    }),
  ],
  controllers: [StaffMeController],
  providers: [{ provide: APP_GUARD, useClass: StaffAuthGuard }],
})
export class StaffAuthModule {}
