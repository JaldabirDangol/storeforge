import type { ReactNode, Ref, SelectHTMLAttributes } from 'react';
import { cn } from '../lib/cn.js';
import { FieldHint, FieldLabel, controlClass, useField } from './field.js';

export interface SelectOption {
  value: string;
  label: string;
  disabled?: boolean;
}

export interface SelectProps extends Omit<SelectHTMLAttributes<HTMLSelectElement>, 'id'> {
  label: ReactNode;
  helper?: ReactNode;
  error?: ReactNode;
  id?: string;
  /** Options to render; or pass <option> children instead. */
  options?: readonly SelectOption[];
  /** First, empty option such as "Choose a district". */
  placeholder?: string;
  wrapperClassName?: string;
  ref?: Ref<HTMLSelectElement>;
}

/**
 * A native <select>: phones get the platform picker, keyboard and screen
 * readers work without extra code. Use it for short fixed lists; long or
 * searchable lists use a combobox (Phase 2).
 */
export function Select({
  label,
  helper,
  error,
  id,
  options,
  placeholder,
  className,
  wrapperClassName,
  required,
  children,
  'aria-describedby': describedBy,
  ...props
}: SelectProps) {
  const field = useField({ id, prefix: 'select', helper, error, describedBy });
  return (
    <div className={cn('flex flex-col gap-1.5', wrapperClassName)}>
      <FieldLabel htmlFor={field.controlId} required={required}>
        {label}
      </FieldLabel>
      <div className="relative">
        <select
          id={field.controlId}
          required={required}
          aria-invalid={field.invalid || undefined}
          aria-describedby={field.describedBy}
          className={cn(controlClass, 'h-10 appearance-none pr-9 pl-3 sm:h-8', className)}
          {...props}
        >
          {placeholder !== undefined ? <option value="">{placeholder}</option> : null}
          {options?.map((option) => (
            <option key={option.value} value={option.value} disabled={option.disabled}>
              {option.label}
            </option>
          ))}
          {children}
        </select>
        <svg
          aria-hidden="true"
          viewBox="0 0 16 16"
          className="pointer-events-none absolute top-1/2 right-3 size-4 -translate-y-1/2 text-text-muted"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.5"
          strokeLinecap="round"
          strokeLinejoin="round"
        >
          <path d="m4 6 4 4 4-4" />
        </svg>
      </div>
      <FieldHint id={field.hintId} invalid={field.invalid}>
        {field.hint}
      </FieldHint>
    </div>
  );
}
