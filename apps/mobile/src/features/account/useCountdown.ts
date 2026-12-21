import { useCallback, useEffect, useRef, useState } from 'react';

/**
 * Seconds left before something may be done again (resending a code). `start(60)` begins a new
 * wait; it counts against the clock, so a paused JS thread does not stretch it.
 */
export function useCountdown(): { seconds: number; start: (seconds: number) => void } {
  const [seconds, setSeconds] = useState(0);
  const endsAt = useRef(0);
  const timer = useRef<ReturnType<typeof setInterval> | null>(null);

  const stop = useCallback(() => {
    if (timer.current) clearInterval(timer.current);
    timer.current = null;
  }, []);

  const start = useCallback(
    (wait: number) => {
      stop();
      endsAt.current = Date.now() + wait * 1000;
      setSeconds(Math.max(0, Math.ceil(wait)));
      timer.current = setInterval(() => {
        const left = Math.max(0, Math.ceil((endsAt.current - Date.now()) / 1000));
        setSeconds(left);
        if (left === 0) stop();
      }, 1000);
    },
    [stop],
  );

  useEffect(() => stop, [stop]);
  return { seconds, start };
}

/** `0:45` for a countdown label. */
export function clock(seconds: number): string {
  const m = Math.floor(seconds / 60);
  const s = seconds % 60;
  return `${m}:${String(s).padStart(2, '0')}`;
}
