import { Button, Checkbox, Dialog, Input, Select } from '@storeforge/ui';
import { useState } from 'react';
import type { CatalogApi } from '../catalog/api';
import { loadAllCategories } from '../catalog/categories-tree';
import { DEFAULT_CURRENCY, formatPriceInput, parsePrice } from '../catalog/money-input';
import { useResource } from '../catalog/use-resource';
import type { Promotion, PromotionInput, PromotionsApi } from './api';

type Kind = PromotionInput['kind'];
type Target = Extract<PromotionInput, { kind: 'flash_sale' }>['target'];

export const KINDS: Record<Kind, string> = {
  flash_sale: 'Flash sale',
  product_discount: 'Product discount',
  order_discount: 'Spend and save',
  quantity_tier: 'Buy more, save more',
  buy_x_get_y: 'Buy X get Y',
  bundle: 'Bundle price',
  free_shipping: 'Free delivery',
};

const toLocalInput = (iso: string | null | undefined) => {
  if (!iso) return '';
  const date = new Date(iso);
  return new Date(date.getTime() - date.getTimezoneOffset() * 60_000).toISOString().slice(0, 16);
};
const fromLocalInput = (value: string) => (value ? new Date(value).toISOString() : null);
const whole = (value: string) => (/^[1-9]\d*$/.test(value.trim()) ? Number(value) : null);

/** Published products to choose from, searched by name. */
function ProductChoice({
  catalog,
  chosen,
  onChange,
}: {
  catalog: CatalogApi;
  chosen: readonly string[];
  onChange: (ids: string[]) => void;
}) {
  const [q, setQ] = useState('');
  const { state } = useResource(
    () => catalog.listProducts({ q: q || undefined, status: 'published', limit: 30 }),
    q,
  );
  return (
    <fieldset className="flex flex-col gap-1">
      <Input label="Find a product" value={q} onChange={(e) => setQ(e.target.value)} />
      <div className="flex max-h-40 flex-col gap-1 overflow-y-auto">
        {state.status === 'ready'
          ? state.data.data.map((p) => (
              <Checkbox
                key={p.id}
                label={p.title}
                checked={chosen.includes(p.id)}
                onChange={(e) =>
                  onChange(
                    e.target.checked ? [...chosen, p.id] : chosen.filter((id) => id !== p.id),
                  )
                }
              />
            ))
          : null}
      </div>
      <p className="text-sm text-text-muted">
        {chosen.length} chosen{' '}
        {chosen.length > 0 ? (
          <Button variant="quiet" onClick={() => onChange([])}>
            Clear
          </Button>
        ) : null}
      </p>
    </fieldset>
  );
}

/** Add or edit one offer. The API decides what is valid; this only catches typing mistakes. */
export function PromotionDialog({
  api,
  catalog,
  promotion,
  onClose,
  onSaved,
}: {
  api: PromotionsApi;
  catalog: CatalogApi;
  promotion: Promotion | null;
  onClose: () => void;
  onSaved: () => void;
}) {
  const old = promotion?.settings;
  const currency = DEFAULT_CURRENCY;
  const money = (price: { amount: number } | null | undefined) =>
    price ? formatPriceInput(price.amount, currency) : '';
  const oldTarget = old && 'target' in old ? old.target : undefined;
  const oldValue = old && 'value' in old ? old.value : undefined;

  const [kind, setKind] = useState<Kind>(old?.kind ?? 'flash_sale');
  const [name, setName] = useState(old?.name ?? '');
  const [active, setActive] = useState(old?.active ?? true);
  const [startsAt, setStartsAt] = useState(toLocalInput(old?.startsAt));
  const [endsAt, setEndsAt] = useState(toLocalInput(old?.endsAt));
  const [limit, setLimit] = useState(old?.perCustomerLimit?.toString() ?? '');
  const [targetType, setTargetType] = useState<Target['type']>(oldTarget?.type ?? 'products');
  const [productIds, setProductIds] = useState<string[]>(
    oldTarget?.type === 'products' ? oldTarget.productIds : [],
  );
  const [categoryIds, setCategoryIds] = useState<string[]>(
    oldTarget?.type === 'categories' ? oldTarget.categoryIds : [],
  );
  const [brands, setBrands] = useState(
    oldTarget?.type === 'brands' ? oldTarget.brands.join(', ') : '',
  );
  const [valueType, setValueType] = useState<'percent' | 'fixed'>(oldValue?.type ?? 'percent');
  const [percent, setPercent] = useState(
    oldValue?.type === 'percent'
      ? String(oldValue.percentOff)
      : old?.kind === 'buy_x_get_y'
        ? String(old.percentOff)
        : '',
  );
  const [amount, setAmount] = useState(oldValue?.type === 'fixed' ? money(oldValue.amountOff) : '');
  const [stock, setStock] = useState(
    old?.kind === 'flash_sale' ? (old.stockLimit?.toString() ?? '') : '',
  );
  const [minimum, setMinimum] = useState(
    old && 'minimumSubtotal' in old ? money(old.minimumSubtotal) : '',
  );
  const [tiers, setTiers] = useState(
    old?.kind === 'quantity_tier'
      ? old.tiers.map((t) => `${t.minQuantity}:${t.percentOff}`).join(', ')
      : '',
  );
  const [buy, setBuy] = useState(old?.kind === 'buy_x_get_y' ? String(old.buyQuantity) : '2');
  const [get, setGet] = useState(old?.kind === 'buy_x_get_y' ? String(old.getQuantity) : '1');
  const [bundle, setBundle] = useState<string[]>(
    old?.kind === 'bundle' ? old.items.map((i) => i.productId) : [],
  );
  const [quantities, setQuantities] = useState<Record<string, string>>(
    old?.kind === 'bundle'
      ? Object.fromEntries(old.items.map((i) => [i.productId, String(i.quantity)]))
      : {},
  );
  const [price, setPrice] = useState(old?.kind === 'bundle' ? money(old.price) : '');
  const [failure, setFailure] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const categories = useResource(() => loadAllCategories(catalog), 'categories');

  const targeted = ['flash_sale', 'product_discount', 'quantity_tier', 'buy_x_get_y'].includes(
    kind,
  );
  const valued = ['flash_sale', 'product_discount', 'order_discount'].includes(kind);

  /** The request body, or the sentence saying what is missing. */
  function body(): PromotionInput | string {
    if (!name.trim()) return 'Give the offer a name. Shoppers see it.';
    const perCustomerLimit = limit.trim() ? whole(limit) : null;
    if (limit.trim() && !perCustomerLimit) return 'The limit per customer is a whole number.';
    const base = {
      name: name.trim(),
      active,
      startsAt: fromLocalInput(startsAt),
      endsAt: fromLocalInput(endsAt),
      perCustomerLimit,
    };
    const asPrice = (value: string) => {
      const parsed = parsePrice(value, currency);
      return parsed ? { amount: parsed, currency } : null;
    };
    const list = brands
      .split(',')
      .map((b) => b.trim())
      .filter(Boolean);
    const target: Target =
      targetType === 'products'
        ? { type: 'products', productIds }
        : targetType === 'categories'
          ? { type: 'categories', categoryIds }
          : targetType === 'brands'
            ? { type: 'brands', brands: list }
            : { type: 'all' };
    if (
      targeted &&
      ((targetType === 'products' && !productIds.length) ||
        (targetType === 'categories' && !categoryIds.length) ||
        (targetType === 'brands' && !list.length))
    ) {
      return 'Choose what the offer applies to.';
    }
    const off = whole(percent);
    const fixed = asPrice(amount);
    if (valued && valueType === 'percent' && (!off || off > 100)) {
      return 'Enter a percentage from 1 to 100.';
    }
    if (valued && valueType === 'fixed' && !fixed) return 'Enter an amount above zero.';
    const value =
      valueType === 'percent'
        ? { type: 'percent' as const, percentOff: off ?? 0 }
        : { type: 'fixed' as const, amountOff: fixed! };
    const minimumSubtotal = minimum.trim() ? asPrice(minimum) : null;
    if (minimum.trim() && !minimumSubtotal) return 'Enter a minimum above zero, or leave empty.';
    switch (kind) {
      case 'flash_sale': {
        if (!base.endsAt) return 'A flash sale needs an end time for its countdown.';
        const stockLimit = stock.trim() ? whole(stock) : null;
        if (stock.trim() && !stockLimit) return 'Sale stock is a whole number, or empty.';
        return { ...base, kind, endsAt: base.endsAt, target, value, stockLimit };
      }
      case 'product_discount':
        return { ...base, kind, target, value };
      case 'order_discount':
        return { ...base, kind, minimumSubtotal, value };
      case 'free_shipping':
        return { ...base, kind, minimumSubtotal };
      case 'quantity_tier': {
        const parsed = tiers.split(',').map((t) => /^\s*(\d+)\s*:\s*(\d+)\s*$/.exec(t));
        if (parsed.some((t) => !t || Number(t[1]) < 2 || Number(t[2]) < 1 || Number(t[2]) > 100)) {
          return 'Write tiers as quantity:percent, for example 3:10, 5:20.';
        }
        return {
          ...base,
          kind,
          target,
          tiers: parsed.map((t) => ({ minQuantity: Number(t![1]), percentOff: Number(t![2]) })),
        };
      }
      case 'buy_x_get_y': {
        const buyQuantity = whole(buy);
        const getQuantity = whole(get);
        if (!buyQuantity || !getQuantity) return 'Enter how many to buy and how many to get.';
        if (!off || off > 100) return 'Enter a percentage from 1 to 100. 100 is free.';
        return { ...base, kind, target, buyQuantity, getQuantity, percentOff: off };
      }
      case 'bundle': {
        const items = bundle.map((productId) => ({
          productId,
          quantity: whole(quantities[productId] ?? '1') ?? 0,
        }));
        const total = items.reduce((n, i) => n + i.quantity, 0);
        if (items.some((i) => !i.quantity) || total < 2) {
          return 'A bundle needs at least two units.';
        }
        const together = asPrice(price);
        if (!together) return 'Enter what the bundle costs.';
        return { ...base, kind, items, price: together };
      }
    }
  }

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    const next = body();
    if (typeof next === 'string') {
      setFailure(next);
      return;
    }
    setFailure(null);
    setSaving(true);
    const result = promotion ? await api.update(promotion.id, next) : await api.create(next);
    setSaving(false);
    if (result.ok) onSaved();
    else setFailure(result.message);
  }

  const field = (
    label: string,
    value: string,
    set: (v: string) => void,
    extra: { helper?: string; type?: string } = {},
  ) => (
    <Input
      label={label}
      value={value}
      disabled={saving}
      onChange={(e) => set(e.target.value)}
      {...extra}
    />
  );
  const formId = 'promotion-form';
  return (
    <Dialog
      open
      onOpenChange={(open) => !open && !saving && onClose()}
      title={promotion ? `Edit “${promotion.settings.name}”` : 'Add offer'}
      dismissible={!saving}
      footer={
        <>
          <Button disabled={saving} onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" form={formId} variant="primary" loading={saving}>
            {promotion ? 'Save offer' : 'Add offer'}
          </Button>
        </>
      }
    >
      <form id={formId} noValidate onSubmit={(e) => void submit(e)} className="flex flex-col gap-3">
        {failure ? (
          <p role="alert" className="text-sm text-danger">
            {failure}
          </p>
        ) : null}
        <Select
          label="Kind of offer"
          value={kind}
          disabled={saving || promotion !== null}
          options={Object.entries(KINDS).map(([value, label]) => ({ value, label }))}
          onChange={(e) => setKind(e.target.value as Kind)}
        />
        {field('Name', name, setName, { helper: 'Shoppers see it beside the saving.' })}
        {targeted ? (
          <>
            <Select
              label="Applies to"
              value={targetType}
              disabled={saving}
              options={[
                { value: 'products', label: 'Chosen products' },
                { value: 'categories', label: 'Categories' },
                { value: 'brands', label: 'Brands' },
                { value: 'all', label: 'Every product' },
              ]}
              onChange={(e) => setTargetType(e.target.value as Target['type'])}
            />
            {targetType === 'products' ? (
              <ProductChoice catalog={catalog} chosen={productIds} onChange={setProductIds} />
            ) : null}
            {targetType === 'categories' && categories.state.status === 'ready' ? (
              <fieldset className="flex max-h-40 flex-col gap-1 overflow-y-auto">
                <legend className="sr-only">Categories</legend>
                {categories.state.data.map((c) => (
                  <Checkbox
                    key={c.id}
                    label={c.name}
                    checked={categoryIds.includes(c.id)}
                    onChange={(e) =>
                      setCategoryIds(
                        e.target.checked
                          ? [...categoryIds, c.id]
                          : categoryIds.filter((id) => id !== c.id),
                      )
                    }
                  />
                ))}
              </fieldset>
            ) : null}
            {targetType === 'brands'
              ? field('Brands', brands, setBrands, { helper: 'Separate with commas.' })
              : null}
          </>
        ) : null}
        {valued ? (
          <>
            <Select
              label="Type"
              value={valueType}
              disabled={saving}
              options={[
                { value: 'percent', label: 'Percentage off' },
                { value: 'fixed', label: 'Fixed amount off' },
              ]}
              onChange={(e) => setValueType(e.target.value as 'percent' | 'fixed')}
            />
            {valueType === 'percent'
              ? field('Percent off', percent, setPercent)
              : field(
                  kind === 'order_discount'
                    ? `Amount off the order (${currency})`
                    : `Amount off each unit (${currency})`,
                  amount,
                  setAmount,
                )}
          </>
        ) : null}
        {kind === 'flash_sale'
          ? field('Sale stock', stock, setStock, {
              helper: 'Units sold at the sale price. Empty means no limit.',
            })
          : null}
        {kind === 'order_discount' || kind === 'free_shipping'
          ? field(`Minimum spend (${currency})`, minimum, setMinimum, {
              helper: 'Counted after product offers.',
            })
          : null}
        {kind === 'quantity_tier'
          ? field('Tiers', tiers, setTiers, {
              helper: 'Quantity:percent, for example 3:10, 5:20.',
            })
          : null}
        {kind === 'buy_x_get_y' ? (
          <>
            {field('Buy', buy, setBuy)}
            {field('Get', get, setGet, { helper: 'The cheapest units are the reduced ones.' })}
            {field('Percent off those', percent, setPercent, { helper: '100 is free.' })}
          </>
        ) : null}
        {kind === 'bundle' ? (
          <>
            <ProductChoice catalog={catalog} chosen={bundle} onChange={setBundle} />
            {bundle.map((id, i) => (
              <Input
                key={id}
                label={`Quantity of product ${i + 1}`}
                value={quantities[id] ?? '1'}
                onChange={(e) => setQuantities({ ...quantities, [id]: e.target.value })}
              />
            ))}
            {field(`Bundle price (${currency})`, price, setPrice)}
          </>
        ) : null}
        {field('Starts', startsAt, setStartsAt, { type: 'datetime-local' })}
        {field('Ends', endsAt, setEndsAt, { type: 'datetime-local' })}
        {field('Orders per customer', limit, setLimit, {
          helper: 'With a limit, only signed-in shoppers get the offer. Empty means no limit.',
        })}
        <Checkbox
          label="Offer is on"
          checked={active}
          disabled={saving}
          onChange={(e) => setActive(e.target.checked)}
        />
      </form>
    </Dialog>
  );
}
