import { Inject, Injectable } from '@nestjs/common';
import {
  MAX_PRODUCT_OPTIONS,
  MAX_PRODUCT_VARIANTS,
  variantOptionIssues,
  type OptionInput,
  type OptionUpdate,
  type Product,
  type ProductOption,
  type ProductVariant,
  type VariantCreate,
  type VariantUpdate,
} from '@storeforge/contracts';
import {
  createTenantDb,
  productOption,
  productOptionValue,
  productVariant,
  uuidv7,
  variantOptionValue,
  type TenantDb,
  type TenantTx,
} from '@storeforge/db';
import { and, eq, inArray } from 'drizzle-orm';
import type pg from 'pg';
import type { TenantContextOf } from '../../platform/auth/index.js';
import { PG_POOL } from '../../platform/db/index.js';
import { audit } from './audit.js';
import {
  PRODUCT_CONSTRAINTS,
  assertCurrency,
  loadProduct,
  lockProduct,
  storeCurrency,
  touchProduct,
} from './product-store.js';
import { conflict, mapConstraintError, notFound, unprocessable } from './problems.js';

const OPTION_CONSTRAINTS = {
  ...PRODUCT_CONSTRAINTS,
  product_option_name_key: conflict('OPTION_NAME_TAKEN', 'Option name already in use'),
};

/** The combination key of a variant: its value ids in option order. */
const comboKey = (optionIds: readonly string[], values: ReadonlyMap<string, string>) =>
  JSON.stringify(optionIds.map((o) => values.get(o)));

@Injectable()
export class VariantsService {
  private readonly tenantDb: TenantDb;

  constructor(@Inject(PG_POOL) pool: pg.Pool) {
    this.tenantDb = createTenantDb(pool);
  }

  async list(ctx: TenantContextOf, productId: string): Promise<ProductVariant[]> {
    const found = await this.tenantDb.run(ctx, (tx) => loadProduct(tx, productId));
    if (!found) throw notFound('Product');
    return found.variants;
  }

  async create(
    ctx: TenantContextOf,
    productId: string,
    input: VariantCreate,
    ifMatch: string | undefined,
  ): Promise<{ product: Product; variant: ProductVariant }> {
    try {
      return await this.tenantDb.run(ctx, async (tx) => {
        await lockProduct(tx, productId, ifMatch);
        const before = (await loadProduct(tx, productId))!;
        if (before.options.length === 0) {
          throw unprocessable('NO_OPTIONS', 'This product has no options', [
            { path: 'optionValues', code: 'product_has_one_variant' },
          ]);
        }
        if (before.variants.length >= MAX_PRODUCT_VARIANTS) {
          throw conflict(
            'TOO_MANY_VARIANTS',
            'Too many variants',
            `At most ${MAX_PRODUCT_VARIANTS}.`,
          );
        }
        const currency = await storeCurrency(tx);
        assertCurrency(currency, input.price, 'price');
        if (input.costPrice) assertCurrency(currency, input.costPrice, 'costPrice');
        const chosen = chooseValues(before.options, input.optionValues, before.variants, undefined);
        const id = uuidv7();
        const now = new Date();
        await tx.insert(productVariant).values({
          tenantId: ctx.tenantId,
          id,
          productId,
          sku: input.sku ?? null,
          priceAmount: input.price.amount,
          currency: input.price.currency,
          compareAtAmount: input.compareAtPrice?.amount ?? null,
          costAmount: input.costPrice?.amount ?? null,
          position: before.variants.reduce((max, v) => Math.max(max, v.position), -1) + 1,
          createdAt: now,
          updatedAt: now,
        });
        await tx.insert(variantOptionValue).values(
          chosen.map((c) => ({
            tenantId: ctx.tenantId,
            productId,
            variantId: id,
            optionId: c.optionId,
            optionValueId: c.valueId,
          })),
        );
        await touchProduct(tx, productId);
        await audit(tx, ctx, 'variant.create', 'product', productId, { variantId: id });
        const product = (await loadProduct(tx, productId))!;
        return { product, variant: product.variants.find((v) => v.id === id)! };
      });
    } catch (err) {
      return mapConstraintError(err, PRODUCT_CONSTRAINTS);
    }
  }

  async update(
    ctx: TenantContextOf,
    productId: string,
    variantId: string,
    input: VariantUpdate,
    ifMatch: string | undefined,
  ): Promise<{ product: Product; variant: ProductVariant }> {
    try {
      return await this.tenantDb.run(ctx, async (tx) => {
        await lockProduct(tx, productId, ifMatch);
        const before = (await loadProduct(tx, productId))!;
        const current = before.variants.find((v) => v.id === variantId);
        if (!current) throw notFound('Variant');

        const price = input.price ?? current.price;
        const compareAt =
          input.compareAtPrice === undefined ? current.compareAtPrice : input.compareAtPrice;
        if (input.price) assertCurrency(await storeCurrency(tx), input.price, 'price');
        if (input.costPrice) {
          assertCurrency(await storeCurrency(tx), input.costPrice, 'costPrice');
        }
        if (
          compareAt &&
          (compareAt.currency !== price.currency || compareAt.amount <= price.amount)
        ) {
          throw unprocessable('INVALID_COMPARE_AT_PRICE', 'Invalid compare-at price', [
            { path: 'compareAtPrice.amount', code: 'must_exceed_price' },
          ]);
        }
        await tx
          .update(productVariant)
          .set({
            ...(input.sku !== undefined && { sku: input.sku }),
            priceAmount: price.amount,
            currency: price.currency,
            compareAtAmount: compareAt?.amount ?? null,
            ...(input.costPrice !== undefined && { costAmount: input.costPrice?.amount ?? null }),
            updatedAt: new Date(),
          })
          .where(eq(productVariant.id, variantId));
        if (input.optionValues) {
          const chosen = chooseValues(
            before.options,
            input.optionValues,
            before.variants,
            variantId,
          );
          await tx.delete(variantOptionValue).where(eq(variantOptionValue.variantId, variantId));
          await tx.insert(variantOptionValue).values(
            chosen.map((c) => ({
              tenantId: ctx.tenantId,
              productId,
              variantId,
              optionId: c.optionId,
              optionValueId: c.valueId,
            })),
          );
        }
        await touchProduct(tx, productId);
        await audit(tx, ctx, 'variant.update', 'product', productId, {
          variantId,
          fields: Object.keys(input),
        });
        const product = (await loadProduct(tx, productId))!;
        return { product, variant: product.variants.find((v) => v.id === variantId)! };
      });
    } catch (err) {
      return mapConstraintError(err, PRODUCT_CONSTRAINTS);
    }
  }

  /** Removes one variant. A product always keeps at least one: archive the product instead. */
  async remove(
    ctx: TenantContextOf,
    productId: string,
    variantId: string,
    ifMatch: string | undefined,
  ): Promise<Product> {
    return this.tenantDb.run(ctx, async (tx) => {
      await lockProduct(tx, productId, ifMatch);
      const before = (await loadProduct(tx, productId))!;
      if (!before.variants.some((v) => v.id === variantId)) throw notFound('Variant');
      if (before.variants.length === 1) {
        throw conflict(
          'LAST_VARIANT',
          'A product needs at least one variant',
          'Archive the product instead.',
        );
      }
      await tx.delete(productVariant).where(eq(productVariant.id, variantId));
      await touchProduct(tx, productId);
      await audit(tx, ctx, 'variant.delete', 'product', productId, { variantId });
      return (await loadProduct(tx, productId))!;
    });
  }

  /**
   * Adds an option to a product. Every existing variant gets the first value, so each one still
   * has a value for every option and no two become the same combination.
   */
  async createOption(
    ctx: TenantContextOf,
    productId: string,
    input: OptionInput,
    ifMatch: string | undefined,
  ): Promise<{ product: Product; option: ProductOption }> {
    try {
      return await this.tenantDb.run(ctx, async (tx) => {
        await lockProduct(tx, productId, ifMatch);
        const before = (await loadProduct(tx, productId))!;
        if (before.options.length >= MAX_PRODUCT_OPTIONS) {
          throw conflict('TOO_MANY_OPTIONS', 'Too many options', `At most ${MAX_PRODUCT_OPTIONS}.`);
        }
        const id = uuidv7();
        await tx.insert(productOption).values({
          tenantId: ctx.tenantId,
          id,
          productId,
          name: input.name,
          position: before.options.reduce((max, o) => Math.max(max, o.position), -1) + 1,
        });
        const values = input.values.map((value, position) => ({
          tenantId: ctx.tenantId,
          id: uuidv7(),
          optionId: id,
          value,
          position,
        }));
        await tx.insert(productOptionValue).values(values);
        await tx.insert(variantOptionValue).values(
          before.variants.map((variant) => ({
            tenantId: ctx.tenantId,
            productId,
            variantId: variant.id,
            optionId: id,
            optionValueId: values[0]!.id,
          })),
        );
        await touchProduct(tx, productId);
        await audit(tx, ctx, 'option.create', 'product', productId, { optionId: id });
        const product = (await loadProduct(tx, productId))!;
        return { product, option: product.options.find((o) => o.id === id)! };
      });
    } catch (err) {
      return mapConstraintError(err, OPTION_CONSTRAINTS);
    }
  }

  /**
   * Renames an option and/or replaces its list of values. Values missing from the new list are
   * deleted unless a variant still uses them (409); new ones are added; the order follows the list.
   */
  async updateOption(
    ctx: TenantContextOf,
    productId: string,
    optionId: string,
    input: OptionUpdate,
    ifMatch: string | undefined,
  ): Promise<{ product: Product; option: ProductOption }> {
    try {
      return await this.tenantDb.run(ctx, async (tx) => {
        await lockProduct(tx, productId, ifMatch);
        const before = (await loadProduct(tx, productId))!;
        const option = before.options.find((o) => o.id === optionId);
        if (!option) throw notFound('Option');
        if (input.name !== undefined) {
          await tx
            .update(productOption)
            .set({ name: input.name })
            .where(eq(productOption.id, optionId));
        }
        if (input.values) await replaceValues(tx, ctx.tenantId, option, input.values);
        await touchProduct(tx, productId);
        await audit(tx, ctx, 'option.update', 'product', productId, { optionId });
        const product = (await loadProduct(tx, productId))!;
        return { product, option: product.options.find((o) => o.id === optionId)! };
      });
    } catch (err) {
      return mapConstraintError(err, OPTION_CONSTRAINTS);
    }
  }
}

/**
 * Resolves `optionValues` (option name to value) to value ids, with the same rules as product
 * creation, plus: no other variant of the product has this combination.
 */
function chooseValues(
  options: ProductOption[],
  given: Record<string, string> | undefined,
  variants: ProductVariant[],
  selfId: string | undefined,
): { optionId: string; valueId: string }[] {
  const issues = variantOptionIssues(
    options.map((o) => ({ name: o.name, values: o.values.map((v) => v.value) })),
    [{ optionValues: given }],
  );
  if (issues.length > 0) {
    throw unprocessable(
      'INVALID_OPTION_VALUES',
      'Invalid option values',
      issues.map((i) => ({ path: i.path.slice(1).join('.'), code: 'invalid_option_value' })),
    );
  }
  const chosen = options.map((o) => ({
    optionId: o.id,
    valueId: o.values.find((v) => v.value === given?.[o.name])!.id,
  }));
  const optionIds = options.map((o) => o.id);
  const mine = comboKey(optionIds, new Map(chosen.map((c) => [c.optionId, c.valueId])));
  for (const other of variants) {
    if (other.id === selfId) continue;
    const theirs = comboKey(
      optionIds,
      new Map(other.optionValues.map((v) => [v.optionId, v.valueId])),
    );
    if (theirs === mine) {
      throw conflict('VARIANT_EXISTS', 'Another variant has these option values');
    }
  }
  return chosen;
}

async function replaceValues(
  tx: TenantTx,
  tenantId: string,
  option: ProductOption,
  wanted: string[],
): Promise<void> {
  const byValue = new Map(option.values.map((v) => [v.value, v]));
  const removed = option.values.filter((v) => !wanted.includes(v.value));
  if (removed.length > 0) {
    const used = await tx
      .select({ valueId: variantOptionValue.optionValueId })
      .from(variantOptionValue)
      .where(
        inArray(
          variantOptionValue.optionValueId,
          removed.map((v) => v.id),
        ),
      );
    if (used.length > 0) {
      const inUse = new Set(used.map((u) => u.valueId));
      throw conflict(
        'OPTION_VALUE_IN_USE',
        'A variant still uses a value you removed',
        `In use: ${removed
          .filter((v) => inUse.has(v.id))
          .map((v) => v.value)
          .join(', ')}.`,
      );
    }
    await tx.delete(productOptionValue).where(
      and(
        eq(productOptionValue.optionId, option.id),
        inArray(
          productOptionValue.id,
          removed.map((v) => v.id),
        ),
      ),
    );
  }
  for (const [position, value] of wanted.entries()) {
    const existing = byValue.get(value);
    if (existing) {
      if (existing.position !== position) {
        await tx
          .update(productOptionValue)
          .set({ position })
          .where(eq(productOptionValue.id, existing.id));
      }
    } else {
      await tx
        .insert(productOptionValue)
        .values({ tenantId, id: uuidv7(), optionId: option.id, value, position });
    }
  }
}
