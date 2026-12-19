/**
 * Reads a price range out of what a shopper typed ("smartphone under Rs 30k"), so the rest is
 * searched as words and the price filters. English phrases; rupees in, paisa out.
 */
export interface ShopperQuery {
  /** The query without its price phrase. */
  text: string;
  minPrice?: number;
  maxPrice?: number;
}

const CURRENCY = String.raw`(?:(?:rs\.?|npr|r|रु\.?)\s*)?`;
/** 30000, 30,000, 1,50,000, 30k, 1.5 lakh. */
const AMOUNT = String.raw`${CURRENCY}(\d[\d,]*(?:\.\d+)?)\s*(k|lakhs?|lac)?(?![\p{L}\d])`;
const BEFORE = String.raw`(?<![\p{L}\d])`;

const BETWEEN = new RegExp(`${BEFORE}between\\s+${AMOUNT}\\s*(?:and|to|-)\\s*${AMOUNT}`, 'iu');
const UPPER = new RegExp(`${BEFORE}(?:under|below|less than|up ?to|within)\\s+${AMOUNT}`, 'iu');
const LOWER = new RegExp(`${BEFORE}(?:over|above|more than)\\s+${AMOUNT}`, 'iu');

/** Numbers below this with no currency or suffix are ages, sizes and the like, not prices. */
const SMALLEST_BARE_PRICE = 100;

function paisa(match: string, digits: string, suffix: string | undefined): number | undefined {
  const scale = !suffix ? 1 : suffix.toLowerCase() === 'k' ? 1_000 : 100_000;
  const rupees = Number(digits.replaceAll(',', '')) * scale;
  const marked = suffix !== undefined || /(?:rs|npr|रु|\br)\.?\s*\d/iu.test(match);
  if (!marked && rupees < SMALLEST_BARE_PRICE) return undefined;
  const value = Math.round(rupees * 100);
  return Number.isSafeInteger(value) ? value : undefined;
}

export function parseShopperQuery(query: string): ShopperQuery {
  const out: ShopperQuery = { text: query };
  const cut = (match: string) => {
    out.text = out.text.replace(match, ' ');
  };

  const range = BETWEEN.exec(out.text);
  if (range) {
    const low = paisa(range[0], range[1]!, range[2]);
    const high = paisa(range[0], range[3]!, range[4]);
    if (low !== undefined && high !== undefined) {
      out.minPrice = Math.min(low, high);
      out.maxPrice = Math.max(low, high);
      cut(range[0]);
    }
  }
  for (const [pattern, key] of [
    [UPPER, 'maxPrice'],
    [LOWER, 'minPrice'],
  ] as const) {
    const found = out[key] === undefined ? pattern.exec(out.text) : null;
    const value = found ? paisa(found[0], found[1]!, found[2]) : undefined;
    if (found && value !== undefined) {
      out[key] = value;
      cut(found[0]);
    }
  }
  out.text = out.text.replace(/\s+/g, ' ').trim();
  return out;
}
