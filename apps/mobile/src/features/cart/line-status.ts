import type { CartLine } from '@/api';
import type { BadgeTone } from '@/ui';

export interface LineNotice {
  label: string;
  message: string;
  tone: BadgeTone;
}

/** What a line's `status` means, in plain words. Null for a line that can be ordered. */
export function lineNotice(line: CartLine): LineNotice | null {
  switch (line.status) {
    case 'unavailable':
      return {
        label: 'Unavailable',
        message: 'No longer sold. Remove it to check out.',
        tone: 'neutral',
      };
    case 'out_of_stock':
      return {
        label: 'Out of stock',
        message: 'None left right now. Remove it or save it for later to check out.',
        tone: 'danger',
      };
    case 'insufficient_stock':
      return {
        label: line.availableQuantity === 1 ? 'Only 1 left' : `Only ${line.availableQuantity} left`,
        message: `You asked for ${line.quantity}. Lower the quantity to check out.`,
        tone: 'warning',
      };
    default:
      return null;
  }
}

/** Lines whose quantity can still be changed. */
export function canChangeQuantity(line: CartLine): boolean {
  return line.status === 'ok' || line.status === 'insufficient_stock';
}

/** A removed line can be put back only as it was: an existing variant that was in stock. */
export function canUndoRemove(line: CartLine): boolean {
  return line.variantId !== null && line.status === 'ok';
}

/** "Blue kurta, M / Red", for screen readers. */
export function lineName(line: CartLine): string {
  return line.variantLabel ? `${line.productTitle}, ${line.variantLabel}` : line.productTitle;
}
