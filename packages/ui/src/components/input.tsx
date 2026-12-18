import type { InputHTMLAttributes, ReactNode, Ref } from 'react';
import { cn } from '../lib/cn.js';
import { FieldHint, FieldLabel, controlClass, useField } from './field.js';

export interface InputProps extends Omit<InputHTMLAttributes<HTMLInputElement>, 'id'> {
  /** Visible label above the field. Required: placeholders are not labels. */
  label: ReactNode;
  /** Hint below the field. Hidden while an error is shown. */
  helper?: ReactNode;
  /** Error below the field; marks the input invalid. */
  error?: ReactNode;
  id?: string;
  /** Extra classes for the wrapping element. */
  wrapperClassName?: string;
  ref?: Ref<HTMLInputElement>;
}

export function Input({
  label,
  helper,
  error,
  id,
  className,
  wrapperClassName,
  required,
  'aria-describedby': describedBy,
  ...props
}: InputProps) {
  const field = useField({ id, prefix: 'input', helper, error, describedBy });

  return (
    <div className={cn('flex flex-col gap-1.5', wrapperClassName)}>
      <FieldLabel htmlFor={field.controlId} required={required}>
        {label}
      </FieldLabel>
      <input
        id={field.controlId}
        required={required}
        aria-invalid={field.invalid || undefined}
        aria-describedby={field.describedBy}
        className={cn(controlClass, 'h-10 px-3 sm:h-8', className)}
        {...props}
      />
      <FieldHint id={field.hintId} invalid={field.invalid}>
        {field.hint}
      </FieldHint>
    </div>
  );
}
