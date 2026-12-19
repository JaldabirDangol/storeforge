import { category, product, type TenantTx } from '@storeforge/db';
import { eq, like, or } from 'drizzle-orm';

const MAX_SLUG = 80;

/**
 * A URL slug from free text: accents folded, lower-case, runs of anything else become one hyphen.
 * Text with no Latin letters or digits (Nepali, for example) gives `fallback`; the merchant can
 * set a slug by hand.
 */
export function slugify(input: string, fallback = 'item'): string {
  const slug = input
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, MAX_SLUG)
    .replace(/-+$/g, '');
  return slug === '' ? fallback : slug;
}

function escapeLike(value: string): string {
  return value.replace(/[\\%_]/g, (c) => `\\${c}`);
}

/**
 * The first free slug among `base`, `base-2`, `base-3`, ... in `column` (a tenant's slugs, as RLS
 * scopes the read). Two requests can still pick the same one at once; the unique index decides
 * and the loser gets a 409.
 */
export async function freeSlug(
  tx: TenantTx,
  kind: 'product' | 'category',
  base: string,
): Promise<string> {
  const table = kind === 'product' ? product : category;
  const rows = await tx
    .select({ slug: table.slug })
    .from(table)
    .where(or(eq(table.slug, base), like(table.slug, `${escapeLike(base)}-%`)));
  const taken = new Set(rows.map((r) => r.slug));
  if (!taken.has(base)) return base;
  for (let n = 2; n < 10_000; n += 1) {
    const suffix = `-${n}`;
    const candidate = `${base.slice(0, MAX_SLUG - suffix.length).replace(/-+$/g, '')}${suffix}`;
    if (!taken.has(candidate)) return candidate;
  }
  return `${base.slice(0, 60)}-${Date.now().toString(36)}`;
}
