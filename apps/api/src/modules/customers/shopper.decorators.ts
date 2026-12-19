import {
  type CanActivate,
  type ExecutionContext,
  Injectable,
  UseGuards,
  applyDecorators,
  createParamDecorator,
} from '@nestjs/common';
import { ApiUnauthorizedResponse } from '@nestjs/swagger';
import { Public } from '../../platform/auth/index.js';
import { ProblemException } from '../../platform/http/index.js';
import { StoreRoute, type StoreRequest } from '../../platform/tenancy/index.js';
import { ShopperSessions, type Shopper } from './shopper-sessions.service.js';

export interface ShopperRequest extends StoreRequest {
  shopper?: Shopper;
}

/** 401 without a live session of this store. Runs after the store guard. */
@Injectable()
export class ShopperSessionGuard implements CanActivate {
  constructor(private readonly sessions: ShopperSessions) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const req = context.switchToHttp().getRequest<ShopperRequest>();
    const shopper = req.store ? await this.sessions.identify(req.store.tenantId, req) : null;
    if (!shopper) {
      throw new ProblemException({
        status: 401,
        code: 'UNAUTHENTICATED',
        title: 'Sign-in required',
        detail: 'This request needs a shopper session.',
      });
    }
    req.shopper = shopper;
    return true;
  }
}

/**
 * A storefront route for signed-in shoppers: no staff session, the store from the host, then a
 * shopper session. The importing module needs `CustomersModule`.
 */
export const ShopperRoute = () =>
  applyDecorators(
    Public(),
    StoreRoute(),
    UseGuards(ShopperSessionGuard),
    ApiUnauthorizedResponse({ description: 'No shopper session at this store' }),
  );

export const CurrentShopper = createParamDecorator(
  (_data: unknown, ctx: ExecutionContext): Shopper => {
    const shopper = ctx.switchToHttp().getRequest<ShopperRequest>().shopper;
    if (!shopper) throw new Error('CurrentShopper used on a route without @ShopperRoute()');
    return shopper;
  },
);
