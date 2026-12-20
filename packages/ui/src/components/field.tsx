import { useId, type ReactNode } from 'react';
import { cn } from '../lib/cn.js';

/** True when an error prop holds something to show. */
export function hasContent(node: ReactNode): boolean {
  return node !== undefined && node !== null && node !== false && node !== '';
}

export interface FieldIds {
  /** id for the control; the label points at it. */
  controlId: string;
  /** id of the helper or error text, when one is shown. */
  hintId: string;
  invalid: boolean;
  /** The hint to show: the error when there is one, otherwise the helper. */
  hint: ReactNode;
  /** Value for the control's aria-describedby (undefined when empty). */
  describedBy: string | undefined;
}

/** Wires a label, a control and its helper or error text together. */
export function useField({
  id,
  prefix,
  helper,
  error,
  describedBy,
}: {
  id?: string | undefined;
  prefix: string;
  helper?: ReactNode;
  error?: ReactNode;
  describedBy?: string | undefined;
}): FieldIds {
  const autoId = useId();
  const controlId = id ?? `${prefix}-${autoId}`;
  const hintId = `${controlId}-hint`;
  const invalid = hasContent(error);
  const hint = invalid ? error : helper;
  const ids = [describedBy, hasContent(hint) ? hintId : undefined].filter(Boolean).join(' ');
  return { controlId, hintId, invalid, hint, describedBy: ids || undefined };
}

export interface FieldLabelProps {
  htmlFor?: string;
  children: ReactNode;
  /** Adds an asterisk for sighted users and the word "required" for screen readers. */
  required?: boolean | undefined;
  className?: string;
  /** Render as <legend> inside a fieldset (radio groups). */
  as?: 'label' | 'legend' | 'span';
  id?: string;
}

/** Visible label above a control. Placeholders are never labels. */
export function FieldLabel({
  htmlFor,
  children,
  required,
  className,
  as = 'label',
  id,
}: FieldLabelProps) {
  const Tag = as;
  return (
    <Tag
      {...(as === 'label' ? { htmlFor } : {})}
      id={id}
      className={cn('text-base font-medium text-text-primary', className)}
    >
      {children}
      {required ? (
        <>
          <span aria-hidden="true" className="ml-0.5 text-danger">
            *
          </span>
          <span className="sr-only"> (required)</span>
        </>
      ) : null}
    </Tag>
  );
}

/** Helper or error text below a control. Errors are announced politely. */
export function FieldHint({
  id,
  invalid,
  children,
}: {
  id: string;
  invalid: boolean;
  children: ReactNode;
}) {
  if (!hasContent(children)) return null;
  return (
    <p
      id={id}
      className={cn('text-sm', invalid ? 'animate-enter text-danger' : 'text-text-secondary')}
      data-slot={invalid ? 'error' : 'helper'}
    >
      {children}
    </p>
  );
}

/**
 * Shared outline for text-like controls (input, textarea, select): 40 px and
 * 16 px text on phones, 32 px and 14 px from 640 px.
 */
export const controlClass = cn(
  'w-full rounded-md border border-border-strong bg-surface ease-state text-md text-text-primary sm:text-base',
  'placeholder:text-text-muted hover:border-text-muted',
  'focus-visible:border-accent focus-visible:outline-2 focus-visible:outline-offset-0 focus-visible:outline-accent',
  'disabled:cursor-not-allowed disabled:bg-surface-sunken disabled:text-text-muted',
  '[&[readonly]]:bg-surface-sunken',
  'aria-invalid:border-danger aria-invalid:focus-visible:outline-danger user-invalid:border-danger',
);
