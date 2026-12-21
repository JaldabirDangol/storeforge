import {
  type CanActivate,
  type ExecutionContext,
  Inject,
  Injectable,
  Module,
} from '@nestjs/common';
import { PATH_METADATA } from '@nestjs/common/constants';
import { APP_GUARD } from '@nestjs/core';
import type { Response } from 'express';
import type { StaffRequest } from '../auth/decorators.js';
import { APP_CONFIG, type AppConfig } from '../config/index.js';
import { RateLimitService, type RateLimitRule } from './rate-limit.service.js';

/** Product images and logos: one page asks for dozens, so they are counted apart. */
const MEDIA_CONTROLLERS = new Set(['store/media', 'store/logo']);
export const MEDIA_LIMIT_FACTOR = 5;

/**
 * The general limits of the security controls checklist, on top of the stricter ones single
 * routes apply (cart, checkout, sign-in): `/admin` per signed-in staff member, `/store` per client
 * address. Counted in PostgreSQL, so every api instance shares them. Over the limit: 429 with
 * `Retry-After`.
 *
 * Registered after the staff guard, which is what knows who is asking; a request it refuses
 * (401, 403) is never counted here.
 */
@Injectable()
export class ApiRateLimitGuard implements CanActivate {
  constructor(
    @Inject(APP_CONFIG) private readonly config: AppConfig,
    private readonly limits: RateLimitService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    if (context.getType() !== 'http') return true;
    const path = String(Reflect.getMetadata(PATH_METADATA, context.getClass()) ?? '').replace(
      /^\//,
      '',
    );
    const area = path.split('/', 1)[0];
    if (area !== 'admin' && area !== 'store') return true;
    const req = context.switchToHttp().getRequest<StaffRequest>();
    const res = context.switchToHttp().getResponse<Response>();
    const { adminPerMinute, storePerMinute } = this.config.rateLimits;

    let rule: RateLimitRule;
    let subject: string;
    if (area === 'admin') {
      // Every admin route needs a session, so a request without one has already been refused.
      rule = { name: 'api-admin', max: adminPerMinute, windowSeconds: 60 };
      subject = req.staff?.userId ?? req.ip ?? '';
    } else if (MEDIA_CONTROLLERS.has(path)) {
      rule = { name: 'api-media', max: storePerMinute * MEDIA_LIMIT_FACTOR, windowSeconds: 60 };
      subject = req.ip ?? '';
    } else {
      rule = { name: 'api-store', max: storePerMinute, windowSeconds: 60 };
      subject = req.ip ?? '';
    }
    await this.limits.consume(rule, subject, (seconds) => res.setHeader('Retry-After', seconds));
    return true;
  }
}

/** Import after the staff auth module: global guards run in the order they are registered. */
@Module({
  providers: [RateLimitService, { provide: APP_GUARD, useClass: ApiRateLimitGuard }],
})
export class ApiRateLimitModule {}
