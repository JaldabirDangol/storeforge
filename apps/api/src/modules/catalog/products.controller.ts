import {
  Body,
  Controller,
  Delete,
  Get,
  Headers,
  HttpCode,
  Param,
  Patch,
  Post,
  Query,
  Res,
} from '@nestjs/common';
import {
  ApiHeader,
  ApiNoContentResponse,
  ApiNotFoundResponse,
  ApiOperation,
  ApiResponse,
  ApiTags,
} from '@nestjs/swagger';
import {
  OptionInput,
  OptionUpdate,
  Product,
  ProductCreate,
  ProductListQuery,
  ProductOption,
  ProductPage,
  ProductUpdate,
  ProductVariant,
  ProductVariantList,
  VariantCreate,
  VariantUpdate,
} from '@storeforge/contracts';
import type { Response } from 'express';
import { z } from 'zod';
import {
  CurrentTenant,
  RequirePermission,
  type TenantContextOf,
} from '../../platform/auth/index.js';
import { etagOf } from './problems.js';
import { ProductsService } from './products.service.js';
import { VariantsService } from './variants.service.js';

const Id = z.uuid();

const IfMatch = () =>
  ApiHeader({
    name: 'If-Match',
    required: false,
    description: 'The product ETag you last saw; a stale one is refused with 412',
  });
const ETagHeader = { ETag: { description: 'Version of the product', schema: { type: 'string' } } };

@ApiTags('catalog')
@Controller('admin/products')
export class ProductsController {
  constructor(
    private readonly products: ProductsService,
    private readonly variants: VariantsService,
  ) {}

  /** Sends the product's version as its ETag. */
  private tagged<T extends { version: number }>(res: Response, product: T): T {
    res.setHeader('ETag', etagOf(product.version));
    return product;
  }

  @Get()
  @RequirePermission('products:read')
  @ApiOperation({
    summary: 'List products (cursor pagination, filters, sort); archived only on request',
  })
  @ApiResponse({ status: 200, description: 'A page of products', standardSchema: ProductPage })
  list(
    @CurrentTenant() tenant: TenantContextOf,
    @Query({ schema: ProductListQuery }) query: ProductListQuery,
  ) {
    return this.products.list(tenant, query);
  }

  @Post()
  @RequirePermission('products:write')
  @ApiOperation({
    summary: 'Create a product with its options, variants and categories, as a draft',
  })
  @ApiResponse({
    status: 201,
    description: 'Created',
    standardSchema: Product,
    headers: ETagHeader,
  })
  async create(
    @CurrentTenant() tenant: TenantContextOf,
    @Body({ schema: ProductCreate }) body: ProductCreate,
    @Res({ passthrough: true }) res: Response,
  ) {
    return this.tagged(res, await this.products.create(tenant, body));
  }

  @Get(':id')
  @RequirePermission('products:read')
  @ApiOperation({ summary: 'One product with options, variants and categories' })
  @ApiResponse({
    status: 200,
    description: 'The product',
    standardSchema: Product,
    headers: ETagHeader,
  })
  @ApiNotFoundResponse({ description: 'No such product in this store' })
  async get(
    @CurrentTenant() tenant: TenantContextOf,
    @Param('id', { schema: Id }) id: string,
    @Res({ passthrough: true }) res: Response,
  ) {
    return this.tagged(res, await this.products.get(tenant, id));
  }

  @Patch(':id')
  @RequirePermission('products:write')
  @IfMatch()
  @ApiOperation({ summary: 'Change a product (not its options or variants)' })
  @ApiResponse({
    status: 200,
    description: 'The updated product',
    standardSchema: Product,
    headers: ETagHeader,
  })
  @ApiNotFoundResponse({ description: 'No such product in this store' })
  async update(
    @CurrentTenant() tenant: TenantContextOf,
    @Param('id', { schema: Id }) id: string,
    @Body({ schema: ProductUpdate }) body: ProductUpdate,
    @Headers('if-match') ifMatch: string | undefined,
    @Res({ passthrough: true }) res: Response,
  ) {
    return this.tagged(res, await this.products.update(tenant, id, body, ifMatch));
  }

  @Post(':id/publish')
  @HttpCode(200)
  @RequirePermission('products:write')
  @IfMatch()
  @ApiOperation({ summary: 'Publish a draft or archived product' })
  @ApiResponse({
    status: 200,
    description: 'The published product',
    standardSchema: Product,
    headers: ETagHeader,
  })
  @ApiNotFoundResponse({ description: 'No such product in this store' })
  async publish(
    @CurrentTenant() tenant: TenantContextOf,
    @Param('id', { schema: Id }) id: string,
    @Headers('if-match') ifMatch: string | undefined,
    @Res({ passthrough: true }) res: Response,
  ) {
    return this.tagged(res, await this.products.publish(tenant, id, ifMatch));
  }

  @Post(':id/unpublish')
  @HttpCode(200)
  @RequirePermission('products:write')
  @IfMatch()
  @ApiOperation({ summary: 'Take a published or archived product back to draft' })
  @ApiResponse({
    status: 200,
    description: 'The draft product',
    standardSchema: Product,
    headers: ETagHeader,
  })
  @ApiNotFoundResponse({ description: 'No such product in this store' })
  async unpublish(
    @CurrentTenant() tenant: TenantContextOf,
    @Param('id', { schema: Id }) id: string,
    @Headers('if-match') ifMatch: string | undefined,
    @Res({ passthrough: true }) res: Response,
  ) {
    return this.tagged(res, await this.products.unpublish(tenant, id, ifMatch));
  }

  @Delete(':id')
  @HttpCode(204)
  @RequirePermission('products:write')
  @IfMatch()
  @ApiOperation({ summary: 'Archive a product (soft delete; its slug stays reserved)' })
  @ApiNoContentResponse({ description: 'Archived' })
  @ApiNotFoundResponse({ description: 'No such product in this store' })
  async archive(
    @CurrentTenant() tenant: TenantContextOf,
    @Param('id', { schema: Id }) id: string,
    @Headers('if-match') ifMatch: string | undefined,
  ) {
    await this.products.archive(tenant, id, ifMatch);
  }

  // ---- variants -------------------------------------------------------------------------

  @Get(':id/variants')
  @RequirePermission('products:read')
  @ApiOperation({ summary: "A product's variants" })
  @ApiResponse({ status: 200, description: 'The variants', standardSchema: ProductVariantList })
  @ApiNotFoundResponse({ description: 'No such product in this store' })
  async listVariants(
    @CurrentTenant() tenant: TenantContextOf,
    @Param('id', { schema: Id }) id: string,
  ) {
    return { data: await this.variants.list(tenant, id) };
  }

  @Post(':id/variants')
  @RequirePermission('products:write')
  @IfMatch()
  @ApiOperation({ summary: 'Add a variant: one value for every option of the product' })
  @ApiResponse({
    status: 201,
    description: 'Created',
    standardSchema: ProductVariant,
    headers: ETagHeader,
  })
  @ApiNotFoundResponse({ description: 'No such product in this store' })
  async createVariant(
    @CurrentTenant() tenant: TenantContextOf,
    @Param('id', { schema: Id }) id: string,
    @Body({ schema: VariantCreate }) body: VariantCreate,
    @Headers('if-match') ifMatch: string | undefined,
    @Res({ passthrough: true }) res: Response,
  ) {
    const { product, variant } = await this.variants.create(tenant, id, body, ifMatch);
    this.tagged(res, product);
    return variant;
  }

  @Patch(':id/variants/:variantId')
  @RequirePermission('products:write')
  @IfMatch()
  @ApiOperation({ summary: 'Change a variant: SKU, prices or option values' })
  @ApiResponse({
    status: 200,
    description: 'The updated variant',
    standardSchema: ProductVariant,
    headers: ETagHeader,
  })
  @ApiNotFoundResponse({ description: 'No such product or variant in this store' })
  async updateVariant(
    @CurrentTenant() tenant: TenantContextOf,
    @Param('id', { schema: Id }) id: string,
    @Param('variantId', { schema: Id }) variantId: string,
    @Body({ schema: VariantUpdate }) body: VariantUpdate,
    @Headers('if-match') ifMatch: string | undefined,
    @Res({ passthrough: true }) res: Response,
  ) {
    const { product, variant } = await this.variants.update(tenant, id, variantId, body, ifMatch);
    this.tagged(res, product);
    return variant;
  }

  @Delete(':id/variants/:variantId')
  @HttpCode(204)
  @RequirePermission('products:write')
  @IfMatch()
  @ApiOperation({ summary: 'Delete a variant; 409 for the last one' })
  @ApiNoContentResponse({ description: 'Deleted' })
  @ApiNotFoundResponse({ description: 'No such product or variant in this store' })
  async deleteVariant(
    @CurrentTenant() tenant: TenantContextOf,
    @Param('id', { schema: Id }) id: string,
    @Param('variantId', { schema: Id }) variantId: string,
    @Headers('if-match') ifMatch: string | undefined,
    @Res({ passthrough: true }) res: Response,
  ) {
    this.tagged(res, await this.variants.remove(tenant, id, variantId, ifMatch));
  }

  @Post(':id/options')
  @RequirePermission('products:write')
  @IfMatch()
  @ApiOperation({ summary: 'Add an option; every existing variant gets its first value' })
  @ApiResponse({
    status: 201,
    description: 'The new option',
    standardSchema: ProductOption,
    headers: ETagHeader,
  })
  @ApiNotFoundResponse({ description: 'No such product in this store' })
  async createOption(
    @CurrentTenant() tenant: TenantContextOf,
    @Param('id', { schema: Id }) id: string,
    @Body({ schema: OptionInput }) body: OptionInput,
    @Headers('if-match') ifMatch: string | undefined,
    @Res({ passthrough: true }) res: Response,
  ) {
    const { product, option } = await this.variants.createOption(tenant, id, body, ifMatch);
    this.tagged(res, product);
    return option;
  }

  @Patch(':id/options/:optionId')
  @RequirePermission('products:write')
  @IfMatch()
  @ApiOperation({
    summary: 'Rename an option or replace its values (values in use cannot be removed)',
  })
  @ApiResponse({
    status: 200,
    description: 'The updated option',
    standardSchema: ProductOption,
    headers: ETagHeader,
  })
  @ApiNotFoundResponse({ description: 'No such product or option in this store' })
  async updateOption(
    @CurrentTenant() tenant: TenantContextOf,
    @Param('id', { schema: Id }) id: string,
    @Param('optionId', { schema: Id }) optionId: string,
    @Body({ schema: OptionUpdate }) body: OptionUpdate,
    @Headers('if-match') ifMatch: string | undefined,
    @Res({ passthrough: true }) res: Response,
  ) {
    const { product, option } = await this.variants.updateOption(
      tenant,
      id,
      optionId,
      body,
      ifMatch,
    );
    this.tagged(res, product);
    return option;
  }
}
