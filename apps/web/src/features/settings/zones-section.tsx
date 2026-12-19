import {
  Badge,
  Button,
  Checkbox,
  ConfirmDialog,
  Dialog,
  Input,
  Money,
  Textarea,
  useToast,
} from '@storeforge/ui';
import { useState } from 'react';
import { Section } from '../catalog/product-fields';
import { formatPriceInput, parsePrice } from '../catalog/money-input';
import { useSettingsApi, type ShippingZone } from './api';

const MAX_ZONES = 50;
const MAX_RATES = 10;

/** Delivery zones with their flat rates. */
export function ZonesSection({
  zones,
  currency,
  onChanged,
}: {
  zones: ShippingZone[];
  currency: string;
  onChanged: () => Promise<void>;
}) {
  const api = useSettingsApi();
  const toast = useToast();
  const [editing, setEditing] = useState<ShippingZone | 'new' | null>(null);
  const [deleting, setDeleting] = useState<ShippingZone | null>(null);

  async function remove() {
    if (!deleting) return;
    const result = await api.deleteZone(deleting.id);
    if (!result.ok) {
      toast.show({
        tone: 'error',
        title: 'Could not delete the zone',
        description: result.message,
      });
      throw new Error(result.code);
    }
    toast.show({ tone: 'success', title: 'Delivery zone deleted' });
    await onChanged();
  }

  return (
    <Section title="Delivery" description="Where you deliver and what each delivery costs.">
      {zones.length === 0 ? (
        <p className="text-sm text-text-secondary">
          No delivery zones yet. Add one so shoppers can be charged for delivery.
        </p>
      ) : (
        <ul className="flex flex-col divide-y divide-border">
          {zones.map((zone) => (
            <li key={zone.id} className="flex flex-wrap items-start gap-3 py-3">
              <div className="min-w-0 flex-1">
                <p className="font-medium">
                  {zone.name} {zone.active ? null : <Badge tone="neutral">Off</Badge>}
                </p>
                <p className="text-sm text-text-secondary">
                  {zone.regions.length > 0 ? zone.regions.join(', ') : 'No areas listed'}
                </p>
                {zone.rates.length === 0 ? (
                  <p className="text-sm text-text-muted">No rates</p>
                ) : (
                  <ul className="text-sm">
                    {zone.rates.map((rate) => (
                      <li key={rate.id}>
                        {rate.name}: <Money value={rate.amount} />
                        {rate.active ? '' : ' (off)'}
                      </li>
                    ))}
                  </ul>
                )}
              </div>
              <span className="inline-flex gap-1">
                <Button onClick={() => setEditing(zone)}>
                  Edit<span className="sr-only"> zone {zone.name}</span>
                </Button>
                <Button variant="quiet" onClick={() => setDeleting(zone)}>
                  Delete<span className="sr-only"> zone {zone.name}</span>
                </Button>
              </span>
            </li>
          ))}
        </ul>
      )}
      {zones.length < MAX_ZONES ? (
        <div>
          <Button onClick={() => setEditing('new')}>Add a delivery zone</Button>
        </div>
      ) : null}
      {editing ? (
        <ZoneDialog
          zone={editing === 'new' ? undefined : editing}
          currency={currency}
          onClose={() => setEditing(null)}
          onSaved={() => void onChanged()}
        />
      ) : null}
      <ConfirmDialog
        open={deleting !== null}
        onOpenChange={(open) => !open && setDeleting(null)}
        title={`Delete zone “${deleting?.name ?? ''}”?`}
        description="The zone and its rates are removed. This cannot be undone."
        confirmLabel="Delete zone"
        cancelLabel="Keep zone"
        onConfirm={remove}
      />
    </Section>
  );
}

interface RateRow {
  id?: string | undefined;
  name: string;
  amount: string;
  active: boolean;
}

/** Areas typed one per line or separated by commas. */
export function parseRegions(text: string): string[] {
  return [
    ...new Set(
      text
        .split(/[\n,]/)
        .map((r) => r.trim())
        .filter(Boolean),
    ),
  ];
}

function ZoneDialog({
  zone,
  currency,
  onClose,
  onSaved,
}: {
  zone: ShippingZone | undefined;
  currency: string;
  onClose: () => void;
  onSaved: () => void;
}) {
  const api = useSettingsApi();
  const toast = useToast();
  const [name, setName] = useState(zone?.name ?? '');
  const [regions, setRegions] = useState(zone?.regions.join('\n') ?? '');
  const [active, setActive] = useState(zone?.active ?? true);
  const [rates, setRates] = useState<RateRow[]>(
    () =>
      zone?.rates.map((r) => ({
        id: r.id,
        name: r.name,
        amount: formatPriceInput(r.amount.amount, currency),
        active: r.active,
      })) ?? [{ name: 'Standard delivery', amount: '', active: true }],
  );
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [failure, setFailure] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const setRate = (index: number, patch: Partial<RateRow>) =>
    setRates((rows) => rows.map((r, i) => (i === index ? { ...r, ...patch } : r)));

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    setFailure(null);
    const next: Record<string, string> = {};
    if (!name.trim()) next.name = 'Enter a name for the zone.';
    const parsed = rates.map((r, i) => {
      const amount = parsePrice(r.amount, currency);
      if (!r.name.trim()) next[`rate${i}name`] = 'Enter a name.';
      if (amount === null) next[`rate${i}amount`] = 'Enter an amount such as 150.';
      return {
        ...(r.id ? { id: r.id } : {}),
        name: r.name.trim(),
        amount: { amount: amount ?? 0, currency },
        active: r.active,
      };
    });
    setErrors(next);
    if (Object.keys(next).length > 0) return;
    const body = { name: name.trim(), regions: parseRegions(regions), active, rates: parsed };
    setSaving(true);
    const result = zone ? await api.updateZone(zone.id, body) : await api.createZone(body);
    setSaving(false);
    if (!result.ok) {
      if (result.code === 'NAME_TAKEN') setErrors({ name: result.message });
      setFailure(result.message);
      return;
    }
    toast.show({ tone: 'success', title: `Delivery zone “${result.data.name}” saved` });
    onSaved();
    onClose();
  }

  return (
    <Dialog
      open
      onOpenChange={(open) => !open && !saving && onClose()}
      title={zone ? `Edit zone ${zone.name}` : 'New delivery zone'}
      footer={
        <>
          <Button onClick={onClose} disabled={saving}>
            Cancel
          </Button>
          <Button type="submit" form="zone-form" variant="primary" loading={saving}>
            Save zone
          </Button>
        </>
      }
    >
      <form id="zone-form" noValidate onSubmit={(e) => void submit(e)}>
        <div className="flex flex-col gap-4">
          {failure ? (
            <p role="alert" className="text-danger">
              {failure}
            </p>
          ) : null}
          <Input
            label="Zone name"
            required
            data-autofocus
            maxLength={80}
            value={name}
            error={errors.name}
            onChange={(e) => setName(e.target.value)}
          />
          <Textarea
            label="Areas covered"
            helper="Districts or towns, one per line or separated by commas."
            value={regions}
            onChange={(e) => setRegions(e.target.value)}
          />
          <Checkbox
            label="Offer delivery to this zone"
            checked={active}
            onChange={(e) => setActive(e.target.checked)}
          />
          {rates.map((rate, i) => (
            <fieldset
              key={rate.id ?? i}
              className="flex flex-col gap-2 rounded-md border border-border p-3"
            >
              <legend className="px-1 font-medium">Rate {i + 1}</legend>
              <Input
                label={`Rate ${i + 1} name`}
                maxLength={80}
                value={rate.name}
                error={errors[`rate${i}name`]}
                onChange={(e) => setRate(i, { name: e.target.value })}
              />
              <Input
                label={`Rate ${i + 1} price (${currency})`}
                inputMode="decimal"
                value={rate.amount}
                error={errors[`rate${i}amount`]}
                onChange={(e) => setRate(i, { amount: e.target.value })}
              />
              <Checkbox
                label={`Rate ${i + 1} is offered`}
                checked={rate.active}
                onChange={(e) => setRate(i, { active: e.target.checked })}
              />
              <div>
                <Button variant="quiet" onClick={() => setRates(rates.filter((_, j) => j !== i))}>
                  Remove<span className="sr-only"> rate {i + 1}</span>
                </Button>
              </div>
            </fieldset>
          ))}
          {rates.length < MAX_RATES ? (
            <div>
              <Button onClick={() => setRates([...rates, { name: '', amount: '', active: true }])}>
                Add a rate
              </Button>
            </div>
          ) : null}
        </div>
      </form>
    </Dialog>
  );
}
