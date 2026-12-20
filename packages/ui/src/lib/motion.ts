import { useLayoutEffect, useRef, type RefObject } from 'react';

/**
 * Plays an element's exit animation (`[data-leaving]` in theme.css), then calls `done`, which
 * removes it. When nothing animates (no CSS, as in tests) `done` runs at once.
 */
export function leave(element: HTMLElement | null, done: () => void): void {
  element?.setAttribute('data-leaving', '');
  afterMotion(element, done);
}

/** Calls `done` when the animations and transitions now running on `element` have ended. */
export function afterMotion(element: HTMLElement | null, done: () => void): void {
  const running = element?.getAnimations?.() ?? [];
  if (running.length === 0) done();
  else void Promise.allSettled(running.map((a) => a.finished)).then(done);
}

/**
 * Put the ref on a list: when items are added or removed, the others glide to their new places
 * instead of jumping. Moves are transforms, so nothing is laid out again while they run.
 */
export function useListMotion<T extends HTMLElement>(): RefObject<T | null> {
  const list = useRef<T>(null);
  const places = useRef(new Map<Element, { x: number; y: number }>());

  // On every commit: positions are only known after one.
  useLayoutEffect(() => {
    const before = places.current;
    const now = new Map<Element, { x: number; y: number }>();
    const items = [...(list.current?.children ?? [])] as HTMLElement[];
    for (const item of items) now.set(item, { x: item.offsetLeft, y: item.offsetTop });
    places.current = now;
    // Only when the set of items changed; a resize also moves them, and should not animate.
    if (before.size === 0 || before.size === now.size) return;
    const style = getComputedStyle(document.documentElement);
    if (style.getPropertyValue('--motion-distance').trim() !== '1') return;
    for (const item of items) {
      const from = before.get(item);
      const to = now.get(item)!;
      if (!from || (from.x === to.x && from.y === to.y)) continue;
      item.animate(
        [{ transform: `translate(${from.x - to.x}px, ${from.y - to.y}px)` }, { transform: 'none' }],
        {
          duration: parseFloat(style.getPropertyValue('--motion-duration-menu')) || 200,
          easing: style.getPropertyValue('--motion-ease-out') || 'ease-out',
        },
      );
    }
  });

  return list;
}
