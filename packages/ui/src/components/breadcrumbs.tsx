import type { ReactNode } from 'react';
import { cn } from '../lib/cn.js';
import { ChevronLeftIcon } from './icons.js';

export interface BreadcrumbItem {
  label: string;
  /** Rendered link for ancestors; the current page has none. */
  link?: ReactNode;
}

/**
 * "Orders / #1042". Ancestors are links (pass the router's <Link> as `link`);
 * on phones only the parent shows, as a back link.
 */
export function Breadcrumbs({
  items,
  className,
}: {
  items: readonly BreadcrumbItem[];
  className?: string;
}) {
  const parent = items.length > 1 ? items[items.length - 2] : undefined;
  return (
    <nav aria-label="Breadcrumb" className={cn('text-sm text-text-secondary', className)}>
      <ol className="hidden flex-wrap items-center gap-1.5 sm:flex">
        {items.map((item, index) => {
          const last = index === items.length - 1;
          return (
            <li key={`${item.label}-${index}`} className="flex min-w-0 items-center gap-1.5">
              {last ? (
                <span aria-current="page" className="truncate text-text-primary">
                  {item.label}
                </span>
              ) : (
                <>
                  <span className="truncate [&_a]:text-text-secondary [&_a:hover]:text-text-primary">
                    {item.link ?? item.label}
                  </span>
                  <span aria-hidden="true" className="text-text-muted">
                    /
                  </span>
                </>
              )}
            </li>
          );
        })}
      </ol>
      {parent ? (
        <p className="flex items-center gap-1 sm:hidden [&_a]:text-text-secondary">
          <ChevronLeftIcon />
          {parent.link ?? parent.label}
        </p>
      ) : null}
    </nav>
  );
}
