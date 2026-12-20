import { Banner, Button, Input, Select, useToast } from '@storeforge/ui';
import { useState } from 'react';
import { Section } from '../catalog/product-fields';
import {
  AA_CONTRAST,
  BODY_TEXT,
  STANDARD_PAGE,
  hexContrast,
  isColor,
  textOn,
} from '../store/appearance';
import { useSettingsApi, type Appearance } from './api';
import { failureOf, SaveFailure, type Failure } from './save-failure';

const LAYOUTS: { value: Appearance['layout']; label: string }[] = [
  { value: 'standard', label: 'Standard' },
  { value: 'compact', label: 'Compact: narrower, less space' },
  { value: 'roomy', label: 'Roomy: wider, more space' },
];
const SECTIONS: { value: Appearance['sections']; label: string }[] = [
  { value: 'plain', label: 'Plain' },
  { value: 'banded', label: 'Banded: every other section tinted' },
  { value: 'lined', label: 'Lined: dividers between sections' },
];

/** The standard highlight, the design's navy. */
const STANDARD_HIGHLIGHT = '#041534';
const WIDTH = { compact: '75%', standard: '88%', roomy: '100%' };
const SPACE = { compact: 6, standard: 12, roomy: 20 };
const ERROR = 'Use a colour such as #f4ede4.';

const clean = (value: string) => value.trim().toLowerCase();

/** A small picture of the shop's home page with these choices. */
export function AppearancePreview({ appearance }: { appearance: Appearance }) {
  const page = appearance.pageColor ?? STANDARD_PAGE;
  const highlight = appearance.highlightColor ?? STANDARD_HIGHLIGHT;
  const block = { background: highlight, color: textOn(highlight) };
  return (
    <div
      role="group"
      aria-label="Theme preview"
      className="overflow-hidden rounded-lg border border-border text-xs"
      style={{ background: page, color: BODY_TEXT }}
    >
      <p className="px-2 py-1 text-center" style={block}>
        Promo bar
      </p>
      <div className="mx-auto" style={{ width: WIDTH[appearance.layout] }}>
        {['New arrivals', 'Banner', 'About the shop'].map((name, i) => (
          <div
            key={name}
            style={{
              paddingBlock: SPACE[appearance.layout],
              paddingInline: 8,
              background:
                appearance.sections === 'banded' && i % 2 === 1
                  ? `color-mix(in srgb, ${page} 93%, #041534)`
                  : undefined,
              borderTop: appearance.sections === 'lined' && i > 0 ? '1px solid #c5c6cf' : undefined,
            }}
          >
            {name === 'Banner' ? (
              <p className="rounded-sm p-2 text-center" style={block}>
                {name}
              </p>
            ) : (
              <p>{name}</p>
            )}
          </div>
        ))}
      </div>
    </div>
  );
}

function ColorField({
  label,
  value,
  error,
  fallback,
  onChange,
}: {
  label: string;
  value: string;
  error?: string;
  fallback: string;
  onChange: (value: string) => void;
}) {
  return (
    <div className="flex flex-wrap items-end gap-2">
      <Input
        label={label}
        placeholder={fallback}
        maxLength={7}
        value={value}
        error={error}
        onChange={(e) => onChange(e.target.value)}
      />
      <input
        type="color"
        aria-label={`Pick the ${label.toLowerCase()}`}
        value={isColor(clean(value)) ? clean(value) : fallback}
        onChange={(e) => onChange(e.target.value)}
        className="h-10 w-14 rounded-md border border-border-strong bg-surface sm:h-8"
      />
      {value ? (
        <Button variant="quiet" onClick={() => onChange('')}>
          Clear {label.toLowerCase()}
        </Button>
      ) : null}
    </div>
  );
}

export function AppearanceSection({
  appearance,
  etag,
  onSaved,
  onReload,
}: {
  appearance: Appearance;
  etag: string;
  onSaved: (appearance: Appearance, etag: string | null) => void;
  onReload: () => Promise<void>;
}) {
  const api = useSettingsApi();
  const toast = useToast();
  const [layout, setLayout] = useState(appearance.layout);
  const [sections, setSections] = useState(appearance.sections);
  const [page, setPage] = useState(appearance.pageColor ?? '');
  const [highlight, setHighlight] = useState(appearance.highlightColor ?? '');
  const [submitted, setSubmitted] = useState(false);
  const [failure, setFailure] = useState<Failure | null>(null);
  const [saving, setSaving] = useState(false);

  const valid = (value: string) => !clean(value) || isColor(clean(value));
  const colorOf = (value: string) => (isColor(clean(value)) ? clean(value) : null);
  const chosen: Appearance = {
    layout,
    sections,
    pageColor: colorOf(page),
    highlightColor: colorOf(highlight),
  };
  const dirty =
    layout !== appearance.layout ||
    sections !== appearance.sections ||
    clean(page) !== (appearance.pageColor ?? '') ||
    clean(highlight) !== (appearance.highlightColor ?? '');
  const contrast = chosen.pageColor ? hexContrast(chosen.pageColor, BODY_TEXT) : null;

  async function save(event: React.FormEvent) {
    event.preventDefault();
    setFailure(null);
    setSubmitted(true);
    if (!valid(page) || !valid(highlight)) return;
    setSaving(true);
    const result = await api.saveAppearance(chosen, etag);
    setSaving(false);
    if (!result.ok) return setFailure(failureOf(result));
    setPage(result.data.pageColor ?? '');
    setHighlight(result.data.highlightColor ?? '');
    onSaved(result.data, result.etag);
    toast.show({ tone: 'success', title: 'Theme saved' });
  }

  return (
    <Section title="Theme" description="The layout and colours of your shop.">
      {failure ? (
        <SaveFailure
          failure={failure}
          onReload={() => {
            setFailure(null);
            void onReload();
          }}
        />
      ) : null}
      <form noValidate aria-label="Theme" onSubmit={(e) => void save(e)}>
        <div className="flex flex-col gap-4">
          <Select
            label="Layout"
            value={layout}
            options={LAYOUTS}
            onChange={(e) => setLayout(e.target.value as Appearance['layout'])}
          />
          <Select
            label="Home page sections"
            value={sections}
            options={SECTIONS}
            onChange={(e) => setSections(e.target.value as Appearance['sections'])}
          />
          <ColorField
            label="Page colour"
            value={page}
            fallback={STANDARD_PAGE}
            error={submitted && !valid(page) ? ERROR : undefined}
            onChange={setPage}
          />
          {contrast !== null && contrast < AA_CONTRAST ? (
            <Banner tone="warning" live title="Text would be hard to read">
              The shop&apos;s text on this page colour has a contrast of {contrast.toFixed(2)}:1,
              below the {AA_CONTRAST}:1 minimum. Choose a lighter colour. You can still save it.
            </Banner>
          ) : null}
          <ColorField
            label="Highlight colour"
            value={highlight}
            fallback={STANDARD_HIGHLIGHT}
            error={submitted && !valid(highlight) ? ERROR : undefined}
            onChange={setHighlight}
          />
          <p className="text-sm text-text-secondary">
            Used for the promo bar and home page banners, with black or white text, whichever reads
            better.
          </p>
          <AppearancePreview appearance={chosen} />
          <div className="flex justify-end">
            <Button type="submit" variant="primary" loading={saving} disabled={!dirty}>
              Save theme
            </Button>
          </div>
        </div>
      </form>
    </Section>
  );
}
