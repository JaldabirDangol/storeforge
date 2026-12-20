import { useState, type InputHTMLAttributes, type ReactNode, type Ref } from 'react';
import { cn } from '../lib/cn.js';
import { FieldHint, FieldLabel, controlClass, useField } from './field.js';
import { EyeIcon } from './icons.js';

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

/** One-line text. A password field gets a button that shows what was typed. */
export function Input({
  label,
  helper,
  error,
  id,
  className,
  wrapperClassName,
  required,
  type,
  'aria-describedby': describedBy,
  ...props
}: InputProps) {
  const field = useField({ id, prefix: 'input', helper, error, describedBy });
  const password = type === 'password';
  const [revealed, setRevealed] = useState(false);

  const control = (
    <input
      id={field.controlId}
      type={password && revealed ? 'text' : type}
      required={required}
      aria-invalid={field.invalid || undefined}
      aria-describedby={field.describedBy}
      className={cn(controlClass, 'h-10 px-3 sm:h-8', password && 'pr-11', className)}
      {...props}
    />
  );

  return (
    <div className={cn('flex flex-col gap-1.5', wrapperClassName)}>
      <FieldLabel htmlFor={field.controlId} required={required}>
        {label}
      </FieldLabel>
      {password ? (
        <div className="relative">
          {control}
          {/* Named without the word "password", which is the field's own name. */}
          <button
            type="button"
            aria-label="Show what I typed"
            aria-pressed={revealed}
            aria-controls={field.controlId}
            disabled={props.disabled}
            onClick={() => setRevealed(!revealed)}
            className="absolute inset-y-0 right-0 inline-flex w-10 items-center justify-center rounded-md text-text-muted press hover:text-text-primary"
          >
            <EyeIcon open={revealed} />
          </button>
        </div>
      ) : (
        control
      )}
      <FieldHint id={field.hintId} invalid={field.invalid}>
        {field.hint}
      </FieldHint>
    </div>
  );
}
