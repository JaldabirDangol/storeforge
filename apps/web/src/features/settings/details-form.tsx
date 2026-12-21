import { Button, Checkbox, Input, Textarea, useToast } from '@storeforge/ui';
import { useEffect, useRef, useState } from 'react';
import { fieldMessage } from '../catalog/messages';
import { Section } from '../catalog/product-fields';
import { useSettingsApi, type StoreSettings, type StoreSettingsUpdate } from './api';
import { failureOf, SaveFailure, type Failure } from './save-failure';

const MAX_LINKS = 6;

interface Values {
  storeName: string;
  contactEmail: string;
  contactPhone: string;
  promoText: string;
  returnsUrl: string;
  bankTransferInstructions: string;
  codEnabled: boolean;
  smsOrderUpdates: boolean;
  gaMeasurementId: string;
  metaPixelId: string;
  socialLinks: { label: string; href: string }[];
}

function valuesOf(s: StoreSettings): Values {
  return {
    storeName: s.storeName,
    contactEmail: s.contactEmail ?? '',
    contactPhone: s.contactPhone ?? '',
    promoText: s.promoText ?? '',
    returnsUrl: s.returnsUrl ?? '',
    bankTransferInstructions: s.bankTransferInstructions ?? '',
    codEnabled: s.codEnabled,
    smsOrderUpdates: s.smsOrderUpdates,
    gaMeasurementId: s.gaMeasurementId ?? '',
    metaPixelId: s.metaPixelId ?? '',
    socialLinks: s.socialLinks.map((l) => ({ ...l })),
  };
}

/** Only what differs is sent; an emptied optional field is sent as null, which clears it. */
export function changesOf(saved: StoreSettings, values: Values): StoreSettingsUpdate {
  const before = valuesOf(saved);
  const out: StoreSettingsUpdate = {};
  if (values.storeName.trim() !== before.storeName) out.storeName = values.storeName.trim();
  for (const key of [
    'contactEmail',
    'contactPhone',
    'promoText',
    'returnsUrl',
    'bankTransferInstructions',
    'gaMeasurementId',
    'metaPixelId',
  ] as const) {
    if (values[key].trim() !== before[key]) out[key] = values[key].trim() || null;
  }
  if (values.codEnabled !== before.codEnabled) out.codEnabled = values.codEnabled;
  if (values.smsOrderUpdates !== before.smsOrderUpdates) {
    out.smsOrderUpdates = values.smsOrderUpdates;
  }
  const links = values.socialLinks
    .map((l) => ({ label: l.label.trim(), href: l.href.trim() }))
    .filter((l) => l.label || l.href);
  if (JSON.stringify(links) !== JSON.stringify(before.socialLinks)) out.socialLinks = links;
  return out;
}

export function StoreDetailsForm({
  settings,
  etag,
  onSaved,
  onReload,
}: {
  settings: StoreSettings;
  etag: string;
  onSaved: (settings: StoreSettings, etag: string | null) => void;
  onReload: () => Promise<void>;
}) {
  const api = useSettingsApi();
  const toast = useToast();
  const [values, setValues] = useState(() => valuesOf(settings));
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [failure, setFailure] = useState<Failure | null>(null);
  const [saving, setSaving] = useState(false);
  const resetNext = useRef(false);
  useEffect(() => {
    if (!resetNext.current) return;
    resetNext.current = false;
    setValues(valuesOf(settings));
    setErrors({});
  }, [settings]);

  const changes = changesOf(settings, values);
  const dirty = Object.keys(changes).length > 0;
  const set = (patch: Partial<Values>) => setValues((v) => ({ ...v, ...patch }));
  const setLink = (index: number, patch: Partial<Values['socialLinks'][number]>) =>
    set({
      socialLinks: values.socialLinks.map((l, i) => (i === index ? { ...l, ...patch } : l)),
    });

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    setFailure(null);
    if (!values.storeName.trim()) return setErrors({ storeName: 'Enter the store name.' });
    setErrors({});
    if (!dirty) return;
    setSaving(true);
    const result = await api.updateSettings(changes, etag);
    setSaving(false);
    if (!result.ok) {
      setErrors(
        Object.fromEntries(
          Object.entries(result.fields).map(([path, code]) => [path, fieldMessage(code)]),
        ),
      );
      setFailure(failureOf(result));
      return;
    }
    setValues(valuesOf(result.data));
    onSaved(result.data, result.etag);
    toast.show({ tone: 'success', title: 'Store details saved' });
  }

  return (
    <form noValidate aria-label="Store details" onSubmit={(e) => void submit(e)}>
      <div className="flex flex-col gap-4">
        {failure ? (
          <SaveFailure
            failure={failure}
            onReload={() => {
              setFailure(null);
              resetNext.current = true;
              void onReload();
            }}
          />
        ) : null}
        <Section title="Business details" description="Shown to shoppers in your store.">
          <Input
            label="Store name"
            required
            maxLength={120}
            value={values.storeName}
            error={errors.storeName}
            onChange={(e) => set({ storeName: e.target.value })}
          />
          <Input
            label="Contact email"
            type="email"
            maxLength={254}
            value={values.contactEmail}
            error={errors.contactEmail}
            onChange={(e) => set({ contactEmail: e.target.value })}
          />
          <Input
            label="Contact phone"
            type="tel"
            maxLength={30}
            value={values.contactPhone}
            error={errors.contactPhone}
            onChange={(e) => set({ contactPhone: e.target.value })}
          />
        </Section>
        <Section title="Store pages" description="The promo line, returns link and social links.">
          <Input
            label="Promo line"
            maxLength={160}
            helper="One line above the store header. Leave empty to show none."
            value={values.promoText}
            error={errors.promoText}
            onChange={(e) => set({ promoText: e.target.value })}
          />
          <Input
            label="Returns page link"
            helper="An https address, or a path on your store such as /pages/returns."
            value={values.returnsUrl}
            error={errors.returnsUrl}
            onChange={(e) => set({ returnsUrl: e.target.value })}
          />
          {values.socialLinks.map((link, i) => (
            <fieldset key={i} className="flex flex-wrap items-end gap-2">
              <legend className="sr-only">Social link {i + 1}</legend>
              <Input
                label={`Link ${i + 1} name`}
                maxLength={60}
                value={link.label}
                error={errors[`socialLinks[${i}].label`]}
                onChange={(e) => setLink(i, { label: e.target.value })}
              />
              <Input
                label={`Link ${i + 1} address`}
                wrapperClassName="min-w-48 flex-1"
                value={link.href}
                error={errors[`socialLinks[${i}].href`]}
                onChange={(e) => setLink(i, { href: e.target.value })}
              />
              <Button
                variant="quiet"
                onClick={() => set({ socialLinks: values.socialLinks.filter((_, j) => j !== i) })}
              >
                Remove<span className="sr-only"> link {i + 1}</span>
              </Button>
            </fieldset>
          ))}
          {values.socialLinks.length < MAX_LINKS ? (
            <div>
              <Button
                onClick={() =>
                  set({ socialLinks: [...values.socialLinks, { label: '', href: '' }] })
                }
              >
                Add a social link
              </Button>
            </div>
          ) : null}
        </Section>
        <Section
          title="Cash on delivery"
          description="Shoppers pay the courier. To switch it off, set up bank transfer below."
        >
          <Checkbox
            label="Accept cash on delivery"
            checked={values.codEnabled}
            onChange={(e) => set({ codEnabled: e.target.checked })}
          />
          {errors.codEnabled ? (
            <p role="alert">Keep cash on delivery on, or add bank transfer instructions.</p>
          ) : null}
        </Section>
        <Section
          title="Bank transfer"
          description="Shown to shoppers who choose to pay by bank transfer."
        >
          <Textarea
            label="Instructions"
            helper="Bank name, account name and number, and what to write as the reference."
            maxLength={2000}
            value={values.bankTransferInstructions}
            error={errors.bankTransferInstructions}
            onChange={(e) => set({ bankTransferInstructions: e.target.value })}
          />
        </Section>
        {settings.smsAvailable ? (
          <Section
            title="Text messages"
            description="Each text is paid from your SMS provider credit. Shoppers can turn these off in their account."
          >
            <Checkbox
              label="Text shoppers when an order is confirmed, shipped, delivered or cancelled"
              checked={values.smsOrderUpdates}
              onChange={(e) => set({ smsOrderUpdates: e.target.checked })}
            />
          </Section>
        ) : null}
        <Section
          title="Analytics"
          description="Optional. Shoppers are asked first; nothing loads until they accept. Mention these in your privacy page."
        >
          <Input
            label="Google Analytics measurement ID"
            placeholder="G-XXXXXXXXXX"
            maxLength={22}
            value={values.gaMeasurementId}
            error={errors.gaMeasurementId}
            onChange={(e) => set({ gaMeasurementId: e.target.value })}
          />
          <Input
            label="Meta Pixel ID"
            inputMode="numeric"
            maxLength={20}
            value={values.metaPixelId}
            error={errors.metaPixelId}
            onChange={(e) => set({ metaPixelId: e.target.value })}
          />
        </Section>
        <div className="flex items-center justify-end gap-2">
          {dirty ? (
            <span className="mr-auto text-sm text-text-secondary">You have unsaved changes.</span>
          ) : null}
          <Button type="submit" variant="primary" loading={saving} disabled={!dirty}>
            Save store details
          </Button>
        </div>
      </div>
    </form>
  );
}
