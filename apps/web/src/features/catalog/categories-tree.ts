import type { Category, CatalogApi } from './api';

export interface CategoryNode {
  category: Category;
  children: Category[];
}

const byPosition = (a: Category, b: Category) =>
  a.position - b.position || a.name.localeCompare(b.name);

/**
 * Two levels, as the API allows: top-level categories in order, each with its subcategories in
 * order. A category whose parent is missing from the list is shown at the top level.
 */
export function buildTree(categories: readonly Category[]): CategoryNode[] {
  const ids = new Set(categories.map((c) => c.id));
  const top = categories.filter((c) => c.parentId === null || !ids.has(c.parentId));
  return [...top].sort(byPosition).map((category) => ({
    category,
    children: categories.filter((c) => c.parentId === category.id).sort(byPosition),
  }));
}

/** "Clothing" or "Clothing / Shirts", for pickers and filters. */
export function categoryLabels(categories: readonly Category[]): { id: string; label: string }[] {
  return buildTree(categories).flatMap(({ category, children }) => [
    { id: category.id, label: category.name },
    ...children.map((child) => ({ id: child.id, label: `${category.name} / ${child.name}` })),
  ]);
}

const MAX_PAGES = 10;

/** Every category of the store (the API pages at 100). Stops at 1,000 as a safety limit. */
export async function loadAllCategories(api: CatalogApi) {
  const all: Category[] = [];
  let cursor: string | undefined;
  for (let i = 0; i < MAX_PAGES; i += 1) {
    const result = await api.listCategories({ limit: 100, cursor });
    if (!result.ok) return result;
    all.push(...result.data.data);
    if (!result.data.page.hasMore || !result.data.page.nextCursor) break;
    cursor = result.data.page.nextCursor;
  }
  return { ok: true as const, data: all, etag: null };
}
