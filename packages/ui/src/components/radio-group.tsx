import { useId, type ChangeEvent, type ReactNode } from 'react';
import { cn } from '../lib/cn.js';
import { FieldHint, FieldLabel, useField } from './field.js';

export interface RadioOption {
  value: string;
  label: ReactNode;
  /** Second line, e.g. delivery time or price. */
  description?: ReactNode;
  disabled?: boolean;
}

export interface RadioGroupProps {
  /** The question the group answers; rendered as the fieldset's legend. */
  legend: ReactNode;
  name: string;
  options: readonly RadioOption[];
  value?: string;
  defaultValue?: string;
  onValueChange?: (value: string) => void;
  helper?: ReactNode;
  error?: ReactNode;
  required?: boolean;
  /** `rows`: large bordered rows (storefront checkout); `plain`: compact list. */
  appearance?: 'plain' | 'rows';
  className?: string;
}

/**
 * Native radio buttons in a fieldset: arrow keys move the selection and the
 * group is a single Tab stop, as browsers implement it.
 */
export function RadioGroup({
  legend,
  name,
  options,
  value,
  defaultValue,
  onValueChange,
  helper,
  error,
  required,
  appearance = 'plain',
  className,
}: RadioGroupProps) {
  const field = useField({ prefix: 'radio', helper, error });
  const baseId = useId();
  const onChange = (event: ChangeEvent<HTMLInputElement>) => onValueChange?.(event.target.value);

  return (
    <fieldset
      className={cn('flex min-w-0 flex-col gap-1.5', className)}
      aria-describedby={field.describedBy}
      aria-invalid={field.invalid || undefined}
    >
      <FieldLabel as="legend" required={required} className="mb-0.5">
        {legend}
      </FieldLabel>
      <div className={cn('flex flex-col', appearance === 'rows' ? 'gap-2' : 'gap-0.5')}>
        {options.map((option, index) => {
          const optionId = `${baseId}-${index}`;
          return (
            <label
              key={option.value}
              htmlFor={optionId}
              className={cn(
                'flex cursor-pointer items-start gap-2.5 text-base text-text-primary ease-state',
                'has-disabled:cursor-not-allowed has-disabled:text-text-muted',
                appearance === 'rows'
                  ? 'min-h-11 rounded-md border border-border-strong bg-surface p-3 hover:border-text-muted has-checked:border-accent has-checked:bg-accent-subtle'
                  : 'min-h-6 py-0.5 pointer-coarse:min-h-11',
              )}
            >
              <input
                id={optionId}
                type="radio"
                name={name}
                value={option.value}
                disabled={option.disabled}
                required={required}
                {...(value !== undefined
                  ? { checked: value === option.value, onChange }
                  : { defaultChecked: defaultValue === option.value, onChange })}
                className={cn(
                  'mt-0.5 size-4 shrink-0 cursor-pointer appearance-none rounded-full border border-border-strong bg-surface',
                  'transition-[border-width,border-color] duration-(--motion-duration-press) ease-out',
                  'checked:border-4 checked:border-accent disabled:cursor-not-allowed disabled:opacity-50',
                )}
              />
              <span className="flex min-w-0 flex-col">
                <span className="font-medium">{option.label}</span>
                {option.description ? (
                  <span className="text-sm text-text-secondary">{option.description}</span>
                ) : null}
              </span>
            </label>
          );
        })}
      </div>
      <FieldHint id={field.hintId} invalid={field.invalid}>
        {field.hint}
      </FieldHint>
    </fieldset>
  );
}
