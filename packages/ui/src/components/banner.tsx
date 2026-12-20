import type { ReactNode } from 'react';
import { cn } from '../lib/cn.js';
import { StatusIcon } from './icons.js';

export type BannerTone = 'info' | 'success' | 'warning' | 'danger';

export interface BannerProps {
  tone?: BannerTone;
  title: ReactNode;
  children?: ReactNode;
  /** One action, e.g. a Retry button. */
  action?: ReactNode;
  /**
   * Announce the banner. Use only when it appears after a user action (a
   * failed submit); banners present on page load are not live regions.
   */
  live?: boolean;
  /** Support reference from a problem-details response, shown in a Details disclosure. */
  requestId?: string;
  className?: string;
}

const toneClass: Record<BannerTone, { box: string; icon: string }> = {
  info: { box: 'bg-info-subtle', icon: 'text-info' },
  success: { box: 'bg-success-subtle', icon: 'text-success' },
  warning: { box: 'bg-warning-subtle', icon: 'text-warning' },
  danger: { box: 'bg-danger-subtle', icon: 'text-danger' },
};

/** Inline banner for problems that need action. Title in the status color, body in text-primary. */
export function Banner({
  tone = 'info',
  title,
  children,
  action,
  live = false,
  requestId,
  className,
}: BannerProps) {
  const role = live ? (tone === 'danger' || tone === 'warning' ? 'alert' : 'status') : undefined;
  return (
    <div
      role={role}
      data-tone={tone}
      className={cn(
        'flex items-start gap-3 rounded-md px-4 py-3',
        toneClass[tone].box,
        live && 'animate-enter',
        className,
      )}
    >
      <StatusIcon tone={tone} className={cn('mt-0.5', toneClass[tone].icon)} />
      <div className="flex min-w-0 flex-1 flex-col gap-1">
        <p className={cn('font-medium', toneClass[tone].icon)}>{title}</p>
        {children ? <div className="text-base text-text-primary">{children}</div> : null}
        {requestId ? (
          <details className="text-sm text-text-secondary">
            <summary className="cursor-pointer">Details</summary>
            <p>
              Reference: <code className="tabular">{requestId}</code>
            </p>
          </details>
        ) : null}
      </div>
      {action ? <div className="shrink-0">{action}</div> : null}
    </div>
  );
}
