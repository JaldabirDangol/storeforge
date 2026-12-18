import { useId, useState, type ReactNode } from 'react';
import { cn } from '../lib/cn.js';

export interface SwitchProps {
  /** Says what the switch turns on, e.g. "Cash on delivery". */
  label: ReactNode;
  description?: ReactNode;
  checked?: boolean;
  defaultChecked?: boolean;
  onCheckedChange?: (checked: boolean) => void;
  disabled?: boolean;
  /** The change is being saved: the switch is busy and ignores clicks. */
  saving?: boolean;
  className?: string;
}

/** On/off setting that applies immediately. `role="switch"` on a button. */
export function Switch({
  label,
  description,
  checked,
  defaultChecked = false,
  onCheckedChange,
  disabled = false,
  saving = false,
  className,
}: SwitchProps) {
  const id = useId();
  const [internal, setInternal] = useState(defaultChecked);
  const on = checked ?? internal;

  function toggle() {
    if (checked === undefined) setInternal(!on);
    onCheckedChange?.(!on);
  }

  return (
    <div className={cn('flex items-start justify-between gap-4', className)}>
      <div className="flex min-w-0 flex-col">
        <label htmlFor={id} className="text-base font-medium text-text-primary">
          {label}
        </label>
        {description ? (
          <p id={`${id}-desc`} className="text-sm text-text-secondary">
            {description}
          </p>
        ) : null}
      </div>
      <button
        id={id}
        type="button"
        role="switch"
        aria-checked={on}
        aria-busy={saving || undefined}
        aria-describedby={description ? `${id}-desc` : undefined}
        disabled={disabled || saving}
        onClick={toggle}
        className={cn(
          'relative inline-flex h-5 w-9 shrink-0 items-center rounded-full border border-transparent transition-colors duration-150 ease-out',
          'disabled:cursor-not-allowed disabled:opacity-50 aria-busy:cursor-progress',
          'after:absolute after:-inset-2 after:content-[""]',
          on ? 'bg-accent' : 'bg-border-strong',
        )}
      >
        <span
          aria-hidden="true"
          className={cn(
            'size-4 rounded-full bg-surface transition-transform duration-150 ease-out',
            on ? 'translate-x-4' : 'translate-x-0.5',
          )}
        />
      </button>
    </div>
  );
}
