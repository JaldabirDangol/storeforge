import type { ReactNode } from 'react';
import { cn } from '../lib/cn.js';

export interface PageHeaderProps {
  /** The page's one <h1>. */
  title: ReactNode;
  description?: ReactNode;
  /** Breadcrumbs above the title on detail and settings sub-pages. */
  breadcrumbs?: ReactNode;
  /** Actions on the right; at most one primary. Wraps under the title on phones. */
  actions?: ReactNode;
  className?: string;
}

export function PageHeader({
  title,
  description,
  breadcrumbs,
  actions,
  className,
}: PageHeaderProps) {
  return (
    <div className={cn('mb-5 flex flex-col gap-2', className)}>
      {breadcrumbs}
      <div className="flex flex-wrap items-end gap-3">
        <div className="flex min-w-0 flex-[1_1_100%] flex-col gap-0.5 sm:flex-1">
          <h1 tabIndex={-1} className="text-xl font-semibold outline-none">
            {title}
          </h1>
          {description ? <p className="text-sm text-text-secondary">{description}</p> : null}
        </div>
        {actions ? <div className="flex items-center gap-2">{actions}</div> : null}
      </div>
    </div>
  );
}
