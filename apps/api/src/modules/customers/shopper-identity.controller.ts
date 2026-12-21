import { Body, Controller, Delete, Header, HttpCode, Post, Req, Res } from '@nestjs/common';
import {
  ApiConflictResponse,
  ApiForbiddenResponse,
  ApiOperation,
  ApiResponse,
  ApiTags,
  ApiTooManyRequestsResponse,
} from '@nestjs/swagger';
import {
  ShopperCodeRequest,
  ShopperPhoneCodeRequest,
  ShopperPhoneVerifyRequest,
  ShopperProfile,
  ShopperVerifyRequest,
} from '@storeforge/contracts';
import type { Request, Response } from 'express';
import * as problems from './problems.js';
import type { RateResult } from './rate-limits.js';
import { ShopperIdentityService } from './shopper-identity.service.js';
import { CurrentShopper, ShopperRoute } from './shopper.decorators.js';
import type { Shopper } from './shopper-sessions.service.js';

function assertAllowed(res: Response, budget: RateResult): void {
  if (budget.allowed) return;
  res.setHeader('Retry-After', String(budget.retryAfterSeconds));
  throw problems.tooManyTries();
}

/** The ways a signed-in shopper signs in: the phone number and the email address. */
@ApiTags('store')
@ShopperRoute()
@Controller('store/me')
export class ShopperIdentityController {
  constructor(private readonly identity: ShopperIdentityService) {}

  @Post('phone/code')
  @HttpCode(202)
  @ApiOperation({ summary: 'Text a code to the number to be added for signing in' })
  @ApiResponse({ status: 202, description: 'A code is sent if allowed' })
  @ApiForbiddenResponse({ description: 'SIGN_IN_AGAIN: the sign-in is older than 10 minutes' })
  @ApiConflictResponse({ description: 'SMS_NOT_AVAILABLE' })
  @ApiTooManyRequestsResponse({ description: 'Too many code requests' })
  async phoneCode(
    @CurrentShopper() shopper: Shopper,
    @Body({ schema: ShopperPhoneCodeRequest }) body: ShopperPhoneCodeRequest,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ): Promise<void> {
    assertAllowed(res, await this.identity.requestPhoneCode(shopper, body.phone, req.ip ?? ''));
  }

  @Post('phone')
  @HttpCode(200)
  @Header('Cache-Control', 'no-store')
  @ApiOperation({ summary: 'Add or replace the sign-in number with the texted code' })
  @ApiResponse({ status: 200, description: 'The profile', standardSchema: ShopperProfile })
  @ApiResponse({ status: 400, description: 'The code is wrong, used, replaced or expired' })
  @ApiConflictResponse({ description: 'IDENTIFIER_IN_USE, SMS_NOT_AVAILABLE' })
  addPhone(
    @CurrentShopper() shopper: Shopper,
    @Body({ schema: ShopperPhoneVerifyRequest }) body: ShopperPhoneVerifyRequest,
  ): Promise<ShopperProfile> {
    return this.identity.confirmPhone(shopper, body.phone, body.code);
  }

  @Delete('phone')
  @HttpCode(200)
  @ApiOperation({ summary: 'Stop signing in with the phone number' })
  @ApiResponse({ status: 200, description: 'The profile', standardSchema: ShopperProfile })
  @ApiConflictResponse({ description: 'LAST_SIGN_IN_METHOD' })
  removePhone(@CurrentShopper() shopper: Shopper): Promise<ShopperProfile> {
    return this.identity.removePhone(shopper);
  }

  @Post('email/code')
  @HttpCode(202)
  @ApiOperation({ summary: 'Email a code to add an address to a phone account' })
  @ApiResponse({ status: 202, description: 'A code is sent if allowed' })
  @ApiForbiddenResponse({ description: 'SIGN_IN_AGAIN' })
  @ApiConflictResponse({ description: 'EMAIL_ALREADY_SET' })
  async emailCode(
    @CurrentShopper() shopper: Shopper,
    @Body({ schema: ShopperCodeRequest }) body: ShopperCodeRequest,
    @Res({ passthrough: true }) res: Response,
  ): Promise<void> {
    assertAllowed(res, await this.identity.requestEmailCode(shopper, body.email));
  }

  @Post('email')
  @HttpCode(200)
  @Header('Cache-Control', 'no-store')
  @ApiOperation({ summary: 'Add an email address with the emailed code' })
  @ApiResponse({ status: 200, description: 'The profile', standardSchema: ShopperProfile })
  @ApiResponse({ status: 400, description: 'The code is wrong, used, replaced or expired' })
  @ApiConflictResponse({ description: 'IDENTIFIER_IN_USE, EMAIL_ALREADY_SET' })
  addEmail(
    @CurrentShopper() shopper: Shopper,
    @Body({ schema: ShopperVerifyRequest }) body: ShopperVerifyRequest,
    @Req() req: Request,
  ): Promise<ShopperProfile> {
    return this.identity.confirmEmail(shopper, body.email, body.code, req);
  }
}
