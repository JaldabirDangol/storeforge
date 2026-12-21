import { useEffect, useRef, useState } from 'react';
import type { SupportApi, Ticket } from './api';

export const STATUS_LABEL: Record<Ticket['status'], string> = {
  open: 'Needs a reply',
  pending: 'Waiting for shopper',
  resolved: 'Resolved',
  closed: 'Closed',
};
export const PRIORITY_LABEL: Record<Ticket['priority'], string> = {
  low: 'Low',
  normal: 'Normal',
  high: 'High',
  urgent: 'Urgent',
};
export const options = (labels: Record<string, string>) =>
  Object.entries(labels).map(([value, label]) => ({ value, label }));

/** Calls `run` every `ms` while the tab is in front. */
export function usePoll(run: () => unknown, ms: number) {
  const latest = useRef(run);
  latest.current = run;
  useEffect(() => {
    const timer = setInterval(() => !document.hidden && void latest.current(), ms);
    return () => clearInterval(timer);
  }, [ms]);
}

const CHOICE = 'storeforge:take-chats';

/**
 * While a support screen is open, tells the api this person takes chats, unless they switched it
 * off. A hidden tab keeps beating: staff are at their desk and see new chats on return.
 */
export function usePresence(api: SupportApi) {
  // Read at once, so that someone who switched it off never sends a beat. The box it feeds is
  // only drawn after the browser has fetched the settings.
  const [on, setOn] = useState(() => globalThis.localStorage?.getItem(CHOICE) !== 'off');
  useEffect(() => {
    if (!on) return;
    void api.online();
    const timer = setInterval(() => void api.online(), 20_000);
    return () => clearInterval(timer);
  }, [api, on]);
  return {
    takingChats: on,
    setTakingChats(next: boolean) {
      globalThis.localStorage?.setItem(CHOICE, next ? 'on' : 'off');
      setOn(next);
      if (!next) void api.offline();
    },
  };
}
