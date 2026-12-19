import { Checkbox, FieldLabel, Input, Textarea, cn } from '@storeforge/ui';
import type { ReactNode } from 'react';
import type { Category } from './api';
import { buildTree } from './categories-tree';

export interface DetailsValues {
  title: string;
  slug: string;
  description: string;
  seoTitle: string;
  seoDescription: string;
}

export interface DetailsErrors {
  title?: string | undefined;
  slug?: string | undefined;
  description?: string | undefined;
  seoTitle?: string | undefined;
  seoDescription?: string | undefined;
}

/** A bordered group with a heading, the building block of the editor's two columns. */
export function Section({
  title,
  description,
  children,
  className,
}: {
  title: string;
  description?: ReactNode;
  children: ReactNode;
  className?: string;
}) {
  return (
    <section
      aria-label={title}
      className={cn(
        'flex flex-col gap-4 rounded-lg border border-border bg-surface p-4',
        className,
      )}
    >
      <div className="flex flex-col gap-0.5">
        <h2 className="text-md font-semibold">{title}</h2>
        {description ? <p className="text-sm text-text-secondary">{description}</p> : null}
      </div>
      {children}
    </section>
  );
}

export function DetailsFields({
  values,
  errors,
  onChange,
  disabled,
  slugHelper,
}: {
  values: DetailsValues;
  errors: DetailsErrors;
  onChange: (patch: Partial<DetailsValues>) => void;
  disabled?: boolean;
  slugHelper?: string;
}) {
  return (
    <Section title="Details">
      <Input
        label="Product name"
        required
        value={values.title}
        maxLength={200}
        disabled={disabled}
        error={errors.title}
        onChange={(e) => onChange({ title: e.target.value })}
      />
      <Textarea
        label="Description"
        value={values.description}
        maxLength={10_000}
        disabled={disabled}
        error={errors.description}
        helper="Plain text. Shown on the product page."
        onChange={(e) => onChange({ description: e.target.value })}
      />
      <Input
        label="URL name"
        value={values.slug}
        maxLength={80}
        disabled={disabled}
        error={errors.slug}
        helper={
          slugHelper ?? 'Lower-case letters, digits and hyphens. Made from the name if left empty.'
        }
        onChange={(e) => onChange({ slug: e.target.value })}
      />
    </Section>
  );
}

export function SeoFields({
  values,
  errors,
  onChange,
  disabled,
}: {
  values: DetailsValues;
  errors: DetailsErrors;
  onChange: (patch: Partial<DetailsValues>) => void;
  disabled?: boolean;
}) {
  return (
    <Section title="Search engine listing" description="How the product appears in search results.">
      <Input
        label="Page title"
        value={values.seoTitle}
        maxLength={70}
        disabled={disabled}
        error={errors.seoTitle}
        onChange={(e) => onChange({ seoTitle: e.target.value })}
      />
      <Textarea
        label="Page description"
        value={values.seoDescription}
        maxLength={320}
        disabled={disabled}
        error={errors.seoDescription}
        onChange={(e) => onChange({ seoDescription: e.target.value })}
      />
    </Section>
  );
}

export function CategoryPicker({
  categories,
  selected,
  onChange,
  disabled,
  loading,
  error,
}: {
  categories: readonly Category[];
  selected: readonly string[];
  onChange: (ids: string[]) => void;
  disabled?: boolean;
  loading?: boolean;
  error?: string | undefined;
}) {
  const tree = buildTree(categories);
  const toggle = (id: string, on: boolean) =>
    onChange(on ? [...selected, id] : selected.filter((s) => s !== id));
  return (
    <Section title="Categories" description="Where shoppers can find this product.">
      {loading ? <p className="text-sm text-text-secondary">Loading categories…</p> : null}
      {error ? <p className="text-sm text-danger">{error}</p> : null}
      {!loading && !error && tree.length === 0 ? (
        <p className="text-sm text-text-secondary">
          You have no categories yet. Add some on the Categories page, then pick them here.
        </p>
      ) : null}
      {tree.length > 0 ? (
        <fieldset className="flex flex-col gap-1" disabled={disabled}>
          <FieldLabel as="legend" className="sr-only">
            Categories for this product
          </FieldLabel>
          {tree.map(({ category, children }) => (
            <div key={category.id} className="flex flex-col gap-1">
              <Checkbox
                label={category.name}
                checked={selected.includes(category.id)}
                onChange={(e) => toggle(category.id, e.target.checked)}
              />
              {children.map((child) => (
                <Checkbox
                  key={child.id}
                  wrapperClassName="pl-6"
                  label={child.name}
                  checked={selected.includes(child.id)}
                  onChange={(e) => toggle(child.id, e.target.checked)}
                />
              ))}
            </div>
          ))}
        </fieldset>
      ) : null}
    </Section>
  );
}

/** Where product images go once media upload exists (roadmap task 17). */
export function ImagesPlaceholder() {
  return (
    <Section title="Images" description="Photos of the product.">
      <p className="rounded-md border border-dashed border-border-strong px-3 py-6 text-sm text-text-secondary">
        Image upload is not available yet. It arrives with the media update; until then products are
        saved without photos.
      </p>
    </Section>
  );
}
