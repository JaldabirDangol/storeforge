import { Module } from '@nestjs/common';
import { LogoController, StoreLogoController } from './logo.controller.js';
import { SettingsController } from './settings.controller.js';
import { SettingsService } from './settings.service.js';
import { ShippingController } from './shipping.controller.js';
import { ShippingService } from './shipping.service.js';

/** Store settings, storefront theme inputs and delivery zones. Others use only {@link SettingsService}. */
@Module({
  controllers: [SettingsController, LogoController, StoreLogoController, ShippingController],
  providers: [SettingsService, ShippingService],
  exports: [SettingsService],
})
export class SettingsModule {}
