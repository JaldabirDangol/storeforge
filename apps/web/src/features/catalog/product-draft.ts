/**
 * The product create form as plain data, and the pure steps from what the person typed to the
 * request body. Kept free of React so every rule can be tested without a browser.
 */
import {
  MAX_OPTION_VALUES,
  MAX_PRODUCT_OPTIONS,
  MAX_PRODUCT_VARIANTS,
  SLUG_PATTERN,
  generateVariantCombinations,
} from '@storeforge/contracts';
import type { ProductCreate } from './api';
import { parsePrice } from './money-input';

export interface OptionDraft {
  /** Stable React key; the name can change while typing. */
  key: string;
  name: string;
  /** Values typed as a comma-separated list: "S, M, L". */
  valuesText: string;
}

export interface VariantDraft {
  /** The option values this row stands for; empty for a simple product. */
  optionValues: Record<string, string>;
  sku: string;
  /** In major units as typed, e.g. "1250.50". */
  price: string;
  compareAt: string;
  /** What a unit costs the business; empty for unknown. Staff only. */
  cost: string;
}

export interface ProductDraft {
  title: string;
  slug: string;
  description: string;
  brand: string;
  seoTitle: string;
  seoDescription: string;
  categoryIds: string[];
  options: OptionDraft[];
  variants: VariantDraft[];
}

export function emptyVariant(optionValues: Record<string, string> = {}): VariantDraft {
  return { optionValues, sku: '', price: '', compareAt: '', cost: '' };
}

export function emptyDraft(): ProductDraft {
  return {
    title: '',
    slug: '',
    description: '',
    brand: '',
    seoTitle: '',
    seoDescription: '',
    categoryIds: [],
    options: [],
    variants: [emptyVariant()],
  };
}

/** "S, M ,L,," becomes ["S","M","L"]; blanks are dropped, repeats (any case) kept once. */
export function parseValues(text: string): string[] {
  const seen = new Set<string>();
  const values: string[] = [];
  for (const part of text.split(',')) {
    const value = part.trim();
    const key = value.toLowerCase();
    if (value && !seen.has(key)) {
      seen.add(key);
      values.push(value);
    }
  }
  return values;
}

/** Options that are complete enough to build variants from. */
export function usableOptions(options: readonly OptionDraft[]) {
  return options
    .map((o) => ({ name: o.name.trim(), values: parseValues(o.valuesText) }))
    .filter((o) => o.name !== '' && o.values.length > 0);
}

function comboKey(values: Record<string, string>): string {
  return JSON.stringify(Object.values(values));
}

/**
 * Rebuilds the variant rows for the current options (via `generateVariantCombinations`). A row
 * whose combination already existed keeps what was typed; new combinations start empty, and a
 * product without options gets its single row back.
 */
export function syncVariants(
  options: readonly OptionDraft[],
  current: readonly VariantDraft[],
): VariantDraft[] {
  // A name that is momentarily empty (while being retyped) keeps its rows.
  const usable = usableOptions(
    options.map((o, i) => ({ ...o, name: o.name.trim() || `Option ${i + 1}` })),
  );
  // Matched by values in option order, so renaming an option keeps what was typed.
  const existing = new Map(current.map((v) => [comboKey(v.optionValues), v]));
  const combos = generateVariantCombinations(usable);
  if (usable.length === 0)
    return [current[0] ? { ...current[0], optionValues: {} } : emptyVariant()];
  return combos.map((combo) => {
    const kept = existing.get(comboKey(combo));
    return kept ? { ...kept, optionValues: combo } : emptyVariant(combo);
  });
}

/** Copies one price (and optional compare-at price) onto every row, for "same price for all". */
export function applyPriceToAll(
  variants: readonly VariantDraft[],
  price: string,
  compareAt: string,
): VariantDraft[] {
  return variants.map((v) => ({ ...v, price, compareAt }));
}

export interface DraftErrors {
  title?: string;
  slug?: string;
  seoTitle?: string;
  seoDescription?: string;
  description?: string;
  brand?: string;
  options: Record<number, { name?: string; values?: string }>;
  variants: Record<number, { sku?: string; price?: string; compareAt?: string; cost?: string }>;
  /** Problems with the variants as a whole (too many, none). */
  general?: string;
}

export type BuildResult = { ok: true; body: ProductCreate } | { ok: false; errors: DraftErrors };

export function hasErrors(errors: DraftErrors): boolean {
  return (
    Object.keys(errors).some((k) => k !== 'options' && k !== 'variants') ||
    Object.keys(errors.options).length > 0 ||
    Object.keys(errors.variants).length > 0
  );
}

const SKU_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._/-]{0,63}$/;

/** Checks the draft the way the API will, and builds the request body when it passes. */
export function buildProductCreate(draft: ProductDraft, currency: string): BuildResult {
  const errors: DraftErrors = { options: {}, variants: {} };

  const title = draft.title.trim();
  if (!title) errors.title = 'Enter a product name.';
  else if (title.length > 200) errors.title = 'Use 200 characters or fewer.';
  const slug = draft.slug.trim();
  if (slug && (!SLUG_PATTERN.test(slug) || slug.length > 80)) {
    errors.slug = 'Use lower-case letters, digits and single hyphens, up to 80 characters.';
  }
  if (draft.description.length > 10_000) errors.description = 'Use 10,000 characters or fewer.';
  if (draft.seoTitle.length > 70) errors.seoTitle = 'Use 70 characters or fewer.';
  if (draft.seoDescription.length > 320) errors.seoDescription = 'Use 320 characters or fewer.';

  if (draft.options.length > MAX_PRODUCT_OPTIONS) {
    errors.general = `A product can have at most ${MAX_PRODUCT_OPTIONS} options.`;
  }
  const seenNames = new Set<string>();
  draft.options.forEach((option, i) => {
    const name = option.name.trim();
    const values = parseValues(option.valuesText);
    const entry: { name?: string; values?: string } = {};
    if (!name) entry.name = 'Name this option, for example Size.';
    else if (name.length > 60) entry.name = 'Use 60 characters or fewer.';
    else if (seenNames.has(name.toLowerCase())) entry.name = 'Two options have this name.';
    seenNames.add(name.toLowerCase());
    if (values.length === 0) entry.values = 'Add at least one value, separated by commas.';
    else if (values.length > MAX_OPTION_VALUES) {
      entry.values = `Use at most ${MAX_OPTION_VALUES} values.`;
    } else if (values.some((v) => v.length > 60))
      entry.values = 'Each value can have 60 characters.';
    if (entry.name || entry.values) errors.options[i] = entry;
  });

  if (draft.variants.length === 0) errors.general = 'Add at least one variant.';
  if (draft.variants.length > MAX_PRODUCT_VARIANTS) {
    errors.general = `A product can have at most ${MAX_PRODUCT_VARIANTS} variants. Remove an option value.`;
  }

  const skus = new Set<string>();
  const variants: ProductCreate['variants'] = [];
  draft.variants.forEach((variant, i) => {
    const entry: { sku?: string; price?: string; compareAt?: string; cost?: string } = {};
    const price = parsePrice(variant.price, currency);
    if (variant.price.trim() === '') entry.price = 'Enter a price.';
    else if (price === null) entry.price = 'Enter an amount such as 1250 or 1250.50.';
    const compare =
      variant.compareAt.trim() === '' ? null : parsePrice(variant.compareAt, currency);
    if (variant.compareAt.trim() !== '') {
      if (compare === null) entry.compareAt = 'Enter an amount such as 1500.';
      else if (price !== null && compare <= price) {
        entry.compareAt = 'Must be higher than the price.';
      }
    }
    const cost = variant.cost.trim() === '' ? null : parsePrice(variant.cost, currency);
    if (variant.cost.trim() !== '' && cost === null) {
      entry.cost = 'Enter an amount such as 800.';
    }
    const sku = variant.sku.trim();
    if (sku) {
      if (!SKU_PATTERN.test(sku)) entry.sku = 'Use letters, digits and . _ / -, up to 64.';
      else if (skus.has(sku)) entry.sku = 'Two variants have this SKU.';
      skus.add(sku);
    }
    if (entry.sku || entry.price || entry.compareAt || entry.cost) errors.variants[i] = entry;
    else if (price !== null) {
      variants.push({
        sku: sku || null,
        price: { amount: price, currency },
        compareAtPrice: compare === null ? null : { amount: compare, currency },
        ...(cost === null ? {} : { costPrice: { amount: cost, currency } }),
        optionValues: variant.optionValues,
      });
    }
  });

  if (hasErrors(errors)) return { ok: false, errors };

  const options = usableOptions(draft.options);
  const body: ProductCreate = {
    title,
    ...(slug ? { slug } : {}),
    description: draft.description.trim() || null,
    brand: draft.brand.trim() || null,
    seoTitle: draft.seoTitle.trim() || null,
    seoDescription: draft.seoDescription.trim() || null,
    categoryIds: draft.categoryIds,
    options,
    variants,
  };
  return { ok: true, body };
}

/** Puts API field problems (`variants[2].price.amount`) onto the form's error shape. */
export function errorsFromApi(
  fields: Record<string, string>,
  messageOf: (code: string) => string,
): DraftErrors {
  const errors: DraftErrors = { options: {}, variants: {} };
  for (const [path, code] of Object.entries(fields)) {
    const message = messageOf(code);
    const variant = /^variants\[(\d+)\]\.(sku|price|compareAtPrice|costPrice)/.exec(path);
    const option = /^options\[(\d+)\]\.(name|values)/.exec(path);
    if (variant) {
      const i = Number(variant[1]);
      const key =
        variant[2] === 'compareAtPrice'
          ? 'compareAt'
          : variant[2] === 'costPrice'
            ? 'cost'
            : (variant[2] as 'sku' | 'price');
      errors.variants[i] = { ...errors.variants[i], [key]: message };
    } else if (option) {
      const i = Number(option[1]);
      errors.options[i] = { ...errors.options[i], [option[2] as 'name' | 'values']: message };
    } else if (
      path === 'title' ||
      path === 'slug' ||
      path === 'description' ||
      path === 'brand' ||
      path === 'seoTitle' ||
      path === 'seoDescription'
    ) {
      errors[path] = message;
    } else if (path.startsWith('variants')) {
      errors.general = message;
    }
  }
  return errors;
}
