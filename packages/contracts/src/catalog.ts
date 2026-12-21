import { z } from 'zod';
import { PageQuery, pageOf, sortParam } from './pagination.js';

/**
 * Catalog contracts (roadmap task 16): categories, products, options and variants of the admin
 * api. Money is `{ amount, currency }` in minor units, never a float. Request schemas declare every
 * field they accept; the api's validation pipe turns any other key into a 422 (`unrecognized_keys`).
 */

export const SLUG_PATTERN = /^[a-z0-9]+(-[a-z0-9]+)*$/;
export const MAX_PRODUCT_OPTIONS = 3;
export const MAX_OPTION_VALUES = 50;
export const MAX_PRODUCT_VARIANTS = 100;
export const MAX_PRODUCT_CATEGORIES = 20;
/** The storefront header shows at most this many top-level categories. */
export const MAX_HEADER_CATEGORIES = 8;

/** Product pictures (roadmap task 17). */
export const MAX_PRODUCT_IMAGES = 20;
export const MAX_IMAGE_UPLOAD_BYTES = 10 * 1024 * 1024;
export const IMAGE_ALT_MAX = 300;

const MAX_AMOUNT = Number.MAX_SAFE_INTEGER;

export const Slug = z
  .string()
  .min(1)
  .max(80)
  .regex(SLUG_PATTERN, 'Use lower-case letters, digits and single hyphens')
  .meta({ id: 'Slug', description: 'URL part, unique per store' });

/** A price: a non-negative whole number of minor units and an ISO 4217 currency code. */
export const Price = z
  .object({
    amount: z.number().int().min(0).max(MAX_AMOUNT),
    currency: z.string().regex(/^[A-Z]{3}$/, 'Currency must be a 3-letter ISO 4217 code'),
  })
  .meta({ id: 'Price', description: 'Non-negative amount in minor units with a currency code' });
export type Price = z.infer<typeof Price>;

const isoDate = z.iso.datetime();
const text = (max: number) => z.string().trim().min(1).max(max);
const optionalText = (max: number) => z.string().trim().max(max).nullable();
const boolParam = z.enum(['true', 'false']).transform((v) => v === 'true');

function atLeastOneKey<T extends z.ZodType>(schema: T) {
  return schema.refine((v) => Object.keys(v as object).length > 0, {
    message: 'Send at least one field to change',
  });
}

// ---------------------------------------------------------------------------------------------
// Categories

const CategoryFields = {
  name: text(120),
  slug: Slug,
  description: optionalText(2000),
  parentId: z.uuid().nullable(),
  position: z.number().int().min(0).max(100_000),
  published: z.boolean(),
};

export const CategoryCreate = z
  .object({
    name: CategoryFields.name,
    /** Made from the name when omitted. */
    slug: CategoryFields.slug.optional(),
    description: CategoryFields.description.optional(),
    /** A top-level category when omitted. Only a top-level category can be a parent. */
    parentId: CategoryFields.parentId.optional(),
    position: CategoryFields.position.optional(),
    published: CategoryFields.published.optional(),
  })
  .meta({ id: 'CategoryCreate' });
export type CategoryCreate = z.infer<typeof CategoryCreate>;

export const CategoryUpdate = atLeastOneKey(
  z.object({
    name: CategoryFields.name.optional(),
    slug: CategoryFields.slug.optional(),
    description: CategoryFields.description.optional(),
    parentId: CategoryFields.parentId.optional(),
    position: CategoryFields.position.optional(),
    published: CategoryFields.published.optional(),
  }),
).meta({ id: 'CategoryUpdate' });
export type CategoryUpdate = z.infer<typeof CategoryUpdate>;

export const Category = z
  .object({
    id: z.uuid(),
    name: z.string(),
    slug: Slug,
    description: z.string().nullable(),
    parentId: z.uuid().nullable(),
    position: z.number().int(),
    published: z.boolean(),
    createdAt: isoDate,
    updatedAt: isoDate,
  })
  .meta({ id: 'Category' });
export type Category = z.infer<typeof Category>;

export const CATEGORY_SORT_FIELDS = ['position', 'name', 'createdAt'] as const;
export const CategoryListQuery = PageQuery.extend({
  sort: sortParam(CATEGORY_SORT_FIELDS, 'position'),
  /** A category id, or `none` for top-level categories only. */
  parentId: z.union([z.uuid(), z.literal('none')]).optional(),
  published: boolValue(),
  q: z.string().trim().min(1).max(100).optional(),
});
export type CategoryListQuery = z.infer<typeof CategoryListQuery>;

export const CategoryPage = pageOf(Category).meta({ id: 'CategoryPage' });

function boolValue() {
  return boolParam.optional();
}

// ---------------------------------------------------------------------------------------------
// Products: options and variants

const OptionName = text(60);
const OptionValueText = text(60);

function refuseDuplicateValues(option: { values?: string[] | undefined }, ctx: z.RefinementCtx) {
  const seen = new Set<string>();
  option.values?.forEach((value, i) => {
    const key = value.toLowerCase();
    if (seen.has(key)) {
      ctx.addIssue({ code: 'custom', path: ['values', i], message: 'Duplicate value' });
    }
    seen.add(key);
  });
}

export const OptionInput = z
  .object({
    name: OptionName,
    values: z.array(OptionValueText).min(1).max(MAX_OPTION_VALUES),
  })
  .superRefine(refuseDuplicateValues)
  .meta({ id: 'ProductOptionInput' });
export type OptionInput = z.infer<typeof OptionInput>;

const variantFields = {
  sku: z
    .string()
    .trim()
    .regex(/^[A-Za-z0-9][A-Za-z0-9._/-]{0,63}$/, 'Use letters, digits and . _ / -, up to 64')
    .nullable(),
  price: Price,
  compareAtPrice: Price.nullable(),
  /** What one unit costs the business, for profit reports. Never shown to shoppers. */
  costPrice: Price.nullable(),
  optionValues: z.record(OptionName, OptionValueText),
};

/** The price rules every variant follows: one currency, and a compare-at price above the price. */
function checkPrices(
  v: {
    price?: Price | undefined;
    compareAtPrice?: Price | null | undefined;
    costPrice?: Price | null | undefined;
  },
  ctx: z.RefinementCtx,
) {
  const { price, compareAtPrice, costPrice } = v;
  if (price && costPrice && costPrice.currency !== price.currency) {
    ctx.addIssue({
      code: 'custom',
      path: ['costPrice', 'currency'],
      message: 'Must match the price currency',
    });
  }
  if (!compareAtPrice) return;
  if (price && compareAtPrice.currency !== price.currency) {
    ctx.addIssue({
      code: 'custom',
      path: ['compareAtPrice', 'currency'],
      message: 'Must match the price currency',
    });
  } else if (price && compareAtPrice.amount <= price.amount) {
    ctx.addIssue({
      code: 'custom',
      path: ['compareAtPrice', 'amount'],
      message: 'Must be higher than the price',
    });
  }
}

export const VariantCreate = z
  .object({
    sku: variantFields.sku.optional(),
    price: variantFields.price,
    compareAtPrice: variantFields.compareAtPrice.optional(),
    costPrice: variantFields.costPrice.optional(),
    /** Option name to value name, one entry for every option of the product. */
    optionValues: variantFields.optionValues.optional(),
  })
  .superRefine(checkPrices)
  .meta({ id: 'VariantCreate' });
export type VariantCreate = z.infer<typeof VariantCreate>;

export const VariantUpdate = atLeastOneKey(
  z
    .object({
      sku: variantFields.sku.optional(),
      price: variantFields.price.optional(),
      compareAtPrice: variantFields.compareAtPrice.optional(),
      costPrice: variantFields.costPrice.optional(),
      optionValues: variantFields.optionValues.optional(),
    })
    .superRefine(checkPrices),
).meta({ id: 'VariantUpdate' });
export type VariantUpdate = z.infer<typeof VariantUpdate>;

export const OptionUpdate = atLeastOneKey(
  z
    .object({
      name: OptionName.optional(),
      /** The complete list of values. Values no variant uses may be left out; new ones are added. */
      values: z.array(OptionValueText).min(1).max(MAX_OPTION_VALUES).optional(),
    })
    .superRefine(refuseDuplicateValues),
).meta({ id: 'ProductOptionUpdate' });
export type OptionUpdate = z.infer<typeof OptionUpdate>;

/**
 * The problems with how `variants` use `options`: every variant names every option exactly once
 * with a value the option lists, no two variants share a combination, and a product without
 * options has exactly one variant. Returns zod-style issues with paths below `variants`.
 */
export function variantOptionIssues(
  options: readonly { name: string; values: readonly string[] }[],
  variants: readonly { optionValues?: Record<string, string> | undefined }[],
): { path: (string | number)[]; message: string }[] {
  const issues: { path: (string | number)[]; message: string }[] = [];
  if (options.length === 0 && variants.length > 1) {
    issues.push({ path: [], message: 'A product without options has exactly one variant' });
  }
  const byName = new Map(options.map((o) => [o.name, new Set(o.values)]));
  const combos = new Set<string>();
  variants.forEach((variant, i) => {
    const given = variant.optionValues ?? {};
    let complete = true;
    for (const name of Object.keys(given)) {
      if (!byName.has(name)) {
        complete = false;
        issues.push({ path: [i, 'optionValues', name], message: 'Unknown option' });
      }
    }
    for (const [name, values] of byName) {
      const value = given[name];
      if (value === undefined) {
        complete = false;
        issues.push({ path: [i, 'optionValues', name], message: 'Choose a value for this option' });
      } else if (!values.has(value)) {
        complete = false;
        issues.push({ path: [i, 'optionValues', name], message: 'Not a value of this option' });
      }
    }
    if (complete) {
      const combo = JSON.stringify(options.map((o) => given[o.name]));
      if (combos.has(combo)) {
        issues.push({ path: [i, 'optionValues'], message: 'Another variant has these values' });
      }
      combos.add(combo);
    }
  });
  return issues;
}

/**
 * Every combination of option values, in option order (the first option changes slowest):
 * sizes S and M with colours Red and Blue give S/Red, S/Blue, M/Red, M/Blue. For the dashboard's
 * "generate variants" and for tests; no options give one empty combination (the simple product).
 */
export function generateVariantCombinations(
  options: readonly { name: string; values: readonly string[] }[],
): Record<string, string>[] {
  return options.reduce<Record<string, string>[]>(
    (combos, option) =>
      combos.flatMap((combo) => option.values.map((value) => ({ ...combo, [option.name]: value }))),
    [{}],
  );
}

// ---------------------------------------------------------------------------------------------
// Products

export const PRODUCT_STATUS_VALUES = ['draft', 'published', 'archived'] as const;
export const ProductStatus = z.enum(PRODUCT_STATUS_VALUES).meta({ id: 'ProductStatus' });
export type ProductStatus = z.infer<typeof ProductStatus>;

export const MAX_SPECIFICATIONS = 30;

export const ProductSpecification = z
  .object({ name: text(60), value: text(500) })
  .meta({ id: 'ProductSpecification' });
export type ProductSpecification = z.infer<typeof ProductSpecification>;

export type VideoProvider = 'youtube' | 'vimeo';
export interface ProductVideoRef {
  provider: VideoProvider;
  /** The player address on the allow-listed host, ready for an iframe. */
  embedUrl: string;
}

/**
 * Reads a video link. Only YouTube and Vimeo over https are accepted; the player address is built
 * from the id alone, so nothing else of the link reaches the page. Returns null for anything else.
 */
export function parseVideoUrl(value: string): ProductVideoRef | null {
  if (value.length > 300 || /\s/.test(value)) return null;
  const youtube = YOUTUBE_LINK.exec(value)?.[1];
  if (youtube) {
    return { provider: 'youtube', embedUrl: `https://www.youtube-nocookie.com/embed/${youtube}` };
  }
  const vimeo = VIMEO_LINK.exec(value)?.[1];
  return vimeo ? { provider: 'vimeo', embedUrl: `https://player.vimeo.com/video/${vimeo}` } : null;
}

const YOUTUBE_LINK =
  /^https:\/\/(?:youtu\.be\/|(?:www\.|m\.)?youtube\.com\/(?:watch\?(?:[^#]*&)?v=|shorts\/|embed\/))([A-Za-z0-9_-]{11})(?:[?&#/]|$)/;
const VIMEO_LINK =
  /^https:\/\/(?:(?:www\.)?vimeo\.com\/|player\.vimeo\.com\/video\/)([0-9]{6,12})\/?(?:[?#]|$)/;

const VideoUrl = z
  .string()
  .trim()
  .max(300)
  .refine((v) => parseVideoUrl(v) !== null, 'Use a YouTube or Vimeo link');

const productFields = {
  specifications: z.array(ProductSpecification).max(MAX_SPECIFICATIONS),
  videoUrl: VideoUrl.nullable(),
  title: text(200),
  slug: Slug,
  description: optionalText(10_000),
  brand: optionalText(60),
  seoTitle: optionalText(70),
  seoDescription: optionalText(320),
  categoryIds: z.array(z.uuid()).max(MAX_PRODUCT_CATEGORIES),
};

export const ProductCreate = z
  .object({
    title: productFields.title,
    /** Made from the title when omitted. */
    slug: productFields.slug.optional(),
    /** Plain text. */
    description: productFields.description.optional(),
    brand: productFields.brand.optional(),
    seoTitle: productFields.seoTitle.optional(),
    seoDescription: productFields.seoDescription.optional(),
    specifications: productFields.specifications.optional(),
    videoUrl: productFields.videoUrl.optional(),
    categoryIds: productFields.categoryIds.optional(),
    /** Up to three options such as Size and Colour. None for a simple product. */
    options: z.array(OptionInput).max(MAX_PRODUCT_OPTIONS).optional(),
    /** At least one. A simple product has exactly one, with no option values. */
    variants: z.array(VariantCreate).min(1).max(MAX_PRODUCT_VARIANTS),
  })
  .superRefine((product, ctx) => {
    const options = product.options ?? [];
    const names = new Set<string>();
    options.forEach((option, i) => {
      const key = option.name.toLowerCase();
      if (names.has(key)) {
        ctx.addIssue({ code: 'custom', path: ['options', i, 'name'], message: 'Duplicate option' });
      }
      names.add(key);
    });
    for (const issue of variantOptionIssues(options, product.variants)) {
      ctx.addIssue({ code: 'custom', path: ['variants', ...issue.path], message: issue.message });
    }
    const skus = new Set<string>();
    product.variants.forEach((variant, i) => {
      if (variant.sku == null) return;
      if (skus.has(variant.sku)) {
        ctx.addIssue({
          code: 'custom',
          path: ['variants', i, 'sku'],
          message: 'Two variants have this SKU',
        });
      }
      skus.add(variant.sku);
    });
    const currencies = new Set(product.variants.map((v) => v.price.currency));
    if (currencies.size > 1) {
      ctx.addIssue({
        code: 'custom',
        path: ['variants'],
        message: 'All variants use one currency',
      });
    }
  })
  .meta({ id: 'ProductCreate' });
export type ProductCreate = z.infer<typeof ProductCreate>;

export const ProductUpdate = atLeastOneKey(
  z.object({
    title: productFields.title.optional(),
    slug: productFields.slug.optional(),
    description: productFields.description.optional(),
    brand: productFields.brand.optional(),
    seoTitle: productFields.seoTitle.optional(),
    seoDescription: productFields.seoDescription.optional(),
    /** The complete list, in order. */
    specifications: productFields.specifications.optional(),
    /** A YouTube or Vimeo link; null removes it. */
    videoUrl: productFields.videoUrl.optional(),
    /** The complete list of categories the product is in. */
    categoryIds: productFields.categoryIds.optional(),
  }),
).meta({ id: 'ProductUpdate' });
export type ProductUpdate = z.infer<typeof ProductUpdate>;

export const ProductOptionValue = z
  .object({ id: z.uuid(), value: z.string(), position: z.number().int() })
  .meta({ id: 'ProductOptionValue' });

export const ProductOption = z
  .object({
    id: z.uuid(),
    name: z.string(),
    position: z.number().int(),
    values: z.array(ProductOptionValue),
  })
  .meta({ id: 'ProductOption' });
export type ProductOption = z.infer<typeof ProductOption>;

export const VariantOptionValue = z
  .object({
    optionId: z.uuid(),
    option: z.string(),
    valueId: z.uuid(),
    value: z.string(),
  })
  .meta({ id: 'VariantOptionValue' });

export const ProductVariant = z
  .object({
    id: z.uuid(),
    sku: z.string().nullable(),
    price: Price,
    compareAtPrice: Price.nullable(),
    costPrice: Price.nullable(),
    position: z.number().int(),
    optionValues: z.array(VariantOptionValue),
    createdAt: isoDate,
    updatedAt: isoDate,
  })
  .meta({ id: 'ProductVariant' });
export type ProductVariant = z.infer<typeof ProductVariant>;

/** One generated file of a product image: a width in one format, at a relative api path. */
export const ProductImageFile = z
  .object({
    width: z.number().int().min(1),
    height: z.number().int().min(1),
    format: z.enum(['webp', 'avif']),
    /** Path on the dashboard host (needs the staff session), for previews. */
    url: z.string(),
    bytes: z.number().int().min(0),
  })
  .meta({ id: 'ProductImageFile' });
export type ProductImageFile = z.infer<typeof ProductImageFile>;

export const ProductImage = z
  .object({
    id: z.uuid(),
    /**
     * Random key of the stored files. The storefront serves them at
     * `/api/v1/store/media/{assetKey}/w{width}.{format}` on the store host, only while the
     * product is published.
     */
    assetKey: z.string().regex(/^[0-9a-f]{32}$/),
    altText: z.string().nullable(),
    /** Order in the gallery, 0 first; the first image is the product's main image. */
    position: z.number().int().min(0),
    width: z.number().int().min(1),
    height: z.number().int().min(1),
    files: z.array(ProductImageFile),
    createdAt: isoDate,
    updatedAt: isoDate,
  })
  .meta({ id: 'ProductImage' });
export type ProductImage = z.infer<typeof ProductImage>;

export const ProductImageList = z
  .object({ data: z.array(ProductImage) })
  .meta({ id: 'ProductImageList' });
export type ProductImageList = z.infer<typeof ProductImageList>;

export const ProductImageUpdate = z
  .object({ altText: z.string().trim().max(IMAGE_ALT_MAX).nullable() })
  .meta({ id: 'ProductImageUpdate' });
export type ProductImageUpdate = z.infer<typeof ProductImageUpdate>;

/** The complete list of the product's image ids, in the new order. */
export const ProductImageOrder = z
  .object({
    imageIds: z
      .array(z.uuid())
      .min(1)
      .max(MAX_PRODUCT_IMAGES)
      .refine((ids) => new Set(ids).size === ids.length, { message: 'Each image appears once' }),
  })
  .meta({ id: 'ProductImageOrder' });
export type ProductImageOrder = z.infer<typeof ProductImageOrder>;

export const Product = z
  .object({
    id: z.uuid(),
    title: z.string(),
    slug: Slug,
    description: z.string().nullable(),
    brand: z.string().nullable(),
    status: ProductStatus,
    seoTitle: z.string().nullable(),
    seoDescription: z.string().nullable(),
    specifications: z.array(ProductSpecification),
    videoUrl: z.string().nullable(),
    categoryIds: z.array(z.uuid()),
    options: z.array(ProductOption),
    variants: z.array(ProductVariant),
    images: z.array(ProductImage),
    /** Also sent as the `ETag` header; send it back as `If-Match` to refuse a stale update. */
    version: z.number().int().min(1),
    publishedAt: isoDate.nullable(),
    archivedAt: isoDate.nullable(),
    createdAt: isoDate,
    updatedAt: isoDate,
  })
  .meta({ id: 'Product' });
export type Product = z.infer<typeof Product>;

/** A row of the product list: no options or variants, but the price range and variant count. */
export const ProductSummary = z
  .object({
    id: z.uuid(),
    title: z.string(),
    slug: Slug,
    status: ProductStatus,
    variantCount: z.number().int().min(0),
    priceFrom: Price.nullable(),
    priceTo: Price.nullable(),
    version: z.number().int().min(1),
    createdAt: isoDate,
    updatedAt: isoDate,
  })
  .meta({ id: 'ProductSummary' });
export type ProductSummary = z.infer<typeof ProductSummary>;

export const PRODUCT_SORT_FIELDS = ['createdAt', 'updatedAt', 'title'] as const;
export const ProductListQuery = PageQuery.extend({
  sort: sortParam(PRODUCT_SORT_FIELDS, '-createdAt'),
  /** Archived products are listed only when asked for. */
  status: ProductStatus.optional(),
  categoryId: z.uuid().optional(),
  /** Words in the title, case-insensitive. */
  q: z.string().trim().min(1).max(100).optional(),
});
export type ProductListQuery = z.infer<typeof ProductListQuery>;

export const ProductPage = pageOf(ProductSummary).meta({ id: 'ProductPage' });
export const ProductVariantList = z
  .object({ data: z.array(ProductVariant) })
  .meta({ id: 'ProductVariantList' });
