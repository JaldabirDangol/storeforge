import { Module } from '@nestjs/common';
import { ShopperClock } from './clock.js';
import { CustomerDirectoryController } from './customer-directory.controller.js';
import { CustomerDirectoryService } from './customer-directory.service.js';
import { CustomersService } from './customers.service.js';
import { ShopperRateLimits } from './rate-limits.js';
import { ShopperAuthController } from './shopper-auth.controller.js';
import { ShopperAuthService } from './shopper-auth.service.js';
import { ShopperMeController } from './shopper-me.controller.js';
import { ShopperSessions } from './shopper-sessions.service.js';
import { ShopperSessionGuard } from './shopper.decorators.js';
import { ShopperSignInHooks } from './sign-in-hooks.js';

/**
 * Shopper accounts: email-code sign-in, sessions and the profile (roadmap task 22), and the
 * staff's read-only customer list (task 25).
 */
@Module({
  controllers: [ShopperAuthController, ShopperMeController, CustomerDirectoryController],
  providers: [
    ShopperClock,
    ShopperRateLimits,
    ShopperAuthService,
    ShopperSessions,
    ShopperSessionGuard,
    ShopperSignInHooks,
    CustomersService,
    CustomerDirectoryService,
  ],
  exports: [ShopperSessions, ShopperSessionGuard, ShopperSignInHooks],
})
export class CustomersModule {}
