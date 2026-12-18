import { cva, type VariantProps } from 'class-variance-authority';
import type { ButtonHTMLAttributes, Ref } from 'react';
import { cn } from '../lib/cn.js';
import { Spinner } from './spinner.js';

export const buttonVariants = cva(
  [
    'inline-flex shrink-0 select-none items-center justify-center gap-1.5 whitespace-nowrap',
    'rounded-md border font-sans font-medium',
    'transition-transform duration-150 ease-out active:scale-[0.98] motion-reduce:active:scale-100',
    'disabled:pointer-events-none disabled:opacity-50',
    'aria-busy:cursor-progress',
    '[&_svg:not([data-slot=spinner])]:size-4 [&_svg]:shrink-0',
  ],
  {
    variants: {
      variant: {
        /** Accent fill. One per view. */
        primary:
          'border-accent bg-accent text-on-accent hover:border-accent-hover hover:bg-accent-hover',
        /** Outline. */
        secondary: 'border-border-strong bg-surface text-text-primary hover:bg-surface-sunken',
        /** Text only. */
        quiet:
          'border-transparent bg-transparent text-text-secondary hover:bg-surface-sunken hover:text-text-primary',
        /** Danger fill. Always behind a confirm or undo. */
        destructive:
          'border-danger bg-danger text-on-danger hover:border-danger-hover hover:bg-danger-hover',
      },
      size: {
        /** 32 px on desktop, 40 px on touch screens. */
        md: 'h-8 px-3 text-base pointer-coarse:h-10',
        /** 40 px everywhere: storefront actions. */
        lg: 'h-10 px-4 text-md',
      },
    },
    defaultVariants: { variant: 'secondary', size: 'md' },
  },
);

export interface ButtonProps
  extends ButtonHTMLAttributes<HTMLButtonElement>, VariantProps<typeof buttonVariants> {
  /** Shows a spinner next to the label and blocks clicks. The label stays. */
  loading?: boolean;
  ref?: Ref<HTMLButtonElement>;
}

export function Button({
  className,
  variant,
  size,
  loading = false,
  disabled,
  type = 'button',
  children,
  ...props
}: ButtonProps) {
  return (
    <button
      type={type}
      className={cn(buttonVariants({ variant, size }), className)}
      disabled={disabled || loading}
      aria-busy={loading || undefined}
      data-variant={variant ?? 'secondary'}
      {...props}
    >
      {loading ? <Spinner /> : null}
      {children}
    </button>
  );
}
