import { useEffect, useRef } from 'react';

/**
 * Says what was just removed and offers it back. It sits in the page rather than in a toast, so
 * it also works inside the bag drawer, and it stays until the shopper does something else.
 */
export function UndoNotice({ name, onUndo }: { name: string; onUndo: (() => void) | null }) {
  const button = useRef<HTMLButtonElement>(null);

  // The button that was pressed has gone; keyboard users continue here, not at the page's top.
  useEffect(() => {
    if (document.activeElement === document.body) button.current?.focus({ preventScroll: true });
  }, [name]);

  return (
    <div className="flex min-h-12 animate-enter items-center justify-between gap-4 rounded-sm bg-surface-sunken px-4 text-base">
      <p role="status" className="min-w-0 py-2">
        {name} was removed.
      </p>
      {onUndo ? (
        <button
          ref={button}
          type="button"
          onClick={onUndo}
          className="press h-11 shrink-0 cursor-pointer px-2 font-medium underline underline-offset-4"
        >
          Undo
        </button>
      ) : null}
    </div>
  );
}
