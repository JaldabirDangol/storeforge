import { HEADING_FONT_STACKS, HEADING_FONTS, type HeadingFont } from '@storeforge/contracts';
import { Button, ConfirmDialog, Input, Select, describeStoreTheme, useToast } from '@storeforge/ui';
import { useRef, useState } from 'react';
import { Section } from '../catalog/product-fields';
import { ACCEPTED_IMAGES, MAX_UPLOAD_BYTES } from '../catalog/product-images';
import { useSettingsApi, type StoreTheme } from './api';
import { failureOf, SaveFailure, type Failure } from './save-failure';

const HEX = /^#[0-9a-f]{6}$/i;

/** The surfaces of the two themes (tokens.css), so both show whatever theme the dashboard uses. */
const SURFACES = {
  light: { background: 'oklch(1 0 0)', color: 'oklch(0.2 0.008 250)' },
  dark: { background: 'oklch(0.21 0.006 250)', color: 'oklch(0.96 0.004 250)' },
};

/**
 * What the store will look like with a colour and heading face. The accent colours and contrast
 * come from the same engine the api and storefront use.
 */
export function ThemePreview({ color, font }: { color: string; font: HeadingFont }) {
  const theme = HEX.test(color) ? describeStoreTheme(color) : null;
  if (!theme) {
    return (
      <p className="text-sm text-text-secondary">
        Without a brand colour your store uses the standard StoreForge accent.
      </p>
    );
  }
  return (
    <div className="grid gap-3 sm:grid-cols-2">
      {(['light', 'dark'] as const).map((mode) => {
        const set = theme[mode];
        const name = mode === 'light' ? 'Light' : 'Dark';
        return (
          <div
            key={mode}
            role="group"
            aria-label={`${name} preview`}
            className="flex flex-col gap-2 rounded-lg border border-border p-4"
            style={SURFACES[mode]}
          >
            <p
              className="text-lg font-semibold"
              style={{ fontFamily: HEADING_FONT_STACKS[font].stack }}
            >
              {name} theme heading
            </p>
            <span
              className="self-start rounded-md px-3 py-1.5 font-medium"
              style={{ background: set.accent, color: set.onAccent }}
            >
              Add to bag
            </span>
            <p className="text-sm">
              Button text contrast {set.contrast.toFixed(2)}:1,{' '}
              {set.contrast >= 4.5 ? 'passes' : 'fails'} the 4.5:1 minimum.
            </p>
            <p className="text-sm">
              {set.adjusted
                ? 'Your colour was made darker or lighter so text stays readable.'
                : 'Your colour is used as it is.'}
            </p>
          </div>
        );
      })}
    </div>
  );
}

export function BrandingSection({
  theme,
  etag,
  onSaved,
  onReload,
}: {
  theme: StoreTheme;
  etag: string;
  onSaved: (theme: StoreTheme, etag: string | null) => void;
  onReload: () => Promise<void>;
}) {
  const api = useSettingsApi();
  const toast = useToast();
  const picker = useRef<HTMLInputElement>(null);
  const [color, setColor] = useState(theme.brandColor ?? '');
  const [font, setFont] = useState<HeadingFont>(theme.headingFont ?? 'inter');
  const [colorError, setColorError] = useState<string>();
  const [logoError, setLogoError] = useState<string>();
  const [failure, setFailure] = useState<Failure | null>(null);
  const [saving, setSaving] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [removing, setRemoving] = useState(false);

  const dirty =
    color.trim().toLowerCase() !== (theme.brandColor ?? '') ||
    font !== (theme.headingFont ?? 'inter');

  async function upload(file: File) {
    setFailure(null);
    setLogoError(undefined);
    if (file.size > MAX_UPLOAD_BYTES) {
      setLogoError('That file is too large. An image can be at most 10 MB.');
      return;
    }
    setUploading(true);
    const result = await api.uploadLogo(file, etag);
    setUploading(false);
    if (!result.ok) {
      if (result.status === 412) setFailure(failureOf(result));
      else setLogoError(result.message);
      return;
    }
    onSaved(result.data, result.etag);
    toast.show({ tone: 'success', title: 'Logo saved' });
  }

  async function removeLogo() {
    const result = await api.updateTheme({ logoRef: null }, etag);
    if (!result.ok) {
      setFailure(failureOf(result));
      throw new Error(result.code);
    }
    onSaved(result.data, result.etag);
    toast.show({ tone: 'success', title: 'Logo removed' });
  }

  async function save(event: React.FormEvent) {
    event.preventDefault();
    setFailure(null);
    const value = color.trim().toLowerCase();
    if (value && !HEX.test(value)) return setColorError('Use a hex colour such as #7a2e1f.');
    setColorError(undefined);
    setSaving(true);
    const result = await api.updateTheme({ brandColor: value || null, headingFont: font }, etag);
    setSaving(false);
    if (!result.ok) return setFailure(failureOf(result));
    setColor(result.data.brandColor ?? '');
    onSaved(result.data, result.etag);
    toast.show({ tone: 'success', title: 'Branding saved' });
  }

  return (
    <Section title="Branding" description="Your logo, colour and heading font.">
      {failure ? (
        <SaveFailure
          failure={failure}
          onReload={() => {
            setFailure(null);
            void onReload();
          }}
        />
      ) : null}
      <div className="flex flex-col gap-2">
        <p className="font-medium">Logo</p>
        {theme.logoUrl ? (
          <img
            src={theme.logoUrl}
            alt="Current logo"
            className="h-16 max-w-48 self-start rounded-md border border-border bg-surface-sunken object-contain"
          />
        ) : (
          <p className="text-sm text-text-secondary">
            No logo. Your store shows the first letter of its name.
          </p>
        )}
        <div className="flex flex-wrap gap-2">
          <Button loading={uploading} onClick={() => picker.current?.click()}>
            {theme.logoRef ? 'Replace logo' : 'Upload logo'}
          </Button>
          {theme.logoRef ? (
            <Button variant="quiet" onClick={() => setRemoving(true)}>
              Remove logo
            </Button>
          ) : null}
          <input
            ref={picker}
            type="file"
            accept={ACCEPTED_IMAGES}
            aria-label="Choose a logo file"
            className="sr-only"
            tabIndex={-1}
            onChange={(e) => {
              const file = e.target.files?.[0];
              e.target.value = '';
              if (file) void upload(file);
            }}
          />
        </div>
        {logoError ? (
          <p role="alert" className="text-sm text-danger">
            {logoError}
          </p>
        ) : (
          <p className="text-sm text-text-secondary">
            JPEG, PNG, WebP or AVIF, up to 10 MB. SVG is not accepted. Saved at once.
          </p>
        )}
      </div>
      <form noValidate aria-label="Colour and font" onSubmit={(e) => void save(e)}>
        <div className="flex flex-col gap-4">
          <div className="flex flex-wrap items-end gap-2">
            <Input
              label="Brand colour"
              placeholder="#7a2e1f"
              maxLength={7}
              value={color}
              error={colorError}
              onChange={(e) => setColor(e.target.value)}
            />
            <input
              type="color"
              aria-label="Pick the brand colour"
              value={HEX.test(color) ? color.toLowerCase() : '#000000'}
              onChange={(e) => setColor(e.target.value)}
              className="h-10 w-14 rounded-md border border-border-strong bg-surface sm:h-8"
            />
            {color ? (
              <Button variant="quiet" onClick={() => setColor('')}>
                Clear colour
              </Button>
            ) : null}
          </div>
          <Select
            label="Heading font"
            value={font}
            options={HEADING_FONTS.map((value) => ({
              value,
              label: HEADING_FONT_STACKS[value].label,
            }))}
            helper="Body text stays Inter. The preview may use a similar font installed on your device."
            onChange={(e) => setFont(e.target.value as HeadingFont)}
          />
          <ThemePreview color={color.trim()} font={font} />
          <div className="flex justify-end">
            <Button type="submit" variant="primary" loading={saving} disabled={!dirty}>
              Save colour and font
            </Button>
          </div>
        </div>
      </form>
      <ConfirmDialog
        open={removing}
        onOpenChange={setRemoving}
        title="Remove the logo?"
        description="Your store shows the first letter of its name instead."
        confirmLabel="Remove logo"
        cancelLabel="Keep logo"
        onConfirm={removeLogo}
      />
    </Section>
  );
}
