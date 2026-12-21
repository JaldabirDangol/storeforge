import { Module } from '@nestjs/common';
import { CatalogModule } from '../catalog/index.js';
import { AccountDeletionService } from './account-deletion.service.js';
import { AddressesService } from './addresses.service.js';
import { ShopperClock } from './clock.js';
import { CustomerDirectoryController } from './customer-directory.controller.js';
import { CustomerDirectoryService } from './customer-directory.service.js';
import { CustomersService } from './customers.service.js';
import { ShopperErasureHooks } from './erasure-hooks.js';
import { PhoneCodeLimits } from './phone-limits.js';
import { PushTokensService } from './push-tokens.service.js';
import { ShopperIdentityController } from './shopper-identity.controller.js';
import { ShopperIdentityService } from './shopper-identity.service.js';
import { ShopperRateLimits } from './rate-limits.js';
import { ShopperAccountController } from './shopper-account.controller.js';
import { ShopperAuthController } from './shopper-auth.controller.js';
import { ShopperAuthService } from './shopper-auth.service.js';
import { ShopperMeController } from './shopper-me.controller.js';
import { ShopperPushController } from './shopper-push.controller.js';
import { ShopperSessions } from './shopper-sessions.service.js';
import { ShopperSessionGuard } from './shopper.decorators.js';
import { ShopperSignInHooks } from './sign-in-hooks.js';
import { ShopperCodes } from './shopper-codes.js';
import { WishlistService } from './wishlist.service.js';

/**
 * Shopper accounts: email or phone code sign-in, sessions and the profile (roadmap task 22), and the
 * staff's read-only customer list (task 25). Also what an account keeps: saved addresses, the
 * wishlist, the device list and deletion.
 */
@Module({
  imports: [CatalogModule],
  controllers: [
    ShopperAuthController,
    ShopperMeController,
    ShopperAccountController,
    ShopperIdentityController,
    ShopperPushController,
    CustomerDirectoryController,
  ],
  providers: [
    ShopperClock,
    ShopperRateLimits,
    ShopperAuthService,
    ShopperSessions,
    ShopperSessionGuard,
    ShopperSignInHooks,
    CustomersService,
    CustomerDirectoryService,
    ShopperCodes,
    ShopperErasureHooks,
    AddressesService,
    WishlistService,
    AccountDeletionService,
    PhoneCodeLimits,
    ShopperIdentityService,
    PushTokensService,
  ],
  exports: [ShopperSessions, ShopperSessionGuard, ShopperSignInHooks, ShopperErasureHooks],
})
export class CustomersModule {}
