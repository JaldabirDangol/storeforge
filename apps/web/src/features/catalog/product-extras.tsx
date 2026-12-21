/** The specifications and video parts of the product editor. */
import { Button, Input } from '@storeforge/ui';
import { Section } from './product-fields';

export interface Specification {
  name: string;
  value: string;
}

const MAX = 30;

/** Rows with neither side filled in are dropped. */
export const cleanSpecifications = (rows: readonly Specification[]): Specification[] =>
  rows
    .map((r) => ({ name: r.name.trim(), value: r.value.trim() }))
    .filter((r) => r.name || r.value);

export function SpecificationFields({
  rows,
  onChange,
  disabled,
  error,
}: {
  rows: Specification[];
  onChange: (rows: Specification[]) => void;
  disabled?: boolean;
  error?: string | undefined;
}) {
  const change = (at: number, patch: Partial<Specification>) =>
    onChange(rows.map((r, i) => (i === at ? { ...r, ...patch } : r)));
  return (
    <Section title="Specifications" description="Facts shown as a list, such as Material: Wool.">
      {rows.map((row, i) => (
        <fieldset key={i} className="flex flex-wrap items-end gap-2" disabled={disabled}>
          <legend className="sr-only">Specification {i + 1}</legend>
          <Input
            label={`Name ${i + 1}`}
            maxLength={60}
            value={row.name}
            onChange={(e) => change(i, { name: e.target.value })}
          />
          <Input
            label={`Value ${i + 1}`}
            wrapperClassName="min-w-48 flex-1"
            maxLength={500}
            value={row.value}
            onChange={(e) => change(i, { value: e.target.value })}
          />
          <Button variant="quiet" onClick={() => onChange(rows.filter((_, j) => j !== i))}>
            Remove<span className="sr-only"> specification {i + 1}</span>
          </Button>
        </fieldset>
      ))}
      {error ? (
        <p role="alert" className="text-sm text-danger">
          {error}
        </p>
      ) : null}
      {!disabled && rows.length < MAX ? (
        <div>
          <Button onClick={() => onChange([...rows, { name: '', value: '' }])}>
            Add a specification
          </Button>
        </div>
      ) : null}
    </Section>
  );
}

export function VideoField({
  value,
  onChange,
  disabled,
  error,
}: {
  value: string;
  onChange: (value: string) => void;
  disabled?: boolean;
  error?: string | undefined;
}) {
  return (
    <Section title="Video">
      <Input
        label="Video link"
        type="url"
        maxLength={300}
        value={value}
        disabled={disabled}
        error={error}
        helper="Optional. A YouTube or Vimeo link."
        onChange={(e) => onChange(e.target.value)}
      />
    </Section>
  );
}
