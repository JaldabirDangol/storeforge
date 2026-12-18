import { cva, type VariantProps } from 'class-variance-authority';
import type { HTMLAttributes, ReactNode } from 'react';
import { cn } from '../lib/cn.js';

export const badgeVariants = cva(
  'inline-flex h-[22px] items-center gap-1.5 whitespace-nowrap rounded-full px-2 text-xs font-medium tabular-nums',
  {
    variants: {
      tone: {
        neutral: 'bg-neutral-subtle text-text-secondary',
        accent: 'bg-accent-subtle text-accent',
        success: 'bg-success-subtle text-success',
        warning: 'bg-warning-subtle text-warning',
        danger: 'bg-danger-subtle text-danger',
        info: 'bg-info-subtle text-info',
      },
    },
    defaultVariants: { tone: 'neutral' },
  },
);

export interface BadgeProps
  extends Omit<HTMLAttributes<HTMLSpanElement>, 'children'>, VariantProps<typeof badgeVariants> {
  /**
   * The status word, e.g. "Paid" or "COD pending". Required: status is never
   * shown by color alone.
   */
  children: ReactNode;
}

export function Badge({ className, tone, children, ...props }: BadgeProps) {
  if (children === null || children === undefined || children === '' || children === false) {
    throw new Error('Badge needs a status word: status is never shown by color alone.');
  }
  return (
    <span
      className={cn(badgeVariants({ tone }), className)}
      data-tone={tone ?? 'neutral'}
      {...props}
    >
      <span aria-hidden="true" className="size-1.5 rounded-full bg-current" />
      {children}
    </span>
  );
}
