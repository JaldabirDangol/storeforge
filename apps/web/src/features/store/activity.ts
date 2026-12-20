/**
 * Tells the api what the shopper does, for their suggestions. Events wait a moment and go
 * together, off the main path: nothing waits for them, and one that is lost is only lost.
 */
import type { ActivityBatch, ActivityEvent, ActivityState } from '@storeforge/contracts';

type WithoutId<T> = T extends unknown ? Omit<T, 'id'> : never;

const WAIT_MS = 1500;
const MAX = 20;
const SESSION_KEY = 'storeforge.session';

let queue: ActivityEvent[] = [];
let timer: ReturnType<typeof setTimeout> | undefined;
/** One batch after the other: the first answer sets the cookie the next ones belong to. */
let sending: Promise<void> = Promise.resolve();
let listening = false;
let visit: string | undefined;

/** The browser asks every site not to track. The api checks this too; here it saves the request. */
function unwanted(): boolean {
  const n = navigator as Navigator & { globalPrivacyControl?: boolean };
  return n.globalPrivacyControl === true || n.doNotTrack === '1';
}

/** One visit of this tab. */
function session(): string {
  if (visit) return visit;
  try {
    visit = sessionStorage.getItem(SESSION_KEY) ?? undefined;
    if (!visit) sessionStorage.setItem(SESSION_KEY, (visit = crypto.randomUUID()));
  } catch {
    // Storage can be blocked; the visit then ends with the page.
    visit ??= crypto.randomUUID();
  }
  return visit;
}

async function post(events: ActivityEvent[]): Promise<void> {
  const batch: ActivityBatch = { sessionId: session(), events };
  try {
    await fetch('/api/v1/store/activity', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(batch),
      // Lets the last one finish when the page is closed.
      keepalive: true,
    });
  } catch {
    // Offline or blocked: shopping goes on.
  }
}

export function track(event: WithoutId<ActivityEvent>): void {
  // `randomUUID` is missing on plain http, where the cookie could not be set either.
  if (typeof window === 'undefined' || unwanted() || !crypto.randomUUID) return;
  if (!listening) {
    listening = true;
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState !== 'hidden' || queue.length === 0) return;
      clearTimeout(timer);
      timer = undefined;
      // The page may not live to see an earlier answer.
      void post(queue.splice(0, MAX));
    });
  }
  queue.push({ ...event, id: crypto.randomUUID() } as ActivityEvent);
  if (queue.length >= MAX) void flush();
  else timer ??= setTimeout(() => void flush(), WAIT_MS);
}

/** Sends what is waiting. Resolves when everything so far has been answered. */
export function flush(): Promise<void> {
  clearTimeout(timer);
  timer = undefined;
  const events = queue.splice(0, MAX);
  if (events.length > 0) sending = sending.then(() => post(events));
  return sending;
}

export async function fetchActivityState(): Promise<ActivityState | null> {
  try {
    const res = await fetch('/api/v1/store/activity');
    return res.ok ? ((await res.json()) as ActivityState) : null;
  } catch {
    return null;
  }
}

/** Turning suggestions off also forgets what was kept. */
export async function setPersonalised(personalised: boolean): Promise<boolean> {
  if (!personalised) queue = [];
  await sending;
  try {
    const res = await fetch('/api/v1/store/activity', {
      method: 'PUT',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ personalised }),
    });
    return res.ok;
  } catch {
    return false;
  }
}
