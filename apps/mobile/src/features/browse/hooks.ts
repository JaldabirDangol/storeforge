/** Small hooks shared by the discovery and product screens. */
import { router } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import { describeError, useToast } from '@/ui';
import { useToggleWishlist, useWishlist } from '@/data';

/** `value`, once it has stopped changing for `ms`. */
export function useDebounced<T>(value: T, ms: number): T {
  const [settled, setSettled] = useState(value);
  useEffect(() => {
    const timer = setTimeout(() => setSettled(value), ms);
    return () => clearTimeout(timer);
  }, [value, ms]);
  return settled;
}

export const openProduct = (slug: string) =>
  router.push({ pathname: '/product/[slug]', params: { slug } });

export const openCategory = (slug: string, kind?: 'collection') =>
  router.push({
    pathname: '/category/[slug]',
    params: kind ? { slug, kind } : { slug },
  });

/**
 * The heart on product cards: the saved state from `useWishlist`, the toggle from
 * `useToggleWishlist`, and a toast when the server refuses.
 */
export function useCardWishlist() {
  const { has } = useWishlist();
  const { toggle } = useToggleWishlist();
  const toast = useToast();
  const [busy, setBusy] = useState<ReadonlySet<string>>(new Set());

  const onToggle = useCallback(
    (slug: string) => {
      setBusy((s) => new Set(s).add(slug));
      toggle(slug)
        .catch((error: unknown) => {
          toast.show({ message: describeError(error).title, tone: 'danger' });
        })
        .finally(() =>
          setBusy((s) => {
            const next = new Set(s);
            next.delete(slug);
            return next;
          }),
        );
    },
    [toggle, toast],
  );

  return useCallback(
    (slug: string) => ({
      saved: has(slug),
      busy: busy.has(slug),
      onToggle: () => onToggle(slug),
    }),
    [has, busy, onToggle],
  );
}
