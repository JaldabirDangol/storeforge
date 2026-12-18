import type { ReactNode } from 'react';

export interface EmptyStateProps {
  title: string;
  /** Says what happened or what will appear here, and what to do next. */
  children: ReactNode;
  action?: ReactNode;
}

/** Empty state: names what is missing and offers the next step. */
export function EmptyState({ title, children, action }: EmptyStateProps) {
  return (
    <section
      aria-label={title}
      className="flex flex-col items-start gap-2 rounded-lg border border-border bg-surface px-6 py-10"
    >
      <h2 className="text-lg font-semibold">{title}</h2>
      <div className="max-w-[56ch] text-text-secondary">{children}</div>
      {action ? <div className="mt-2">{action}</div> : null}
    </section>
  );
}
