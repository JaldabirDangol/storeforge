import type { HTMLAttributes } from 'react';
import { cn } from '../lib/cn.js';

/**
 * Placeholder shaped like the content it stands for. Hidden from screen
 * readers: the region being loaded carries aria-busy instead.
 */
export function Skeleton({ className, ...props }: HTMLAttributes<HTMLDivElement>) {
  return (
    <div
      aria-hidden="true"
      data-slot="skeleton"
      className={cn(
        'h-4 rounded-sm bg-skeleton animate-pulse motion-reduce:animate-none',
        className,
      )}
      {...props}
    />
  );
}
