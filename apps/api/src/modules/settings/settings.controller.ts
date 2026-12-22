import { Body, Controller, Get, Headers, Patch, Put, Res } from '@nestjs/common';
import { ApiHeader, ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';
import {
  Homepage,
  HomepageUpdate,
  StoreSettings,
  StoreSettingsUpdate,
  StoreTheme,
  StoreThemeUpdate,
  Appearance,
  Menu,
  SecurityPolicy,
} from '@storeforge/contracts';
import type { Response } from 'express';
import {
  CurrentStaff,
  CurrentTenant,
  RequirePermission,
  type StaffPrincipal,
  type TenantContextOf,
} from '../../platform/auth/index.js';
import { etagOf } from './problems.js';
import { SettingsService, type Tagged } from './settings.service.js';

const IfMatch = (what: string) =>
  ApiHeader({
    name: 'If-Match',
    required: false,
    description: `The ${what} ETag you last saw; a stale one is refused with 412`,
  });
const ETagHeader = { ETag: { description: 'Version of the resource', schema: { type: 'string' } } };

function tagged<T>(res: Response, result: Tagged<T>): T {
  res.setHeader('ETag', etagOf(result.version));
  return result.body;
}

@ApiTags('settings')
@Controller('admin/settings')
export class SettingsController {
  constructor(private readonly settings: SettingsService) {}

  @Get()
  @RequirePermission('settings:manage')
  @ApiOperation({
    summary: 'The store settings: name, contact, promo, links, payment instructions',
  })
  @ApiResponse({
    status: 200,
    description: 'The settings',
    standardSchema: StoreSettings,
    headers: ETagHeader,
  })
  async get(@CurrentTenant() tenant: TenantContextOf, @Res({ passthrough: true }) res: Response) {
    return tagged(res, await this.settings.get(tenant));
  }

  @Patch()
  @RequirePermission('settings:manage')
  @IfMatch('settings')
  @ApiOperation({ summary: 'Change the store settings (only the fields sent)' })
  @ApiResponse({
    status: 200,
    description: 'The updated settings',
    standardSchema: StoreSettings,
    headers: ETagHeader,
  })
  async update(
    @CurrentTenant() tenant: TenantContextOf,
    @Body({ schema: StoreSettingsUpdate }) body: StoreSettingsUpdate,
    @Headers('if-match') ifMatch: string | undefined,
    @Res({ passthrough: true }) res: Response,
  ) {
    return tagged(res, await this.settings.update(tenant, body, ifMatch));
  }

  @Get('security')
  @RequirePermission('settings:manage')
  @ApiOperation({ summary: 'Sign-in rules for the whole business' })
  @ApiResponse({ status: 200, description: 'The rules', standardSchema: SecurityPolicy })
  security(@CurrentTenant() tenant: TenantContextOf): Promise<SecurityPolicy> {
    return this.settings.getSecurity(tenant);
  }

  @Put('security')
  @RequirePermission('settings:manage')
  @ApiOperation({
    summary: 'Require two-factor sign-in of every staff member (owner with two-factor only)',
  })
  @ApiResponse({ status: 200, description: 'The rules', standardSchema: SecurityPolicy })
  setSecurity(
    @CurrentTenant() tenant: TenantContextOf,
    @CurrentStaff() staff: StaffPrincipal,
    @Body({ schema: SecurityPolicy }) body: SecurityPolicy,
  ): Promise<SecurityPolicy> {
    return this.settings.setSecurity(tenant, body, staff.twoFactorEnabled);
  }

  @Get('homepage')
  @RequirePermission('settings:manage')
  @ApiOperation({ summary: "The sections of the shop's home page" })
  @ApiResponse({
    status: 200,
    description: 'The sections; a never-saved shop has the standard ones',
    standardSchema: Homepage,
    headers: ETagHeader,
  })
  async getHomepage(
    @CurrentTenant() tenant: TenantContextOf,
    @Res({ passthrough: true }) res: Response,
  ) {
    return tagged(res, await this.settings.getHomepage(tenant));
  }

  @Put('homepage')
  @RequirePermission('settings:manage')
  @IfMatch('theme')
  @ApiOperation({ summary: 'Replace the home page sections; null restores the standard ones' })
  @ApiResponse({
    status: 200,
    description: 'The saved sections',
    standardSchema: Homepage,
    headers: ETagHeader,
  })
  async updateHomepage(
    @CurrentTenant() tenant: TenantContextOf,
    @Body({ schema: HomepageUpdate }) body: HomepageUpdate,
    @Headers('if-match') ifMatch: string | undefined,
    @Res({ passthrough: true }) res: Response,
  ) {
    return tagged(res, await this.settings.updateHomepage(tenant, body, ifMatch));
  }

  @Get('menu')
  @RequirePermission('settings:manage')
  @ApiOperation({ summary: 'The header and footer links' })
  @ApiResponse({
    status: 200,
    description: 'Saved or standard',
    standardSchema: Menu,
    headers: ETagHeader,
  })
  async getMenu(
    @CurrentTenant() tenant: TenantContextOf,
    @Res({ passthrough: true }) res: Response,
  ) {
    return tagged(res, await this.settings.getMenu(tenant));
  }

  @Put('menu')
  @RequirePermission('settings:manage')
  @IfMatch('theme')
  @ApiOperation({ summary: 'Replace the header and footer links' })
  @ApiResponse({ status: 200, description: 'Saved', standardSchema: Menu, headers: ETagHeader })
  async updateMenu(
    @CurrentTenant() tenant: TenantContextOf,
    @Body({ schema: Menu }) body: Menu,
    @Headers('if-match') ifMatch: string | undefined,
    @Res({ passthrough: true }) res: Response,
  ) {
    return tagged(res, await this.settings.updateMenu(tenant, body, ifMatch));
  }

  @Get('appearance')
  @RequirePermission('settings:manage')
  @ApiOperation({ summary: "The shop's layout and colours" })
  @ApiResponse({
    status: 200,
    description: 'Saved or standard',
    standardSchema: Appearance,
    headers: ETagHeader,
  })
  async getAppearance(
    @CurrentTenant() tenant: TenantContextOf,
    @Res({ passthrough: true }) res: Response,
  ) {
    return tagged(res, await this.settings.getAppearance(tenant));
  }

  @Put('appearance')
  @RequirePermission('settings:manage')
  @IfMatch('theme')
  @ApiOperation({ summary: 'Replace the layout and colours' })
  @ApiResponse({
    status: 200,
    description: 'Saved',
    standardSchema: Appearance,
    headers: ETagHeader,
  })
  async updateAppearance(
    @CurrentTenant() tenant: TenantContextOf,
    @Body({ schema: Appearance }) body: Appearance,
    @Headers('if-match') ifMatch: string | undefined,
    @Res({ passthrough: true }) res: Response,
  ) {
    return tagged(res, await this.settings.updateAppearance(tenant, body, ifMatch));
  }

  @Get('theme')
  @RequirePermission('settings:manage')
  @ApiOperation({
    summary:
      'The storefront theme inputs (logo reference, brand colour, heading font) and the computed tokens',
  })
  @ApiResponse({
    status: 200,
    description: 'The theme; an unsaved theme has ETag "0"',
    standardSchema: StoreTheme,
    headers: ETagHeader,
  })
  async getTheme(
    @CurrentTenant() tenant: TenantContextOf,
    @Res({ passthrough: true }) res: Response,
  ) {
    return tagged(res, await this.settings.getTheme(tenant));
  }

  @Patch('theme')
  @RequirePermission('settings:manage')
  @IfMatch('theme')
  @ApiOperation({ summary: 'Change the storefront theme (only the fields sent; null clears one)' })
  @ApiResponse({
    status: 200,
    description: 'The updated theme with its computed tokens',
    standardSchema: StoreTheme,
    headers: ETagHeader,
  })
  async updateTheme(
    @CurrentTenant() tenant: TenantContextOf,
    @Body({ schema: StoreThemeUpdate }) body: StoreThemeUpdate,
    @Headers('if-match') ifMatch: string | undefined,
    @Res({ passthrough: true }) res: Response,
  ) {
    return tagged(res, await this.settings.updateTheme(tenant, body, ifMatch));
  }
}
