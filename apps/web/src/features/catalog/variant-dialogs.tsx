import { Button, Dialog, Input, Select } from '@storeforge/ui';
import { useState } from 'react';
import type { Product, ProductOption, ProductVariant, VariantCreate, VariantUpdate } from './api';
import { useCatalogApi } from './catalog-context';
import { fieldMessage } from './messages';
import { formatPriceInput, parsePrice } from './money-input';
import { parseValues } from './product-draft';

const SKU_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._/-]{0,63}$/;

function selectedValues(variant: ProductVariant | undefined, options: ProductOption[]) {
  const values: Record<string, string> = {};
  for (const option of options) {
    values[option.name] = variant?.optionValues.find((v) => v.optionId === option.id)?.value ?? '';
  }
  return values;
}

interface FormErrors {
  sku?: string;
  price?: string;
  compareAt?: string;
  cost?: string;
  options: Record<string, string>;
}

export interface VariantDialogProps {
  product: Product;
  /** The variant being edited; absent to add a new one. */
  variant?: ProductVariant | undefined;
  currency: string;
  /** Show and change the cost price: only for staff who may see cost. */
  showCost?: boolean;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Called after the API accepted the change; the page reloads the product. */
  onSaved: () => void;
  onStale: () => void;
  etag: string;
}

/** Add a variant, or change one: SKU, prices and (when the product has options) its values. */
export function VariantDialog(props: VariantDialogProps) {
  const {
    product,
    variant,
    currency,
    showCost = false,
    open,
    onOpenChange,
    onSaved,
    onStale,
    etag,
  } = props;
  const api = useCatalogApi();
  const adding = variant === undefined;
  const [values, setValues] = useState(() => selectedValues(variant, product.options));
  const [sku, setSku] = useState(variant?.sku ?? '');
  const [price, setPrice] = useState(
    variant ? formatPriceInput(variant.price.amount, currency) : '',
  );
  const [compareAt, setCompareAt] = useState(
    variant?.compareAtPrice ? formatPriceInput(variant.compareAtPrice.amount, currency) : '',
  );
  const [cost, setCost] = useState(
    variant?.costPrice ? formatPriceInput(variant.costPrice.amount, currency) : '',
  );
  const [errors, setErrors] = useState<FormErrors>({ options: {} });
  const [failure, setFailure] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    setFailure(null);
    const next: FormErrors = { options: {} };
    const amount = parsePrice(price, currency);
    if (amount === null)
      next.price = price.trim() ? 'Enter an amount such as 1250 or 1250.50.' : 'Enter a price.';
    const compare = compareAt.trim() ? parsePrice(compareAt, currency) : null;
    if (compareAt.trim()) {
      if (compare === null) next.compareAt = 'Enter an amount such as 1500.';
      else if (amount !== null && compare <= amount)
        next.compareAt = 'Must be higher than the price.';
    }
    const costAmount = showCost && cost.trim() ? parsePrice(cost, currency) : null;
    if (showCost && cost.trim() && costAmount === null) next.cost = 'Enter an amount such as 800.';
    if (sku.trim() && !SKU_PATTERN.test(sku.trim())) {
      next.sku = 'Use letters, digits and . _ / -, up to 64.';
    }
    for (const option of product.options) {
      if (!values[option.name]) next.options[option.name] = 'Choose a value.';
    }
    if (
      next.price ||
      next.compareAt ||
      next.cost ||
      next.sku ||
      Object.keys(next.options).length > 0
    ) {
      setErrors(next);
      return;
    }
    setErrors({ options: {} });
    if (amount === null) return;
    const priceBody = { amount, currency };
    const compareBody = compare === null ? null : { amount: compare, currency };
    // Without the right to see cost the field is never sent, so a saved cost stays as it is.
    const costBody = !showCost
      ? {}
      : { costPrice: costAmount === null ? null : { amount: costAmount, currency } };
    setSaving(true);
    let result;
    if (adding) {
      const body: VariantCreate = {
        sku: sku.trim() || null,
        price: priceBody,
        compareAtPrice: compareBody,
        ...costBody,
        ...(product.options.length > 0 ? { optionValues: values } : {}),
      };
      result = await api.createVariant(product.id, body, etag);
    } else {
      const body: VariantUpdate = {
        sku: sku.trim() || null,
        price: priceBody,
        compareAtPrice: compareBody,
        ...costBody,
        ...(product.options.length > 0 ? { optionValues: values } : {}),
      };
      result = await api.updateVariant(product.id, variant.id, body, etag);
    }
    setSaving(false);
    if (!result.ok) {
      if (result.status === 412) onStale();
      const fieldErrors: FormErrors = { options: {} };
      for (const [path, code] of Object.entries(result.fields)) {
        if (path.startsWith('sku')) fieldErrors.sku = fieldMessage(code);
        else if (path.startsWith('price')) fieldErrors.price = fieldMessage(code);
        else if (path.startsWith('compareAtPrice')) fieldErrors.compareAt = fieldMessage(code);
        else if (path.startsWith('costPrice')) fieldErrors.cost = fieldMessage(code);
      }
      if (result.code === 'SKU_TAKEN') fieldErrors.sku = result.message;
      setErrors(fieldErrors);
      setFailure(result.message);
      return;
    }
    onSaved();
    onOpenChange(false);
  }

  const formId = `variant-form-${variant?.id ?? 'new'}`;
  return (
    <Dialog
      open={open}
      onOpenChange={(next) => !saving && onOpenChange(next)}
      title={adding ? 'Add a variant' : 'Edit variant'}
      description={
        adding
          ? 'Choose a value for every option, then set the price.'
          : 'Change the SKU, the prices or the option values of this variant.'
      }
      dismissible={!saving}
      footer={
        <>
          <Button disabled={saving} onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button type="submit" form={formId} variant="primary" loading={saving}>
            {adding ? 'Add variant' : 'Save variant'}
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
        {product.options.map((option) => (
          <Select
            key={option.id}
            label={option.name}
            value={values[option.name] ?? ''}
            placeholder={`Choose ${option.name.toLowerCase()}`}
            disabled={saving}
            options={[...option.values]
              .sort((a, b) => a.position - b.position)
              .map((v) => ({ value: v.value, label: v.value }))}
            error={errors.options[option.name]}
            onChange={(e) => setValues((cur) => ({ ...cur, [option.name]: e.target.value }))}
          />
        ))}
        <Input
          label="SKU"
          value={sku}
          disabled={saving}
          error={errors.sku}
          onChange={(e) => setSku(e.target.value)}
        />
        <Input
          label={`Price (${currency})`}
          inputMode="decimal"
          value={price}
          disabled={saving}
          error={errors.price}
          onChange={(e) => setPrice(e.target.value)}
        />
        <Input
          label={`Compare-at price (${currency})`}
          inputMode="decimal"
          value={compareAt}
          disabled={saving}
          error={errors.compareAt}
          helper="The earlier, higher price shown struck through. Leave empty for none."
          onChange={(e) => setCompareAt(e.target.value)}
        />
        {showCost ? (
          <Input
            label={`Cost price (${currency})`}
            inputMode="decimal"
            value={cost}
            disabled={saving}
            error={errors.cost}
            helper="What one unit costs you, for profit reports. Never shown to shoppers. Leave empty if unknown."
            onChange={(e) => setCost(e.target.value)}
          />
        ) : null}
      </form>
    </Dialog>
  );
}

export interface OptionDialogProps {
  productId: string;
  /** The option being edited; absent to add a new one. */
  option?: ProductOption | undefined;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onSaved: () => void;
  onStale: () => void;
  etag: string;
}

/** Add an option, or rename one and replace its values (a value a variant uses cannot go). */
export function OptionDialog({
  productId,
  option,
  open,
  onOpenChange,
  onSaved,
  onStale,
  etag,
}: OptionDialogProps) {
  const api = useCatalogApi();
  const [name, setName] = useState(option?.name ?? '');
  const [valuesText, setValuesText] = useState(
    [...(option?.values ?? [])]
      .sort((a, b) => a.position - b.position)
      .map((v) => v.value)
      .join(', '),
  );
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    const values = parseValues(valuesText);
    if (!name.trim()) return setError('Name this option.');
    if (values.length === 0) return setError('Add at least one value, separated by commas.');
    setError(null);
    setSaving(true);
    const body = { name: name.trim(), values };
    const result = option
      ? await api.updateOption(productId, option.id, body, etag)
      : await api.createOption(productId, body, etag);
    setSaving(false);
    if (!result.ok) {
      if (result.status === 412) onStale();
      return setError(result.message);
    }
    onSaved();
    onOpenChange(false);
  }

  const formId = `option-form-${option?.id ?? 'new'}`;
  return (
    <Dialog
      open={open}
      onOpenChange={(next) => !saving && onOpenChange(next)}
      title={option ? `Edit option “${option.name}”` : 'Add an option'}
      description={
        option
          ? 'Rename the option or change its values. A value that a variant uses cannot be removed.'
          : 'For example Size or Colour. Your existing variants get the first value you list.'
      }
      dismissible={!saving}
      footer={
        <>
          <Button disabled={saving} onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button type="submit" form={formId} variant="primary" loading={saving}>
            {option ? 'Save option' : 'Add option'}
          </Button>
        </>
      }
    >
      <form id={formId} noValidate onSubmit={(e) => void submit(e)} className="flex flex-col gap-3">
        {error ? (
          <p role="alert" className="text-sm text-danger">
            {error}
          </p>
        ) : null}
        <Input
          label="Option name"
          value={name}
          maxLength={60}
          disabled={saving}
          onChange={(e) => setName(e.target.value)}
        />
        <Input
          label="Values"
          value={valuesText}
          disabled={saving}
          helper="Separated by commas. New values can then be used when you add variants."
          onChange={(e) => setValuesText(e.target.value)}
        />
      </form>
    </Dialog>
  );
}
