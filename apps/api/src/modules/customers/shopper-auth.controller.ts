import { Body, Controller, Header, HttpCode, Post, Req, Res } from '@nestjs/common';
import {
  ApiHeader,
  ApiOperation,
  ApiResponse,
  ApiTags,
  ApiTooManyRequestsResponse,
} from '@nestjs/swagger';
import {
  ShopperCodeAccepted,
  ShopperCodeRequest,
  ShopperSignInResult,
  ShopperVerifyRequest,
} from '@storeforge/contracts';
import type { Request, Response } from 'express';
import { Public } from '../../platform/auth/index.js';
import { ProblemException } from '../../platform/http/index.js';
import { CurrentStore, StoreRoute, type StoreContext } from '../../platform/tenancy/index.js';
import { SESSION_ABSOLUTE_MS } from './limits.js';
import { sessionCookie } from './request-tokens.js';
import { ShopperAuthService } from './shopper-auth.service.js';
import { ShopperSessions } from './shopper-sessions.service.js';

function tooMany(res: Response, retryAfterSeconds: number): ProblemException {
  res.setHeader('Retry-After', String(retryAfterSeconds));
  return new ProblemException({
    status: 429,
    code: 'RATE_LIMITED',
    title: 'Too Many Requests',
    detail: 'Too many sign-in attempts. Wait before trying again.',
  });
}

@ApiTags('store')
@Public()
@StoreRoute()
@Controller('store/auth')
export class ShopperAuthController {
  constructor(
    private readonly auth: ShopperAuthService,
    private readonly sessions: ShopperSessions,
  ) {}

  @Post('code')
  @HttpCode(202)
  @Header('Cache-Control', 'no-store')
  @ApiOperation({ summary: 'Email a 6-digit sign-in code (same answer for every address)' })
  @ApiResponse({
    status: 202,
    description: 'A code is sent if allowed',
    standardSchema: ShopperCodeAccepted,
  })
  @ApiTooManyRequestsResponse({ description: 'Too many code requests from this address' })
  async code(
    @CurrentStore() store: StoreContext,
    @Body({ schema: ShopperCodeRequest }) body: ShopperCodeRequest,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ): Promise<ShopperCodeAccepted> {
    const perIp = await this.auth.requestCode(store.tenantId, body.email, req.ip ?? '');
    if (!perIp.allowed) throw tooMany(res, perIp.retryAfterSeconds);
    return { status: 'if_valid_code_sent' };
  }

  @Post('verify')
  @HttpCode(200)
  @Header('Cache-Control', 'no-store')
  @ApiOperation({ summary: 'Sign in (or sign up) with the emailed code' })
  @ApiHeader({
    name: 'X-Client',
    required: false,
    description: '`native`: the session token comes back in the body and no cookie is set',
  })
  @ApiResponse({ status: 200, description: 'Signed in', standardSchema: ShopperSignInResult })
  @ApiResponse({ status: 400, description: 'The code is wrong, used, replaced or expired' })
  @ApiTooManyRequestsResponse({ description: 'Too many tries for this address' })
  async verify(
    @CurrentStore() store: StoreContext,
    @Body({ schema: ShopperVerifyRequest }) body: ShopperVerifyRequest,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ): Promise<ShopperSignInResult> {
    const outcome = await this.auth.verify(store.tenantId, body, req);
    if (!outcome.ok) {
      if (outcome.reason === 'too_many_tries') throw tooMany(res, outcome.retryAfterSeconds);
      throw new ProblemException({
        status: 400,
        code: 'INVALID_OR_EXPIRED_CODE',
        title: 'Invalid or expired code',
        detail: 'Ask for a new code and try again.',
      });
    }
    if (req.headers['x-client'] === 'native') {
      return { customer: outcome.customer, token: outcome.token };
    }
    res.setHeader('Set-Cookie', sessionCookie(outcome.token, SESSION_ABSOLUTE_MS / 1000));
    return { customer: outcome.customer };
  }

  @Post('logout')
  @HttpCode(204)
  @Header('Cache-Control', 'no-store')
  @ApiOperation({ summary: 'End the shopper session on the server and clear the cookie' })
  @ApiResponse({ status: 204, description: 'Signed out' })
  async logout(
    @CurrentStore() store: StoreContext,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ): Promise<void> {
    await this.sessions.revoke(store.tenantId, req);
    res.setHeader('Set-Cookie', sessionCookie('', 0));
  }
}
