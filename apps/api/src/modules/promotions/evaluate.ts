/**
 * The pure price rules (see the stacking order in the contracts' `promotions.ts`). Integer minor
 * units throughout; the clock, stock and limits are the caller's: a rule passed here applies.
 */
import type { PromotionInput, PromotionTarget, PromotionValue } from '@storeforge/contracts';

export interface PriceLine {
  productId: string;
  brand: string | null;
  categoryIds: readonly string[];
  unitPrice: number;
  quantity: number;
}

export interface Rule {
  id: string;
  settings: PromotionInput;
  /** Flash sales with a limit: units left at the sale price; otherwise null. */
  remaining: number | null;
}

export interface Applied {
  kind: string;
  id: string | null;
  name: string;
  amount: number;
  /** Units taken from a flash sale's stock. */
  units?: number;
}

export interface Priced {
  subtotal: number;
  lines: { total: number; discount: number; offers: string[] }[];
  applied: Applied[];
  /** Name and id of the rule that waives delivery, if one does. */
  freeShipping: { id: string; name: string } | null;
}

/** BigInt keeps the product exact beyond 2^53. */
const share = (amount: number, part: number, whole: number) =>
  whole === 0 ? 0 : Number((BigInt(amount) * BigInt(part)) / BigInt(whole));

/** Splits `amount` in proportion to `weights`; the parts add up to it exactly. */
export function distribute(amount: number, weights: readonly number[]): number[] {
  const whole = weights.reduce((a, b) => a + b, 0);
  let seen = 0;
  return weights.map((w) => {
    const part = share(amount, seen + w, whole) - share(amount, seen, whole);
    seen += w;
    return part;
  });
}

export function matches(line: Omit<PriceLine, 'unitPrice' | 'quantity'>, target: PromotionTarget) {
  switch (target.type) {
    case 'all':
      return true;
    case 'products':
      return target.productIds.includes(line.productId);
    case 'categories':
      return target.categoryIds.some((id) => line.categoryIds.includes(id));
    case 'brands':
      return target.brands.some((b) => b.toLowerCase() === line.brand?.toLowerCase());
  }
}

/** What a percentage or fixed amount takes off one unit. */
export function offUnit(unitPrice: number, value: PromotionValue): number {
  return value.type === 'percent'
    ? share(unitPrice, value.percentOff, 100)
    : Math.min(unitPrice, value.amountOff.amount);
}

interface Single {
  rule: Rule;
  line: number;
  amount: number;
  /** Counted against the rule's stock. */
  units: number;
}

/** A flash sale or product discount on one line, with what stock `left` allows. */
function single(rule: Rule, line: PriceLine, index: number, left: number | null): Single | null {
  const { settings } = rule;
  if (settings.kind !== 'flash_sale' && settings.kind !== 'product_discount') return null;
  if (!matches(line, settings.target)) return null;
  const limited = left !== null;
  const units = limited ? Math.min(line.quantity, left) : line.quantity;
  const amount = offUnit(line.unitPrice, settings.value) * units;
  return amount > 0 ? { rule, line: index, amount, units: limited ? units : 0 } : null;
}

const best = <T extends { amount: number }>(found: readonly (T | null)[]): T | null =>
  found.reduce<T | null>((top, f) => (f && (!top || f.amount > top.amount) ? f : top), null);

interface Unit {
  line: number;
  price: number;
}

/** Every unit of the matching lines, dearest first. */
function unitsOf(lines: readonly PriceLine[], wanted: (line: PriceLine) => boolean): Unit[] {
  return lines
    .flatMap((l, line) =>
      wanted(l) ? Array.from({ length: l.quantity }, () => ({ line, price: l.unitPrice })) : [],
    )
    .sort((a, b) => b.price - a.price || a.line - b.line);
}

/** Spreads a saving over the units that earned it, so a returned unit gives its share back. */
function spread(into: Map<number, number>, units: readonly Unit[], saving: number): void {
  distribute(
    saving,
    units.map((u) => u.price),
  ).forEach((part, i) => into.set(units[i]!.line, (into.get(units[i]!.line) ?? 0) + part));
}

/** What a quantity tier, buy X get Y or bundle takes off, per line; empty when not met. */
function group(rule: Rule, lines: readonly PriceLine[]): Map<number, number> {
  const out = new Map<number, number>();
  const { settings } = rule;
  if (settings.kind === 'quantity_tier') {
    const found = lines.map((l, i) => ({ l, i })).filter(({ l }) => matches(l, settings.target));
    const count = found.reduce((n, { l }) => n + l.quantity, 0);
    const tier = settings.tiers
      .filter((t) => count >= t.minQuantity)
      .sort((a, b) => b.percentOff - a.percentOff)[0];
    if (tier) {
      for (const { l, i } of found) {
        const off = share(l.unitPrice, tier.percentOff, 100) * l.quantity;
        if (off > 0) out.set(i, off);
      }
    }
  } else if (settings.kind === 'buy_x_get_y') {
    const units = unitsOf(lines, (l) => matches(l, settings.target));
    const size = settings.buyQuantity + settings.getQuantity;
    for (let at = 0; at + size <= units.length; at += size) {
      const chunk = units.slice(at, at + size);
      const saving = chunk
        .slice(settings.buyQuantity)
        .reduce((n, u) => n + share(u.price, settings.percentOff, 100), 0);
      if (saving > 0) spread(out, chunk, saving);
    }
  } else if (settings.kind === 'bundle') {
    const pools = settings.items.map((item) => ({
      item,
      units: unitsOf(lines, (l) => l.productId === item.productId),
    }));
    const bundles = Math.min(...pools.map((p) => Math.floor(p.units.length / p.item.quantity)));
    for (let k = 0; k < bundles; k += 1) {
      const chosen = pools.flatMap((p) =>
        p.units.slice(k * p.item.quantity, (k + 1) * p.item.quantity),
      );
      const saving = chosen.reduce((n, u) => n + u.price, 0) - settings.price.amount;
      if (saving <= 0) break;
      spread(out, chosen, saving);
    }
  }
  return out;
}

/** Takes `amount` off what is left of every line, and records it. */
export function deduct(priced: Priced, entry: Applied): void {
  const left = priced.lines.map((l) => l.total - l.discount);
  const amount = Math.min(
    entry.amount,
    left.reduce((a, b) => a + b, 0),
  );
  if (amount <= 0) return;
  distribute(amount, left).forEach((part, i) => {
    priced.lines[i]!.discount += part;
  });
  priced.applied.push({ ...entry, amount });
}

/** What the items still cost. */
export const remainingOf = (priced: Priced) =>
  priced.lines.reduce((n, l) => n + l.total - l.discount, 0);

/** The automatic offers on a cart. Codes and other sources are taken off afterwards. */
export function applyOffers(lines: readonly PriceLine[], rules: readonly Rule[]): Priced {
  // A fixed order, so equal offers always resolve the same way.
  const ordered = [...rules].sort((a, b) => a.id.localeCompare(b.id));
  const priced: Priced = {
    subtotal: lines.reduce((n, l) => n + l.unitPrice * l.quantity, 0),
    lines: lines.map((l) => ({ total: l.unitPrice * l.quantity, discount: 0, offers: [] })),
    applied: [],
    freeShipping: null,
  };
  const record = (rule: Rule, amount: number, units: number) => {
    const found = priced.applied.find((a) => a.id === rule.id);
    if (found) {
      found.amount += amount;
      found.units = (found.units ?? 0) + units;
    } else {
      const { kind, name } = rule.settings;
      priced.applied.push({ kind, id: rule.id, name, amount, units });
    }
  };
  const left = new Map(ordered.map((r) => [r.id, r.remaining]));
  const singles = lines.map((l, i) =>
    best(ordered.map((r) => single(r, l, i, left.get(r.id) ?? null))),
  );
  const claimed = new Set<number>();

  // Offers over several lines go first where they beat what those lines would get one by one.
  const groups = ordered
    .map((rule) => {
      const off = group(rule, lines);
      const amount = [...off.values()].reduce((a, b) => a + b, 0);
      const alone = [...off.keys()].reduce((n, i) => n + (singles[i]?.amount ?? 0), 0);
      return { rule, off, amount, gain: amount - alone };
    })
    .filter((g) => g.gain > 0)
    .sort((a, b) => b.gain - a.gain);
  for (const { rule, off, amount } of groups) {
    if ([...off.keys()].some((i) => claimed.has(i))) continue;
    for (const [i, part] of off) {
      claimed.add(i);
      priced.lines[i]!.discount += part;
      priced.lines[i]!.offers.push(rule.settings.name);
    }
    record(rule, amount, 0);
  }

  // Then the best single offer on every other line, the largest first, sharing flash stock.
  const rest = lines
    .map((_, i) => i)
    .filter((i) => !claimed.has(i))
    .sort((a, b) => (singles[b]?.amount ?? 0) - (singles[a]?.amount ?? 0) || a - b);
  for (const i of rest) {
    const chosen = best(ordered.map((r) => single(r, lines[i]!, i, left.get(r.id) ?? null)));
    if (!chosen) continue;
    const stock = left.get(chosen.rule.id);
    if (stock !== null && stock !== undefined) left.set(chosen.rule.id, stock - chosen.units);
    priced.lines[i]!.discount += chosen.amount;
    priced.lines[i]!.offers.push(chosen.rule.settings.name);
    record(chosen.rule, chosen.amount, chosen.units);
  }

  // One order discount, the largest.
  const afterItems = remainingOf(priced);
  const order = best(
    ordered.map((rule) => {
      const s = rule.settings;
      if (s.kind !== 'order_discount' || afterItems < (s.minimumSubtotal?.amount ?? 0)) return null;
      const amount =
        s.value.type === 'percent'
          ? share(afterItems, s.value.percentOff, 100)
          : Math.min(afterItems, s.value.amountOff.amount);
      return amount > 0 ? { rule, amount } : null;
    }),
  );
  if (order) {
    const { id, settings } = order.rule;
    deduct(priced, { kind: settings.kind, id, name: settings.name, amount: order.amount });
  }

  const after = remainingOf(priced);
  const free = ordered.find(
    (r) =>
      r.settings.kind === 'free_shipping' &&
      lines.length > 0 &&
      after >= (r.settings.minimumSubtotal?.amount ?? 0),
  );
  if (free) priced.freeShipping = { id: free.id, name: free.settings.name };
  return priced;
}

/** The sale price of a single unit: the best flash sale or product discount on it. */
export function unitOffer(
  line: Omit<PriceLine, 'quantity'>,
  rules: readonly Rule[],
): { rule: Rule; price: number } | null {
  const one = { ...line, quantity: 1 };
  const found = best(
    [...rules].sort((a, b) => a.id.localeCompare(b.id)).map((r) => single(r, one, 0, r.remaining)),
  );
  return found ? { rule: found.rule, price: line.unitPrice - found.amount } : null;
}
