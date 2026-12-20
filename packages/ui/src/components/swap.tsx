import { useState, type ReactNode } from 'react';
import { cn } from '../lib/cn.js';

export interface SwapProps {
  /** What is shown, as a comparable value: the amount, the count, the name of the state. */
  value: string | number | boolean | null | undefined;
  children: ReactNode;
  className?: string;
}

/**
 * Text that fades in when its value changes (a total, a price, a count, a button label). The
 * first value is never animated, so a server-rendered page does not fade in as it loads.
 */
export function Swap({ value, children, className }: SwapProps) {
  const [shown, setShown] = useState({ value, changes: 0 });
  if (shown.value !== value) setShown({ value, changes: shown.changes + 1 });
  return (
    <span
      key={shown.changes}
      className={cn('inline-block', shown.changes > 0 && 'animate-enter', className)}
    >
      {children}
    </span>
  );
}
