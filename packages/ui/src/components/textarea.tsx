import {
  useState,
  type ChangeEvent,
  type ReactNode,
  type Ref,
  type TextareaHTMLAttributes,
} from 'react';
import { cn } from '../lib/cn.js';
import { FieldHint, FieldLabel, controlClass, useField } from './field.js';

export interface TextareaProps extends Omit<TextareaHTMLAttributes<HTMLTextAreaElement>, 'id'> {
  label: ReactNode;
  helper?: ReactNode;
  error?: ReactNode;
  id?: string;
  wrapperClassName?: string;
  ref?: Ref<HTMLTextAreaElement>;
}

/**
 * Multi-line text. Grows with its content up to 240 px (CSS field-sizing).
 * With `maxLength`, a character count is shown and announced politely.
 */
export function Textarea({
  label,
  helper,
  error,
  id,
  className,
  wrapperClassName,
  required,
  maxLength,
  onChange,
  'aria-describedby': describedBy,
  ...props
}: TextareaProps) {
  const field = useField({ id, prefix: 'textarea', helper, error, describedBy });
  const initial = String(props.value ?? props.defaultValue ?? '');
  const [length, setLength] = useState(initial.length);
  const countId = `${field.controlId}-count`;
  const count = props.value !== undefined ? String(props.value).length : length;

  function handleChange(event: ChangeEvent<HTMLTextAreaElement>) {
    setLength(event.target.value.length);
    onChange?.(event);
  }

  return (
    <div className={cn('flex flex-col gap-1.5', wrapperClassName)}>
      <FieldLabel htmlFor={field.controlId} required={required}>
        {label}
      </FieldLabel>
      <textarea
        id={field.controlId}
        required={required}
        maxLength={maxLength}
        aria-invalid={field.invalid || undefined}
        aria-describedby={
          [field.describedBy, maxLength ? countId : undefined].filter(Boolean).join(' ') ||
          undefined
        }
        onChange={handleChange}
        className={cn(
          controlClass,
          'min-h-20 max-h-60 resize-y px-3 py-2 [field-sizing:content]',
          className,
        )}
        {...props}
      />
      <div className="flex items-start gap-3">
        <div className="min-w-0 flex-1">
          <FieldHint id={field.hintId} invalid={field.invalid}>
            {field.hint}
          </FieldHint>
        </div>
        {maxLength ? (
          <p id={countId} aria-live="polite" className="text-sm text-text-muted tabular">
            {count} / {maxLength}
          </p>
        ) : null}
      </div>
    </div>
  );
}
