import { Inject, Injectable } from '@nestjs/common';
import {
  MAX_IMPORT_ROWS,
  MAX_PRODUCT_OPTIONS,
  MAX_STOCK,
  ProductCreate,
  ProductUpdate,
  SLUG_PATTERN,
  VariantUpdate,
  type Product,
  type ProductImportRequest,
  type ProductImportResult,
} from '@storeforge/contracts';
import { createTenantDb, type TenantDb, type TenantTx } from '@storeforge/db';
import type pg from 'pg';
import type { TenantContextOf } from '../../platform/auth/index.js';
import { PG_POOL } from '../../platform/db/index.js';
import {
  CsvError,
  ProblemException,
  decimalAmount,
  parseAmount,
  parseCsv,
  toCsv,
  unguardCell,
} from '../../platform/http/index.js';
import { CatalogBulk, type VariantChange } from '../catalog/index.js';
import { InventoryService, type StockChange } from '../inventory/index.js';

const OPTION_COLUMNS = Array.from({ length: MAX_PRODUCT_OPTIONS }, (_, i) => ({
  name: `option${i + 1}_name`,
  value: `option${i + 1}_value`,
}));
export const PRODUCT_COLUMNS = [
  'handle',
  'title',
  'description',
  'brand',
  'status',
  'categories',
  ...OPTION_COLUMNS.flatMap((o) => [o.name, o.value]),
  'sku',
  'price',
  'compare_at_price',
  'cost_price',
  'stock',
];
const MAX_EXPORT_VARIANTS = 10_000;
const MAX_ERRORS = 200;

interface Row {
  /** Spreadsheet row number: the header is 1. */
  number: number;
  cells: Record<string, string>;
  price?: number | undefined;
  compareAtPrice?: number | undefined;
  costPrice?: number | undefined;
  stock?: number | undefined;
}

type ImportError = ProductImportResult['errors'][number];

/** Thrown to roll the whole import back: for a dry run, and when any row is wrong. */
class Rollback extends Error {}

/** A problem with one row, raised while a product is applied. */
class RowError extends Error {
  constructor(
    readonly row: number,
    readonly column: string | null,
    message: string,
  ) {
    super(message);
  }
}

/**
 * Products as CSV, one row per variant; rows with the same `handle` (the product's slug) are one
 * product. An import is all or nothing: each product is applied in a savepoint so every bad row
 * is reported, and a dry run is the same work rolled back.
 */
@Injectable()
export class ProductCsvService {
  private readonly tenantDb: TenantDb;

  constructor(
    @Inject(PG_POOL) pool: pg.Pool,
    private readonly catalog: CatalogBulk,
    private readonly inventory: InventoryService,
  ) {
    this.tenantDb = createTenantDb(pool);
  }

  export(ctx: TenantContextOf): Promise<string> {
    return this.tenantDb.run(ctx, async (tx) => {
      const variants = await this.catalog.exportVariants(tx, MAX_EXPORT_VARIANTS);
      const stock = await this.inventory.available(
        tx,
        variants.map((v) => v.variantId),
      );
      let previous: string | undefined;
      const rows = variants.map((v) => {
        const first = v.productId !== previous;
        previous = v.productId;
        const money = (amount: number | null) =>
          amount === null ? '' : decimalAmount(amount, v.currency);
        return [
          v.slug,
          first ? v.title : '',
          first ? v.description : '',
          first ? v.brand : '',
          first ? v.status : '',
          first ? v.categories.join(';') : '',
          ...OPTION_COLUMNS.flatMap((_, i) => [v.options[i]?.name, v.options[i]?.value]),
          v.sku,
          money(v.priceAmount),
          money(v.compareAtAmount),
          money(v.costAmount),
          stock.get(v.variantId) ?? 0,
        ];
      });
      return toCsv([PRODUCT_COLUMNS, ...rows]);
    });
  }

  async import(ctx: TenantContextOf, input: ProductImportRequest): Promise<ProductImportResult> {
    const result: ProductImportResult = {
      dryRun: input.dryRun,
      applied: false,
      rows: 0,
      productsCreated: 0,
      productsUpdated: 0,
      variantsUpdated: 0,
      errors: [],
    };
    try {
      await this.tenantDb.run(ctx, async (tx) => {
        const currency = await this.catalog.currency(tx);
        const rows = readRows(input.csv, currency, result.errors);
        result.rows = rows.length;
        // A file whose layout is wrong is not worth applying row by row.
        if (result.errors.some((e) => e.row === 1)) throw new Rollback();
        const invalid = new Set(result.errors.map((e) => e.row));
        const categories = await this.catalog.categoryIds(tx);
        const stock: StockChange[] = [];
        for (const group of groups(rows, result.errors)) {
          if (group.some((r) => invalid.has(r.number))) continue;
          try {
            // A savepoint: a product that fails leaves nothing behind and the rest still run.
            const done = await tx.transaction((sp) =>
              this.applyProduct(sp, ctx, currency, categories, group),
            );
            result.productsCreated += done.created;
            result.productsUpdated += done.updated;
            result.variantsUpdated += done.variants;
            stock.push(...done.stock);
          } catch (err) {
            result.errors.push(rowError(err, group[0]!.number));
          }
        }
        if (input.dryRun || result.errors.length > 0) throw new Rollback();
        if (stock.length > 0) {
          await this.inventory.adjustMany(tx, ctx, stock, 'recount', 'CSV import');
        }
      });
      result.applied = true;
    } catch (err) {
      if (!(err instanceof Rollback)) throw err;
    }
    result.errors = result.errors.sort((a, b) => a.row - b.row).slice(0, MAX_ERRORS);
    return result;
  }

  private async applyProduct(
    tx: TenantTx,
    ctx: TenantContextOf,
    currency: string,
    categories: ReadonlyMap<string, string>,
    rows: Row[],
  ) {
    const first = rows[0]!;
    const handle = first.cells.handle ?? '';
    if (handle && (!SLUG_PATTERN.test(handle) || handle.length > 80)) {
      throw new RowError(first.number, 'handle', 'Use lower-case letters, digits and hyphens');
    }
    const categoryIds = first.cells.categories
      ? first.cells.categories
          .split(/[;|]/)
          .map((s) => s.trim())
          .filter(Boolean)
          .map((slug) => {
            const id = categories.get(slug);
            if (!id) throw new RowError(first.number, 'categories', `No category "${slug}"`);
            return id;
          })
      : undefined;
    const existing = handle ? await this.catalog.productBySlug(tx, handle) : undefined;
    return existing
      ? this.update(tx, ctx, existing, categoryIds, rows)
      : this.create(tx, ctx, currency, handle, categoryIds, rows);
  }

  private async create(
    tx: TenantTx,
    ctx: TenantContextOf,
    currency: string,
    handle: string,
    categoryIds: string[] | undefined,
    rows: Row[],
  ) {
    const first = rows[0]!;
    const names = OPTION_COLUMNS.map((c) => first.cells[c.name] ?? '');
    const options = names.flatMap((name, i) => {
      if (!name) return [];
      const column = OPTION_COLUMNS[i]!;
      const values = [...new Set(rows.map((r) => r.cells[column.value] ?? '').filter(Boolean))];
      return [{ name, values, column }];
    });
    const money = (amount: number) => ({ amount, currency });
    const variants = rows.map((r) => {
      if (r.price === undefined) throw new RowError(r.number, 'price', 'A new product needs one');
      return {
        price: money(r.price),
        ...(r.cells.sku ? { sku: r.cells.sku } : {}),
        ...(r.compareAtPrice === undefined ? {} : { compareAtPrice: money(r.compareAtPrice) }),
        ...(r.costPrice === undefined ? {} : { costPrice: money(r.costPrice) }),
        ...(options.length === 0
          ? {}
          : {
              optionValues: Object.fromEntries(
                options.map((o) => [o.name, r.cells[o.column.value] ?? '']),
              ),
            }),
      };
    });
    const parsed = ProductCreate.safeParse({
      title: first.cells.title ?? '',
      ...(handle ? { slug: handle } : {}),
      ...(first.cells.description ? { description: first.cells.description } : {}),
      ...(first.cells.brand ? { brand: first.cells.brand } : {}),
      ...(categoryIds ? { categoryIds } : {}),
      ...(options.length > 0
        ? { options: options.map(({ name, values }) => ({ name, values })) }
        : {}),
      variants,
    });
    if (!parsed.success) {
      const issue = parsed.error.issues[0]!;
      const [head, index, field] = issue.path;
      const row = head === 'variants' && typeof index === 'number' ? rows[index]! : first;
      const column = head === 'variants' ? columnOf(field) : columnOf(head);
      throw new RowError(row.number, column, issue.message);
    }
    const product = await this.catalog.create(tx, ctx, parsed.data);
    const stock = product.variants.flatMap((v, i): StockChange[] => {
      const quantity = rows[i]?.stock;
      return quantity ? [{ variantId: v.id, quantity }] : [];
    });
    return { created: 1, updated: 0, variants: 0, stock };
  }

  private async update(
    tx: TenantTx,
    ctx: TenantContextOf,
    product: Product,
    categoryIds: string[] | undefined,
    rows: Row[],
  ) {
    const first = rows[0]!;
    if (product.status === 'archived') {
      throw new RowError(first.number, 'handle', 'This product is archived');
    }
    const fields = {
      ...changedText('title', first.cells.title, product.title),
      ...changedText('description', first.cells.description, product.description),
      ...changedText('brand', first.cells.brand, product.brand),
      ...(categoryIds && !sameSet(categoryIds, product.categoryIds) ? { categoryIds } : {}),
    };
    if (Object.keys(fields).length > 0) {
      const parsed = ProductUpdate.safeParse(fields);
      if (!parsed.success) {
        const issue = parsed.error.issues[0]!;
        throw new RowError(first.number, columnOf(issue.path[0]), issue.message);
      }
      await this.catalog.updateProduct(tx, ctx, product.id, parsed.data);
    }

    const available = await this.inventory.available(
      tx,
      product.variants.map((v) => v.id),
    );
    const taken = new Set<string>();
    const changes: (VariantChange & { row: number })[] = [];
    const stock: StockChange[] = [];
    for (const r of rows) {
      const variant = matchVariant(product, r);
      if (!variant) {
        throw new RowError(
          r.number,
          'sku',
          'No variant with this SKU or these options. Add new variants in the product editor.',
        );
      }
      if (taken.has(variant.id)) {
        throw new RowError(r.number, null, 'Another row already changes this variant');
      }
      taken.add(variant.id);
      const sku = r.cells.sku;
      if (sku && !VariantUpdate.safeParse({ sku }).success) {
        throw new RowError(r.number, 'sku', 'Use letters, digits and . _ / -, up to 64');
      }
      const change = {
        ...(sku && sku !== variant.sku ? { sku } : {}),
        ...(r.price !== undefined && r.price !== variant.price.amount ? { price: r.price } : {}),
        ...(r.compareAtPrice !== undefined && r.compareAtPrice !== variant.compareAtPrice?.amount
          ? { compareAtPrice: r.compareAtPrice }
          : {}),
        ...(r.costPrice !== undefined && r.costPrice !== variant.costPrice?.amount
          ? { costPrice: r.costPrice }
          : {}),
      };
      if (Object.keys(change).length > 0) {
        const price = r.price ?? variant.price.amount;
        const compareAt = r.compareAtPrice ?? variant.compareAtPrice?.amount;
        if (compareAt !== undefined && compareAt <= price) {
          throw new RowError(r.number, 'compare_at_price', 'Must be higher than the price');
        }
        changes.push({ variantId: variant.id, row: r.number, ...change });
      }
      if (r.stock !== undefined && r.stock !== (available.get(variant.id) ?? 0)) {
        stock.push({ variantId: variant.id, quantity: r.stock });
      }
    }
    await this.catalog.updateVariants(
      tx,
      ctx,
      changes.map(({ row: _row, ...change }) => change),
    );
    const variants = new Set([...changes.map((c) => c.variantId), ...stock.map((s) => s.variantId)])
      .size;
    const updated = Object.keys(fields).length > 0 || variants > 0 ? 1 : 0;
    return { created: 0, updated, variants, stock };
  }
}

/** The header and cells of the file, amounts and stock parsed, problems added to `errors`. */
function readRows(csv: string, currency: string, errors: ImportError[]): Row[] {
  const fail = (row: number, column: string | null, message: string) =>
    errors.push({ row, column, message });
  let records: string[][];
  try {
    records = parseCsv(csv);
  } catch (err) {
    if (!(err instanceof CsvError)) throw err;
    fail(1, null, `Row ${err.row}: ${err.message}`);
    return [];
  }
  const header = (records[0] ?? []).map((h) => h.trim().toLowerCase());
  for (const name of header) {
    if (!PRODUCT_COLUMNS.includes(name)) fail(1, name, 'Unknown column');
  }
  if (new Set(header).size !== header.length) fail(1, null, 'A column appears twice');
  if (!header.includes('handle') && !header.includes('title')) {
    fail(1, null, 'The file needs a handle or a title column');
  }
  const body = records
    .slice(1)
    .map((record, i) => ({ record, number: i + 2 }))
    .filter(({ record }) => record.some((c) => c.trim() !== ''));
  if (body.length === 0) fail(1, null, 'The file has no rows');
  if (body.length > MAX_IMPORT_ROWS) fail(1, null, `At most ${MAX_IMPORT_ROWS} rows at a time`);
  if (errors.length > 0) return [];

  const skus = new Map<string, number>();
  return body.map(({ record, number }) => {
    const cells = Object.fromEntries(
      header.map((name, i) => [name, unguardCell((record[i] ?? '').trim()).trim()]),
    );
    const row: Row = { number, cells };
    if (record.length > header.length) fail(number, null, 'More cells than the header');
    const amount = (column: string) => {
      const text = cells[column];
      if (!text) return undefined;
      const value = parseAmount(text, currency);
      if (value === null) fail(number, column, 'Not an amount, for example 1250 or 1250.50');
      return value ?? undefined;
    };
    row.price = amount('price');
    row.compareAtPrice = amount('compare_at_price');
    row.costPrice = amount('cost_price');
    if (cells.stock) {
      const quantity = /^\d+$/.test(cells.stock) ? Number(cells.stock) : NaN;
      if (quantity <= MAX_STOCK) row.stock = quantity;
      else fail(number, 'stock', 'A whole number of units, 0 or more');
    }
    if (cells.sku) {
      const first = skus.get(cells.sku);
      if (first !== undefined) fail(number, 'sku', `Same SKU as row ${first}`);
      else skus.set(cells.sku, number);
    }
    return row;
  });
}

/** Rows of one product, in file order. Rows without a handle are new products, by title. */
function groups(rows: Row[], errors: ImportError[]): Row[][] {
  const out = new Map<string, Row[]>();
  for (const row of rows) {
    const { handle, title } = row.cells;
    if (!handle && !title) {
      errors.push({ row: row.number, column: 'handle', message: 'Give a handle or a title' });
      continue;
    }
    const key = handle ? `h:${handle}` : `t:${title}`;
    out.set(key, [...(out.get(key) ?? []), row]);
  }
  return [...out.values()];
}

function matchVariant(product: Product, row: Row) {
  const { sku } = row.cells;
  const bySku = sku ? product.variants.find((v) => v.sku === sku) : undefined;
  if (bySku) return bySku;
  const given = OPTION_COLUMNS.flatMap((c) => {
    const name = row.cells[c.name];
    const value = row.cells[c.value];
    return value ? [{ name, value, index: OPTION_COLUMNS.indexOf(c) }] : [];
  });
  if (given.length === 0) return product.variants.length === 1 ? product.variants[0] : undefined;
  if (given.length !== product.options.length) return undefined;
  return product.variants.find((v) =>
    given.every((g) => {
      const option = g.name
        ? v.optionValues.find((o) => o.option === g.name)
        : v.optionValues[g.index];
      return option?.value === g.value;
    }),
  );
}

function changedText<K extends string>(
  key: K,
  next: string | undefined,
  current: string | null,
): Partial<Record<K, string>> {
  // Line breaks differ between spreadsheets; that alone is not a change.
  const same = (a: string) => a.replace(/\r\n?/g, '\n').trim();
  return next && same(next) !== same(current ?? '') ? ({ [key]: next } as Record<K, string>) : {};
}

const sameSet = (a: readonly string[], b: readonly string[]) =>
  new Set(a).size === new Set(b).size && a.every((x) => b.includes(x));

const COLUMN_OF: Record<string, string> = {
  title: 'title',
  slug: 'handle',
  description: 'description',
  brand: 'brand',
  categoryIds: 'categories',
  options: 'option1_name',
  optionValues: 'option1_value',
  sku: 'sku',
  price: 'price',
  compareAtPrice: 'compare_at_price',
  costPrice: 'cost_price',
};
const columnOf = (field: unknown): string | null =>
  typeof field === 'string' ? (COLUMN_OF[field] ?? null) : null;

function rowError(err: unknown, row: number): ImportError {
  if (err instanceof RowError) return { row: err.row, column: err.column, message: err.message };
  // Refusals the catalog words for people (a SKU or handle already used, a wrong currency).
  if (err instanceof ProblemException) {
    const { detail, title, code } = err.problem;
    return { row, column: null, message: detail ?? title ?? code };
  }
  throw err;
}
