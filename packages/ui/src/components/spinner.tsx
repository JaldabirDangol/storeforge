import type { SVGProps } from 'react';
import { cn } from '../lib/cn.js';

/**
 * A small circular spinner. It fades in after 150 ms so quick actions never
 * flash it, and it inherits the text color.
 */
export function Spinner({ className, ...props }: SVGProps<SVGSVGElement>) {
  return (
    <svg
      viewBox="0 0 16 16"
      fill="none"
      aria-hidden="true"
      data-slot="spinner"
      className={cn('size-4 shrink-0 animate-spinner opacity-0', className)}
      {...props}
    >
      <circle cx="8" cy="8" r="6.25" stroke="currentColor" strokeOpacity="0.25" strokeWidth="1.5" />
      <path
        d="M14.25 8A6.25 6.25 0 0 0 8 1.75"
        stroke="currentColor"
        strokeWidth="1.5"
        strokeLinecap="round"
      />
    </svg>
  );
}
