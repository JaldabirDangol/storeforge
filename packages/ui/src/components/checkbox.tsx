import { useEffect, useRef, type InputHTMLAttributes, type ReactNode, type Ref } from 'react';
import { cn } from '../lib/cn.js';
import { FieldHint, useField } from './field.js';

export interface CheckboxProps extends Omit<InputHTMLAttributes<HTMLInputElement>, 'id' | 'type'> {
  /** Clickable label next to the box. */
  label: ReactNode;
  helper?: ReactNode;
  error?: ReactNode;
  id?: string;
  /** Mixed state, e.g. "select all" when only some rows are selected. */
  indeterminate?: boolean;
  /** Hide the label visually but keep it for screen readers (table row selection). */
  hideLabel?: boolean;
  wrapperClassName?: string;
  ref?: Ref<HTMLInputElement>;
}

/** A native checkbox, 16 px box inside a 24 px (44 px on touch) hit area. */
export function Checkbox({
  label,
  helper,
  error,
  id,
  indeterminate = false,
  hideLabel = false,
  className,
  wrapperClassName,
  ref,
  'aria-describedby': describedBy,
  ...props
}: CheckboxProps) {
  const field = useField({ id, prefix: 'checkbox', helper, error, describedBy });
  const inner = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (inner.current) inner.current.indeterminate = indeterminate;
  }, [indeterminate]);

  function setRefs(node: HTMLInputElement | null) {
    inner.current = node;
    if (typeof ref === 'function') ref(node);
    else if (ref) ref.current = node;
  }

  return (
    <div className={cn('flex flex-col gap-1', wrapperClassName)}>
      <label
        htmlFor={field.controlId}
        className={cn(
          'inline-flex min-h-6 cursor-pointer items-center gap-2 text-base text-text-primary pointer-coarse:min-h-11',
          'has-disabled:cursor-not-allowed has-disabled:text-text-muted',
        )}
      >
        <span className="relative inline-flex size-4 shrink-0">
          <input
            ref={setRefs}
            id={field.controlId}
            type="checkbox"
            aria-invalid={field.invalid || undefined}
            aria-describedby={field.describedBy}
            className={cn(
              'peer size-4 cursor-pointer ease-state appearance-none rounded-sm border border-border-strong bg-surface',
              'checked:border-accent checked:bg-accent indeterminate:border-accent indeterminate:bg-accent',
              'disabled:cursor-not-allowed disabled:opacity-50',
              'aria-invalid:border-danger',
              className,
            )}
            {...props}
          />
          <svg
            aria-hidden="true"
            viewBox="0 0 16 16"
            className="pointer-events-none absolute inset-0 size-4 scale-50 text-on-accent opacity-0 transition-[scale,opacity] duration-(--motion-duration-press) ease-out peer-checked:scale-100 peer-checked:opacity-100 peer-indeterminate:opacity-0"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
          >
            <path d="m4 8.5 2.5 2.5L12 5.5" />
          </svg>
          <svg
            aria-hidden="true"
            viewBox="0 0 16 16"
            className="pointer-events-none absolute inset-0 size-4 scale-50 text-on-accent opacity-0 transition-[scale,opacity] duration-(--motion-duration-press) ease-out peer-indeterminate:scale-100 peer-indeterminate:opacity-100"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
          >
            <path d="M4.5 8h7" />
          </svg>
        </span>
        <span className={hideLabel ? 'sr-only' : undefined}>{label}</span>
      </label>
      <FieldHint id={field.hintId} invalid={field.invalid}>
        {field.hint}
      </FieldHint>
    </div>
  );
}
