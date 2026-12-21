import { Button, Checkbox, Dialog, Input, Select } from '@storeforge/ui';
import { useState } from 'react';
import { fieldMessage } from '../catalog/messages';
import { DEFAULT_CURRENCY, formatPriceInput, parsePrice } from '../catalog/money-input';
import type { Discount, DiscountsApi } from './api';

type Errors = Partial<
  Record<
    'code' | 'value' | 'minimum' | 'startsAt' | 'endsAt' | 'usageLimit' | 'perCustomer',
    string
  >
>;

/** An ISO instant as the value of a `datetime-local` input, in the browser's time zone. */
function toLocalInput(iso: string | null | undefined): string {
  if (!iso) return '';
  const date = new Date(iso);
  return new Date(date.getTime() - date.getTimezoneOffset() * 60_000).toISOString().slice(0, 16);
}

const fromLocalInput = (value: string) => (value ? new Date(value).toISOString() : null);

/** Add or edit one code. The API decides what is valid; this only catches typing mistakes. */
export function DiscountDialog({
  api,
  discount,
  onClose,
  onSaved,
}: {
  api: DiscountsApi;
  discount: Discount | null;
  onClose: () => void;
  onSaved: () => void;
}) {
  const currency =
    discount?.amountOff?.currency ?? discount?.minimumOrder?.currency ?? DEFAULT_CURRENCY;
  const [code, setCode] = useState(discount?.code ?? '');
  const [type, setType] = useState<'percent' | 'fixed' | 'free_shipping'>(
    discount?.type ?? 'percent',
  );
  const [percent, setPercent] = useState(discount?.percentOff?.toString() ?? '');
  const [amount, setAmount] = useState(
    discount?.amountOff ? formatPriceInput(discount.amountOff.amount, currency) : '',
  );
  const [minimum, setMinimum] = useState(
    discount?.minimumOrder ? formatPriceInput(discount.minimumOrder.amount, currency) : '',
  );
  const [startsAt, setStartsAt] = useState(toLocalInput(discount?.startsAt));
  const [endsAt, setEndsAt] = useState(toLocalInput(discount?.endsAt));
  const [usageLimit, setUsageLimit] = useState(discount?.usageLimit?.toString() ?? '');
  const [perCustomer, setPerCustomer] = useState(discount?.perCustomerLimit?.toString() ?? '');
  const [firstOrderOnly, setFirstOrderOnly] = useState(discount?.firstOrderOnly ?? false);
  const [active, setActive] = useState(discount?.active ?? true);
  const [errors, setErrors] = useState<Errors>({});
  const [failure, setFailure] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    setFailure(null);
    const next: Errors = {};
    if (!/^[A-Za-z0-9][A-Za-z0-9_-]{2,31}$/.test(code.trim())) {
      next.code = 'Use 3 to 32 letters, digits, hyphens or underscores.';
    }
    const percentOff = /^\d+$/.test(percent.trim()) ? Number(percent) : 0;
    const amountOff = parsePrice(amount, currency);
    if (type === 'percent' && (percentOff < 1 || percentOff > 100)) {
      next.value = 'Enter a whole number from 1 to 100.';
    }
    if (type === 'fixed' && !amountOff) next.value = 'Enter an amount above zero.';
    const minimumOrder = minimum.trim() ? parsePrice(minimum, currency) : null;
    if (minimum.trim() && !minimumOrder)
      next.minimum = 'Enter an amount above zero, or leave empty.';
    if (startsAt && endsAt && new Date(endsAt) <= new Date(startsAt)) {
      next.endsAt = 'The end must be after the start.';
    }
    const limit = usageLimit.trim();
    if (limit && !/^[1-9]\d{0,8}$/.test(limit)) {
      next.usageLimit = 'Enter a whole number above zero, or leave empty.';
    }
    if (perCustomer.trim() && !/^[1-9]\d{0,2}$/.test(perCustomer.trim())) {
      next.perCustomer = 'Enter a whole number up to 999, or leave empty.';
    }
    setErrors(next);
    if (Object.keys(next).length > 0) return;

    const body = {
      code: code.trim().toUpperCase(),
      type,
      ...(type === 'percent' ? { percentOff } : {}),
      ...(type === 'fixed' ? { amountOff: { amount: amountOff!, currency } } : {}),
      perCustomerLimit: perCustomer.trim() ? Number(perCustomer) : null,
      firstOrderOnly,
      minimumOrder: minimumOrder ? { amount: minimumOrder, currency } : null,
      startsAt: fromLocalInput(startsAt),
      endsAt: fromLocalInput(endsAt),
      usageLimit: limit ? Number(limit) : null,
      active,
    };
    setSaving(true);
    const result = discount ? await api.update(discount.id, body) : await api.create(body);
    setSaving(false);
    if (!result.ok) {
      const fields: Errors = {};
      const names: Record<string, keyof Errors> = {
        code: 'code',
        percentOff: 'value',
        amountOff: 'value',
        minimumOrder: 'minimum',
        startsAt: 'startsAt',
        endsAt: 'endsAt',
        usageLimit: 'usageLimit',
      };
      for (const [path, problem] of Object.entries(result.fields)) {
        const name = names[path.split('.')[0]!];
        if (name) {
          fields[name] =
            problem === 'below_used_count'
              ? 'The code has already been used more often than that.'
              : fieldMessage(problem);
        }
      }
      if (result.code === 'CODE_TAKEN') fields.code = result.message;
      setErrors(fields);
      setFailure(result.message);
      return;
    }
    onSaved();
  }

  const formId = 'discount-form';
  return (
    <Dialog
      open
      onOpenChange={(open) => !open && !saving && onClose()}
      title={discount ? `Edit “${discount.code}”` : 'Add discount code'}
      dismissible={!saving}
      footer={
        <>
          <Button disabled={saving} onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" form={formId} variant="primary" loading={saving}>
            {discount ? 'Save code' : 'Add code'}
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
        <Input
          label="Code"
          required
          value={code}
          maxLength={32}
          disabled={saving}
          error={errors.code}
          helper="What shoppers type. Capital and small letters are the same."
          onChange={(e) => setCode(e.target.value)}
        />
        <Select
          label="Type"
          value={type}
          disabled={saving}
          options={[
            { value: 'percent', label: 'Percentage off' },
            { value: 'fixed', label: 'Fixed amount off' },
            { value: 'free_shipping', label: 'Free delivery' },
          ]}
          onChange={(e) => setType(e.target.value as typeof type)}
        />
        {type === 'free_shipping' ? null : (
          <Input
            label={type === 'percent' ? 'Percent off' : `Amount off (${currency})`}
            required
            inputMode="decimal"
            value={type === 'percent' ? percent : amount}
            disabled={saving}
            error={errors.value}
            helper="Taken off the items, not the delivery charge."
            onChange={(e) => (type === 'percent' ? setPercent : setAmount)(e.target.value)}
          />
        )}
        <Input
          label={`Minimum order (${currency})`}
          inputMode="decimal"
          value={minimum}
          disabled={saving}
          error={errors.minimum}
          onChange={(e) => setMinimum(e.target.value)}
        />
        <Input
          label="Starts"
          type="datetime-local"
          value={startsAt}
          disabled={saving}
          error={errors.startsAt}
          onChange={(e) => setStartsAt(e.target.value)}
        />
        <Input
          label="Ends"
          type="datetime-local"
          value={endsAt}
          disabled={saving}
          error={errors.endsAt}
          onChange={(e) => setEndsAt(e.target.value)}
        />
        <Input
          label="Usage limit"
          inputMode="numeric"
          value={usageLimit}
          disabled={saving}
          error={errors.usageLimit}
          helper="How many orders may use the code. Empty means no limit."
          onChange={(e) => setUsageLimit(e.target.value)}
        />
        <Input
          label="Uses per customer"
          inputMode="numeric"
          value={perCustomer}
          disabled={saving}
          error={errors.perCustomer}
          helper="Counted by account, email or phone. Empty means no limit."
          onChange={(e) => setPerCustomer(e.target.value)}
        />
        <Checkbox
          label="Only for a customer’s first order"
          checked={firstOrderOnly}
          disabled={saving}
          onChange={(e) => setFirstOrderOnly(e.target.checked)}
        />
        <Checkbox
          label="Shoppers can use this code"
          checked={active}
          disabled={saving}
          onChange={(e) => setActive(e.target.checked)}
        />
      </form>
    </Dialog>
  );
}
