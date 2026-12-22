import { MAX_PRODUCT_OPTIONS } from '@storeforge/contracts';
import {
  Button,
  Input,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeaderCell,
  TableRow,
  cn,
} from '@storeforge/ui';
import { useState } from 'react';
import {
  applyPriceToAll,
  parseValues,
  syncVariants,
  type DraftErrors,
  type OptionDraft,
  type VariantDraft,
} from './product-draft';
import { Section } from './product-fields';

const hidden = (text: string) => <span className="sr-only">{text}</span>;

/** "Size: S, Colour: Red" for a combination; "Single variant" when there are no options. */
export function comboLabel(values: Record<string, string>): string {
  const parts = Object.entries(values).map(([name, value]) => `${name}: ${value}`);
  return parts.length ? parts.join(', ') : 'Single variant';
}

let optionCounter = 0;
export function newOptionKey(): string {
  optionCounter += 1;
  return `option-${optionCounter}`;
}

export interface OptionsVariantsEditorProps {
  options: OptionDraft[];
  variants: VariantDraft[];
  errors: DraftErrors;
  currency: string;
  disabled?: boolean;
  /** Show the cost price column: only for staff who may see cost. */
  showCost?: boolean;
  onChange: (next: { options: OptionDraft[]; variants: VariantDraft[] }) => void;
}

/**
 * The create form's options and variants: options typed as a name with comma-separated values,
 * every combination listed as a row (from `generateVariantCombinations`), and a price per row.
 */
export function OptionsVariantsEditor({
  options,
  variants,
  errors,
  currency,
  disabled,
  showCost = false,
  onChange,
}: OptionsVariantsEditorProps) {
  const [bulkPrice, setBulkPrice] = useState('');
  const [bulkCompare, setBulkCompare] = useState('');
  const simple = options.length === 0;

  function setOptions(next: OptionDraft[]) {
    onChange({ options: next, variants: syncVariants(next, variants) });
  }
  function setVariant(index: number, patch: Partial<VariantDraft>) {
    onChange({
      options,
      variants: variants.map((v, i) => (i === index ? { ...v, ...patch } : v)),
    });
  }

  return (
    <>
      <Section
        title="Options"
        description="Sizes, colours or anything shoppers choose between. Leave empty for a product with one version."
      >
        {options.map((option, i) => (
          <div
            key={option.key}
            role="group"
            aria-label={`Option ${i + 1}`}
            className="grid gap-3 sm:grid-cols-[1fr_2fr_auto] sm:items-start"
          >
            <Input
              label="Option name"
              value={option.name}
              maxLength={60}
              disabled={disabled}
              placeholder="Size"
              error={errors.options[i]?.name}
              onChange={(e) =>
                setOptions(options.map((o, j) => (j === i ? { ...o, name: e.target.value } : o)))
              }
            />
            <Input
              label="Values"
              value={option.valuesText}
              disabled={disabled}
              placeholder="S, M, L"
              helper={`${parseValues(option.valuesText).length} values, separated by commas`}
              error={errors.options[i]?.values}
              onChange={(e) =>
                setOptions(
                  options.map((o, j) => (j === i ? { ...o, valuesText: e.target.value } : o)),
                )
              }
            />
            <Button
              variant="quiet"
              className="sm:mt-6"
              disabled={disabled}
              onClick={() => setOptions(options.filter((_, j) => j !== i))}
            >
              Remove<span className="sr-only"> option {option.name || i + 1}</span>
            </Button>
          </div>
        ))}
        <div>
          <Button
            disabled={disabled || options.length >= MAX_PRODUCT_OPTIONS}
            onClick={() =>
              setOptions([...options, { key: newOptionKey(), name: '', valuesText: '' }])
            }
          >
            {options.length === 0 ? 'Add options such as size or colour' : 'Add another option'}
          </Button>
          {options.length >= MAX_PRODUCT_OPTIONS ? (
            <p className="mt-1 text-sm text-text-secondary">
              A product can have up to {MAX_PRODUCT_OPTIONS} options.
            </p>
          ) : null}
        </div>
      </Section>

      <Section
        title={simple ? 'Price' : 'Variants'}
        description={
          simple
            ? 'The price shoppers pay.'
            : `${variants.length} combination${variants.length === 1 ? '' : 's'}, one row each. Stock is managed separately once inventory is available.`
        }
      >
        {errors.general ? (
          <p role="alert" className="text-sm text-danger">
            {errors.general}
          </p>
        ) : null}
        {!simple && variants.length > 1 ? (
          <div className="grid gap-3 sm:grid-cols-[1fr_1fr_auto] sm:items-end">
            <Input
              label="Price for all variants"
              inputMode="decimal"
              value={bulkPrice}
              disabled={disabled}
              onChange={(e) => setBulkPrice(e.target.value)}
            />
            <Input
              label="Compare-at price for all"
              inputMode="decimal"
              value={bulkCompare}
              disabled={disabled}
              onChange={(e) => setBulkCompare(e.target.value)}
            />
            <Button
              disabled={disabled || bulkPrice.trim() === ''}
              onClick={() =>
                onChange({ options, variants: applyPriceToAll(variants, bulkPrice, bulkCompare) })
              }
            >
              Apply to all
            </Button>
          </div>
        ) : null}
        <Table caption="Variants of this product" wrapperClassName="border-border">
          <TableHead>
            <TableRow>
              <TableHeaderCell>Variant</TableHeaderCell>
              <TableHeaderCell>SKU</TableHeaderCell>
              <TableHeaderCell>Price ({currency})</TableHeaderCell>
              <TableHeaderCell>Compare-at ({currency})</TableHeaderCell>
              {showCost ? <TableHeaderCell>Cost ({currency})</TableHeaderCell> : null}
            </TableRow>
          </TableHead>
          <TableBody>
            {variants.map((variant, i) => {
              const label = comboLabel(variant.optionValues);
              const rowErrors = errors.variants[i];
              return (
                <TableRow
                  key={`${i}-${JSON.stringify(variant.optionValues)}`}
                  className="h-auto align-top"
                >
                  <TableCell className="py-2 pt-3 font-medium">{label}</TableCell>
                  <TableCell className="py-2">
                    <Input
                      label={hidden(`SKU for ${label}`)}
                      wrapperClassName="gap-0"
                      value={variant.sku}
                      disabled={disabled}
                      error={rowErrors?.sku}
                      onChange={(e) => setVariant(i, { sku: e.target.value })}
                    />
                  </TableCell>
                  <TableCell className="py-2">
                    <Input
                      label={hidden(`Price for ${label}`)}
                      wrapperClassName="gap-0"
                      inputMode="decimal"
                      value={variant.price}
                      disabled={disabled}
                      error={rowErrors?.price}
                      className={cn('min-w-28')}
                      onChange={(e) => setVariant(i, { price: e.target.value })}
                    />
                  </TableCell>
                  <TableCell className="py-2">
                    <Input
                      label={hidden(`Compare-at price for ${label}`)}
                      wrapperClassName="gap-0"
                      inputMode="decimal"
                      value={variant.compareAt}
                      disabled={disabled}
                      error={rowErrors?.compareAt}
                      className="min-w-28"
                      onChange={(e) => setVariant(i, { compareAt: e.target.value })}
                    />
                  </TableCell>
                  {showCost ? (
                    <TableCell className="py-2">
                      <Input
                        label={hidden(`Cost price for ${label}`)}
                        wrapperClassName="gap-0"
                        inputMode="decimal"
                        value={variant.cost}
                        disabled={disabled}
                        error={rowErrors?.cost}
                        className="min-w-28"
                        onChange={(e) => setVariant(i, { cost: e.target.value })}
                      />
                    </TableCell>
                  ) : null}
                </TableRow>
              );
            })}
          </TableBody>
        </Table>
      </Section>
    </>
  );
}
