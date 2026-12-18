import type { ButtonHTMLAttributes, ReactNode, Ref } from 'react';
import { cn } from '../lib/cn.js';
import { buttonVariants } from './button.js';
import { Spinner } from './spinner.js';

export interface IconButtonProps extends Omit<
  ButtonHTMLAttributes<HTMLButtonElement>,
  'aria-label'
> {
  /** Required: an icon alone has no name. */
  label: string;
  /** The icon (aria-hidden). */
  children: ReactNode;
  variant?: 'quiet' | 'secondary';
  /** sm: 32 px (40 on touch), lg: 44 px (storefront). */
  size?: 'sm' | 'lg';
  loading?: boolean;
  ref?: Ref<HTMLButtonElement>;
}

/** Square icon-only button. In the dashboard, wrap it in a Tooltip that repeats the label. */
export function IconButton({
  label,
  children,
  variant = 'quiet',
  size = 'sm',
  loading = false,
  disabled,
  className,
  type = 'button',
  ...props
}: IconButtonProps) {
  return (
    <button
      type={type}
      aria-label={label}
      aria-busy={loading || undefined}
      disabled={disabled || loading}
      className={cn(
        buttonVariants({ variant }),
        'px-0',
        size === 'sm'
          ? 'size-8 pointer-coarse:size-10'
          : 'size-11 [&_svg:not([data-slot=spinner])]:size-5',
        className,
      )}
      {...props}
    >
      {loading ? <Spinner /> : children}
    </button>
  );
}
