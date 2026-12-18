import { cn } from '../lib/cn.js';

/** First letters of the first and last word: "Pratima Shrestha" -> "PS". */
export function initials(name: string): string {
  const words = name.trim().split(/\s+/).filter(Boolean);
  const first = words[0]?.charAt(0) ?? '';
  const last = words.length > 1 ? (words[words.length - 1]?.charAt(0) ?? '') : '';
  return (first + last).toUpperCase() || '?';
}

export interface AvatarProps {
  name: string;
  /** Profile image; falls back to initials. Staff and customers only, no stock photos. */
  src?: string | null;
  /** Decorative when the name is shown next to it (the default). */
  decorative?: boolean;
  size?: 'sm' | 'md';
  className?: string;
}

export function Avatar({ name, src, decorative = true, size = 'md', className }: AvatarProps) {
  const label = decorative ? undefined : name;
  return (
    <span
      role={decorative ? undefined : 'img'}
      aria-label={label}
      aria-hidden={decorative || undefined}
      className={cn(
        'inline-flex shrink-0 items-center justify-center overflow-hidden rounded-full border border-border bg-neutral-subtle font-semibold text-text-secondary',
        size === 'sm' ? 'size-6 text-xs' : 'size-7 text-xs',
        className,
      )}
    >
      {src ? <img src={src} alt="" className="size-full object-cover" /> : initials(name)}
    </span>
  );
}
