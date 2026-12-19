import { Button } from '@storeforge/ui';
import { useState } from 'react';

/** The cursors of the pages visited, so a cursor list can also go back. Starts over on `key`. */
export function useCursorTrail(key: string) {
  const [state, setState] = useState<{ key: string; trail: (string | undefined)[] }>({
    key,
    trail: [undefined],
  });
  const trail = state.key === key ? state.trail : [undefined];
  return {
    cursor: trail[trail.length - 1],
    first: trail.length === 1,
    back: () => setState({ key, trail: trail.slice(0, -1) }),
    next: (cursor: string) => setState({ key, trail: [...trail, cursor] }),
  };
}

export function Pager({
  trail,
  nextCursor,
}: {
  trail: ReturnType<typeof useCursorTrail>;
  nextCursor: string | null | undefined;
}) {
  if (trail.first && !nextCursor) return null;
  return (
    <div className="mt-3 flex justify-end gap-2">
      <Button disabled={trail.first} onClick={trail.back}>
        Previous
      </Button>
      <Button disabled={!nextCursor} onClick={() => trail.next(nextCursor!)}>
        Next
      </Button>
    </div>
  );
}
