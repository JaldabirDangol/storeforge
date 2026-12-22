import { Body, Controller, Delete, Header, HttpCode, Put } from '@nestjs/common';
import { ApiNoContentResponse, ApiOperation, ApiTags } from '@nestjs/swagger';
import { PushTokenRegister, PushTokenRemove } from '@storeforge/contracts';
import { PushTokensService } from './push-tokens.service.js';
import { CurrentShopper, ShopperRoute } from './shopper.decorators.js';
import type { Shopper } from './shopper-sessions.service.js';

/**
 * The shopper app's push tokens. The app registers its device after signing in and removes it
 * before signing out; order updates staff make are then pushed to it (when the install has
 * `PUSH_DRIVER` set).
 */
@ApiTags('store')
@ShopperRoute()
@Controller('store/me/push-tokens')
export class ShopperPushController {
  constructor(private readonly tokens: PushTokensService) {}

  @Put()
  @HttpCode(204)
  @Header('Cache-Control', 'no-store')
  @ApiOperation({
    summary: 'Register this device for push notifications (at most 10; the oldest goes first)',
  })
  @ApiNoContentResponse({ description: 'Registered; a token of another account moves here' })
  async register(
    @CurrentShopper() shopper: Shopper,
    @Body({ schema: PushTokenRegister }) body: PushTokenRegister,
  ): Promise<void> {
    await this.tokens.register(shopper, body);
  }

  @Delete()
  @HttpCode(204)
  @Header('Cache-Control', 'no-store')
  @ApiOperation({ summary: 'Stop push notifications to this device (call before signing out)' })
  @ApiNoContentResponse({ description: 'Removed, or was not registered to this shopper' })
  async remove(
    @CurrentShopper() shopper: Shopper,
    @Body({ schema: PushTokenRemove }) body: PushTokenRemove,
  ): Promise<void> {
    await this.tokens.remove(shopper, body.token);
  }
}
