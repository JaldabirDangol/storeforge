/**
 * How the words of a storefront search meet products, and how well. A word matches when it is
 * part of the title or brand, is found by PostgreSQL full-text search in the product's text, or
 * names a category the product is in. Words the merchant listed as synonyms stand for each
 * other. In the second, forgiving pass (`fuzzy`), a word also matches with two neighbouring
 * letters swapped, or when pg_trgm finds a similar word in the title or brand.
 */
import { product, productCategory } from '@storeforge/db';
import { ilike, or, sql, type SQL } from 'drizzle-orm';
import { likeContains } from './keyset.js';

export interface SearchWords {
  /** What the shopper typed, without any price phrase. */
  q?: string | undefined;
  /** Groups of words or phrases that mean the same. */
  synonyms?: readonly (readonly string[])[] | undefined;
  /** Allow misspellings. Used only when the words as typed match nothing. */
  fuzzy?: boolean | undefined;
  /** Words may also name one of these categories. */
  searchCategories?: readonly { id: string; name: string; parentId: string | null }[] | undefined;
}

const MAX_CONCEPTS = 8;
/** Shorter words have too little to go by when guessing what was meant. */
const FUZZY_MIN_LENGTH = 4;
const FUZZY_SIMILARITY = 0.4;

/**
 * The things asked for: each a list of alternatives. A synonym group's word or phrase in the
 * query becomes the whole group; every other word stands alone. All of them must match.
 */
export function searchConcepts(
  q: string | undefined,
  synonyms: readonly (readonly string[])[] = [],
): string[][] {
  let text = ` ${(q ?? '').toLowerCase().split(/\s+/).filter(Boolean).join(' ')} `;
  const found: string[][] = [];
  // Longest first, so "t shirt" is taken before "shirt".
  const terms = synonyms
    .flatMap((group) => group.map((term) => ({ term, group })))
    .sort((a, b) => b.term.length - a.term.length);
  for (const { term, group } of terms) {
    const at = text.indexOf(` ${term} `);
    if (at < 0) continue;
    text = `${text.slice(0, at)} ${text.slice(at + term.length + 2)}`;
    found.push([...group]);
  }
  return [
    ...found,
    ...text
      .split(' ')
      .filter(Boolean)
      .map((w) => [w]),
  ].slice(0, MAX_CONCEPTS);
}

/** The word with each pair of neighbouring letters swapped: the commonest typing slip. */
export function swapped(word: string): string[] {
  const out = new Set<string>();
  for (let i = 0; i + 1 < word.length; i += 1) {
    out.add(word.slice(0, i) + word[i + 1]! + word[i]! + word.slice(i + 2));
  }
  out.delete(word);
  return [...out];
}

export const inCategories = (ids: readonly string[]) =>
  sql`exists (select 1 from ${productCategory} where ${productCategory.tenantId} = ${product.tenantId}
    and ${productCategory.productId} = ${product.id}
    and ${productCategory.categoryId} = any(${sql.param([...ids])}::uuid[]))`;

const vector = sql`${product}.search_vector`;
const phrase = (text: string) => sql`phraseto_tsquery('english'::regconfig, ${text})`;
const similarity = (word: string, column: SQL) =>
  sql`app.word_similarity(${word}, lower(${column}))`;

/** The categories a word names, with their subcategories. */
function namedCategories(word: string, categories: NonNullable<SearchWords['searchCategories']>) {
  // "smartphones" also finds the category "Smartphone".
  const stem = word.replace(/(?<=...)s$/, '');
  const named = categories.filter((c) => c.name.toLowerCase().includes(stem)).map((c) => c.id);
  return categories
    .filter((c) => named.includes(c.id) || (c.parentId !== null && named.includes(c.parentId)))
    .map((c) => c.id);
}

const inTitle = (word: string) => ilike(product.title, likeContains(word));
const inBrand = (word: string) => ilike(product.brand, likeContains(word));

function alternativeMatch(word: string, words: SearchWords): SQL {
  const categories = namedCategories(word, words.searchCategories ?? []);
  const typos = words.fuzzy && word.length >= FUZZY_MIN_LENGTH && !word.includes(' ');
  return or(
    inTitle(word),
    inBrand(word),
    sql`${vector} @@ ${phrase(word)}`,
    categories.length > 0 ? inCategories(categories) : undefined,
    ...(typos
      ? [
          ...swapped(word).flatMap((w) => [inTitle(w), inBrand(w)]),
          sql`${similarity(word, sql`${product.title}`)} >= ${FUZZY_SIMILARITY}`,
          sql`${similarity(word, sql`coalesce(${product.brand}, '')`)} >= ${FUZZY_SIMILARITY}`,
        ]
      : []),
  )!;
}

/** One condition per thing asked for; a product must meet them all. */
export function wordConditions(words: SearchWords): SQL[] {
  return searchConcepts(words.q, words.synonyms).map((alternatives) =>
    or(...alternatives.map((w) => alternativeMatch(w, words)))!,
  );
}

/**
 * How well a matching product fits, higher first. The title counts most, then the brand, then
 * the category; full-text rank and trigram similarity order products those leave level.
 */
export function relevance(words: SearchWords): SQL<number> {
  const concepts = searchConcepts(words.q, words.synonyms);
  if (concepts.length === 0) return sql<number>`0::float8`;
  const scores = concepts.map((alternatives) => {
    const each = alternatives.map((word) => {
      const categories = namedCategories(word, words.searchCategories ?? []);
      return sql`(case when ${inTitle(word)} then 4 else 0 end
        + case when ' ' || lower(${product.title}) like ${`% ${likeContains(word).slice(1)}`} then 2 else 0 end
        + case when ${inBrand(word)} then 2 else 0 end
        + ${categories.length > 0 ? sql`case when ${inCategories(categories)} then 1 else 0 end` : sql`0`}
        + ts_rank(${vector}, ${phrase(word)}))`;
    });
    return sql`greatest(${sql.join(each, sql`, `)})`;
  });
  const typed = concepts.map((c) => c[0]).join(' ');
  // Rounded so that the value in a page cursor compares equal to the one computed again.
  return sql<number>`round((${sql.join(scores, sql` + `)}
    + ${similarity(typed, sql`${product.title}`)})::numeric, 6)::float8`;
}
