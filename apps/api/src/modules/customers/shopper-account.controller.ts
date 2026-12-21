import {
  Body,
  Controller,
  Delete,
  Get,
  Header,
  HttpCode,
  Param,
  Patch,
  Post,
  Req,
  Res,
} from '@nestjs/common';
import {
  ApiConflictResponse,
  ApiNoContentResponse,
  ApiNotFoundResponse,
  ApiOperation,
  ApiResponse,
  ApiTags,
  ApiTooManyRequestsResponse,
} from '@nestjs/swagger';
import {
  AccountDeletionRequest,
  SavedAddress,
  SavedAddressCreate,
  SavedAddressList,
  SavedAddressUpdate,
  ShopperDeviceList,
  Wishlist,
  WishlistAdd,
} from '@storeforge/contracts';
import type { Request, Response } from 'express';
import { z } from 'zod';
import { AccountDeletionService } from './account-deletion.service.js';
import { AddressesService } from './addresses.service.js';
import * as problems from './problems.js';
import { sessionCookie } from './request-tokens.js';
import { CurrentShopper, ShopperRoute } from './shopper.decorators.js';
import { ShopperSessions, type Shopper } from './shopper-sessions.service.js';
import { WishlistService } from './wishlist.service.js';

const Id = z.uuid();
const Slug = z.string().min(1).max(200);

/** Addresses, wishlist, signed-in devices and account deletion of the signed-in shopper. */
@ApiTags('store')
@ShopperRoute()
@Controller('store/me')
export class ShopperAccountController {
  constructor(
    private readonly addresses: AddressesService,
    private readonly wishlist: WishlistService,
    private readonly sessions: ShopperSessions,
    private readonly deletion: AccountDeletionService,
  ) {}

  @Get('addresses')
  @Header('Cache-Control', 'no-store')
  @ApiOperation({ summary: 'Saved addresses, the default first' })
  @ApiResponse({ status: 200, description: 'The addresses', standardSchema: SavedAddressList })
  list(@CurrentShopper() shopper: Shopper): Promise<SavedAddressList> {
    return this.addresses.list(shopper);
  }

  @Post('addresses')
  @Header('Cache-Control', 'no-store')
  @ApiOperation({ summary: 'Save an address' })
  @ApiResponse({ status: 201, description: 'The address', standardSchema: SavedAddress })
  @ApiConflictResponse({ description: 'ADDRESS_LIMIT' })
  create(
    @CurrentShopper() shopper: Shopper,
    @Body({ schema: SavedAddressCreate }) body: SavedAddressCreate,
  ): Promise<SavedAddress> {
    return this.addresses.create(shopper, body);
  }

  @Patch('addresses/:id')
  @Header('Cache-Control', 'no-store')
  @ApiOperation({ summary: 'Change a saved address, or make it the default' })
  @ApiResponse({ status: 200, description: 'The address', standardSchema: SavedAddress })
  @ApiNotFoundResponse({ description: 'No such address of this shopper' })
  update(
    @CurrentShopper() shopper: Shopper,
    @Param('id', { schema: Id }) id: string,
    @Body({ schema: SavedAddressUpdate }) body: SavedAddressUpdate,
  ): Promise<SavedAddress> {
    return this.addresses.update(shopper, id, body);
  }

  @Delete('addresses/:id')
  @HttpCode(204)
  @ApiOperation({ summary: 'Remove a saved address' })
  @ApiNoContentResponse({ description: 'Removed' })
  @ApiNotFoundResponse({ description: 'No such address of this shopper' })
  remove(
    @CurrentShopper() shopper: Shopper,
    @Param('id', { schema: Id }) id: string,
  ): Promise<void> {
    return this.addresses.remove(shopper, id);
  }

  @Get('wishlist')
  @Header('Cache-Control', 'no-store')
  @ApiOperation({ summary: 'The account wishlist, newest first' })
  @ApiResponse({ status: 200, description: 'Product slugs', standardSchema: Wishlist })
  saved(@CurrentShopper() shopper: Shopper): Promise<Wishlist> {
    return this.wishlist.get(shopper);
  }

  @Post('wishlist')
  @HttpCode(200)
  @Header('Cache-Control', 'no-store')
  @ApiOperation({ summary: 'Add products, or merge the list a browser kept' })
  @ApiResponse({ status: 200, description: 'The list now', standardSchema: Wishlist })
  save(
    @CurrentShopper() shopper: Shopper,
    @Body({ schema: WishlistAdd }) body: WishlistAdd,
  ): Promise<Wishlist> {
    return this.wishlist.add(shopper, body.slugs);
  }

  @Delete('wishlist/:slug')
  @HttpCode(204)
  @ApiOperation({ summary: 'Take a product off the wishlist' })
  @ApiNoContentResponse({ description: 'Not on the list any more' })
  unsave(
    @CurrentShopper() shopper: Shopper,
    @Param('slug', { schema: Slug }) slug: string,
  ): Promise<void> {
    return this.wishlist.remove(shopper, slug);
  }

  @Get('sessions')
  @Header('Cache-Control', 'no-store')
  @ApiOperation({ summary: 'Signed-in devices' })
  @ApiResponse({ status: 200, description: 'Live sessions', standardSchema: ShopperDeviceList })
  async devices(@CurrentShopper() shopper: Shopper): Promise<ShopperDeviceList> {
    return { data: await this.sessions.devices(shopper) };
  }

  @Post('sessions/sign-out-others')
  @HttpCode(204)
  @ApiOperation({ summary: 'Sign out every other device' })
  @ApiNoContentResponse({ description: 'Signed out' })
  signOutOthers(@CurrentShopper() shopper: Shopper): Promise<void> {
    return this.sessions.signOutOthers(shopper);
  }

  @Delete('sessions/:id')
  @HttpCode(204)
  @ApiOperation({ summary: 'Sign out one device' })
  @ApiNoContentResponse({ description: 'Signed out' })
  @ApiNotFoundResponse({ description: 'No such session of this shopper' })
  async signOut(
    @CurrentShopper() shopper: Shopper,
    @Param('id', { schema: Id }) id: string,
  ): Promise<void> {
    if (!(await this.sessions.signOut(shopper, id))) throw problems.deviceNotFound();
  }

  @Post('deletion/code')
  @HttpCode(202)
  @ApiOperation({ summary: 'Email (or text) the code that confirms deleting the account' })
  @ApiResponse({ status: 202, description: 'A code is on its way' })
  @ApiConflictResponse({ description: 'ACCOUNT_HAS_OPEN_ORDERS' })
  @ApiTooManyRequestsResponse({ description: 'Too many code requests' })
  async deletionCode(
    @CurrentShopper() shopper: Shopper,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ): Promise<void> {
    const budget = await this.deletion.requestCode(shopper, req.ip ?? '');
    if (!budget.allowed) {
      res.setHeader('Retry-After', String(budget.retryAfterSeconds));
      throw problems.tooManyTries();
    }
  }

  @Post('deletion')
  @HttpCode(204)
  @ApiOperation({ summary: 'Delete the account, confirmed by the code' })
  @ApiNoContentResponse({ description: 'Deleted; the session cookie is cleared' })
  @ApiResponse({ status: 400, description: 'The code is wrong, used, replaced or expired' })
  @ApiConflictResponse({ description: 'ACCOUNT_HAS_OPEN_ORDERS' })
  @ApiTooManyRequestsResponse({ description: 'Too many tries' })
  async delete(
    @CurrentShopper() shopper: Shopper,
    @Body({ schema: AccountDeletionRequest }) body: AccountDeletionRequest,
    @Res({ passthrough: true }) res: Response,
  ): Promise<void> {
    await this.deletion.delete(shopper, body.code);
    res.setHeader('Set-Cookie', sessionCookie('', 0));
  }
}
