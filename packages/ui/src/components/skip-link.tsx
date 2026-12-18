import { cn } from '../lib/cn.js';

/** First focusable element on every page: hidden until focused. */
export function SkipLink({ href = '#main', className }: { href?: string; className?: string }) {
  return (
    <a
      href={href}
      className={cn(
        'fixed top-2 left-2 z-50 -translate-y-20 rounded-md border border-border bg-surface-raised px-3 py-2 font-medium text-text-primary shadow-popover',
        'focus-visible:translate-y-0',
        className,
      )}
    >
      Skip to main content
    </a>
  );
}
