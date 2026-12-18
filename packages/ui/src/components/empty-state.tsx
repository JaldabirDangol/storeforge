import type { ReactNode } from 'react';
import { cn } from '../lib/cn.js';

export interface EmptyStateProps {
  title: string;
  /** Says what is missing or what will appear here, and what to do next. */
  children: ReactNode;
  /** The next action, usually one button. */
  action?: ReactNode;
  /** Heading level that fits the page outline. Default 2. */
  headingLevel?: 2 | 3;
  className?: string;
}

/** Empty state: names what is missing and offers the next step. No illustrations. */
export function EmptyState({
  title,
  children,
  action,
  headingLevel = 2,
  className,
}: EmptyStateProps) {
  const Heading = headingLevel === 3 ? 'h3' : 'h2';
  return (
    <section
      aria-label={title}
      className={cn(
        'flex flex-col items-start gap-2 rounded-lg border border-border bg-surface px-6 py-10',
        className,
      )}
    >
      <Heading className="text-lg font-semibold">{title}</Heading>
      <div className="max-w-[56ch] text-text-secondary">{children}</div>
      {action ? <div className="mt-2">{action}</div> : null}
    </section>
  );
}
