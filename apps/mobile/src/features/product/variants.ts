/**
 * Variant choice, from the API's variant list only: which variant a set of choices names, and
 * which option values can be chosen. Nothing about price or stock is worked out here; the
 * chosen variant's own `price`, `compareAtPrice`, `inStock` and `left` are shown as they are.
 *
 * A value is offered when some variant in stock has it together with the values already chosen
 * for the options above it. So the first option always shows every value that can be bought,
 * and any variant in stock can be reached by choosing from the top down.
 */
import type { components } from '@/api';

export type StoreVariant = components['schemas']['StoreVariant'];
export interface ProductOption {
  name: string;
  values: string[];
}

/** The variant shown first: the first one in stock, else the first one. */
export function initialVariant(variants: readonly StoreVariant[]): StoreVariant | undefined {
  return variants.find((v) => v.inStock) ?? variants[0];
}

/**
 * The variant to show after choosing `value` for option `at`: one in stock if there is one, and
 * of those the one that keeps most of the other choices (as the web storefront does).
 */
export function pickVariant(
  variants: readonly StoreVariant[],
  current: StoreVariant,
  at: number,
  value: string,
): StoreVariant {
  const withValue = variants.filter((v) => v.values[at] === value);
  const score = (v: StoreVariant) => {
    let kept = 0;
    v.values.forEach((x, i) => {
      // Options above this one matter more: they were chosen first.
      if (i !== at && x === current.values[i]) kept += i < at ? 4 : 2;
    });
    // A variant that can be bought comes first, so a choice never lands on a sold-out one
    // while another is in stock.
    return (v.inStock ? 100 : 0) + kept;
  };
  return [...withValue].sort((a, b) => score(b) - score(a))[0] ?? current;
}

export type ValueState = 'available' | 'soldOut' | 'none';

/**
 * Whether `value` of option `at` can be chosen, given the current variant: `available` when a
 * variant in stock has it with the values chosen above; `soldOut` when such variants exist but
 * none is in stock; `none` when no variant has that combination.
 */
export function valueState(
  variants: readonly StoreVariant[],
  current: StoreVariant,
  at: number,
  value: string,
): ValueState {
  const matching = variants.filter(
    (v) => v.values[at] === value && current.values.slice(0, at).every((x, i) => v.values[i] === x),
  );
  if (matching.length === 0) return 'none';
  return matching.some((v) => v.inStock) ? 'available' : 'soldOut';
}

/** The text the API's stock fields mean: "Only 2 left" only when the API sends `left`. */
export function stockText(v: StoreVariant): {
  text: string;
  tone: 'success' | 'warning' | 'danger';
} {
  if (!v.inStock) return { text: 'Sold out', tone: 'danger' };
  if (v.left !== null && v.left > 0) return { text: `Only ${v.left} left`, tone: 'warning' };
  return { text: 'In stock', tone: 'success' };
}

/** "Blue / M" for the toast and the screen reader. */
export function variantLabel(options: readonly ProductOption[], v: StoreVariant): string {
  return options.length === 0 ? '' : v.values.join(' / ');
}
