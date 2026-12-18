import { useId, type InputHTMLAttributes, type ReactNode, type Ref } from 'react';
import { cn } from '../lib/cn.js';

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
  'aria-describedby': describedBy,
  ...props
}: InputProps) {
  const autoId = useId();
  const inputId = id ?? `input-${autoId}`;
  const hintId = `${inputId}-hint`;
  const hasError = error !== undefined && error !== null && error !== false && error !== '';
  const hint = hasError ? error : helper;
  const describedByIds = [describedBy, hint ? hintId : undefined].filter(Boolean).join(' ');

  return (
    <div className={cn('flex flex-col gap-1.5', wrapperClassName)}>
      <label htmlFor={inputId} className="text-base font-medium text-text-primary">
        {label}
      </label>
      <input
        id={inputId}
        aria-invalid={hasError || undefined}
        aria-describedby={describedByIds || undefined}
        className={cn(
          'h-10 w-full rounded-md border border-border-strong bg-surface px-3 text-md text-text-primary',
          'sm:h-8 sm:text-base',
          'placeholder:text-text-muted',
          'hover:border-text-muted',
          'focus-visible:border-accent focus-visible:outline-2 focus-visible:outline-offset-0 focus-visible:outline-accent',
          'disabled:cursor-not-allowed disabled:bg-surface-sunken disabled:text-text-muted',
          'aria-invalid:border-danger aria-invalid:focus-visible:outline-danger',
          className,
        )}
        {...props}
      />
      {hint ? (
        <p
          id={hintId}
          className={cn('text-sm', hasError ? 'text-danger' : 'text-text-secondary')}
          data-slot={hasError ? 'error' : 'helper'}
        >
          {hint}
        </p>
      ) : null}
    </div>
  );
}
