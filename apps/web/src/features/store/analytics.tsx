/**
 * Google Analytics and Meta Pixel, only for a store that set them up and only after the shopper
 * agrees. The snippets are the ones the providers document, as bundled code so no inline script
 * is needed. An order or ticket page's address holds its access token, so a document that has
 * shown one never loads them.
 */
import { useLocation } from '@tanstack/react-router';
import { useEffect, useState } from 'react';
import type { Analytics as Ids } from '../../server/storefront';

const KEY = 'sf-analytics';
const OPEN = 'sf:cookie-settings';
type Choice = 'granted' | 'denied';

let loaded = false;
let blocked = false;

/** True once a third-party script runs in this document. */
export const analyticsLoaded = () => loaded;
export const openCookieSettings = () => window.dispatchEvent(new Event(OPEN));

/** For tests. */
export const resetAnalytics = () => {
  loaded = false;
  blocked = false;
};

function addScript(src: string) {
  const script = document.createElement('script');
  script.async = true;
  script.src = src;
  document.head.appendChild(script);
}

type Queue = ((...args: unknown[]) => void) & Record<string, unknown>;

function load({ gaMeasurementId, metaPixelId }: Ids) {
  loaded = true;
  const w = window as unknown as { dataLayer?: unknown[]; fbq?: Queue; _fbq?: Queue };
  if (gaMeasurementId) {
    const layer = (w.dataLayer ??= []);
    // gtag.js reads the `arguments` object itself, not an array.
    const gtag: (...args: unknown[]) => void = function () {
      // eslint-disable-next-line prefer-rest-params
      layer.push(arguments);
    };
    gtag('js', new Date());
    gtag('config', gaMeasurementId);
    addScript(`https://www.googletagmanager.com/gtag/js?id=${encodeURIComponent(gaMeasurementId)}`);
  }
  if (metaPixelId && !w.fbq) {
    const fbq = function (...args: unknown[]) {
      const call = fbq.callMethod as ((...a: unknown[]) => void) | undefined;
      if (call) call.apply(fbq, args);
      else (fbq.queue as unknown[]).push(args);
    } as Queue;
    w.fbq = fbq;
    w._fbq ??= fbq;
    Object.assign(fbq, { push: fbq, loaded: true, version: '2.0', queue: [] });
    addScript('https://connect.facebook.net/en_US/fbevents.js');
    fbq('init', metaPixelId);
    fbq('track', 'PageView');
  }
}

function saved(): Choice | null {
  try {
    const value = localStorage.getItem(KEY);
    return value === 'granted' || value === 'denied' ? value : null;
  } catch {
    return null;
  }
}

/** Global Privacy Control is already an answer: no. */
const optedOut = () =>
  (navigator as { globalPrivacyControl?: boolean }).globalPrivacyControl === true;

export function Analytics({ analytics }: { analytics: Ids | undefined }) {
  const path = useLocation({ select: (l) => l.pathname });
  const secret = path.startsWith('/orders/') || path.startsWith('/support/tickets/');
  const configured = Boolean(analytics?.gaMeasurementId || analytics?.metaPixelId);
  // Unknown until the browser has been asked, so the server renders nothing.
  const [choice, setChoice] = useState<Choice | null | undefined>(undefined);
  const [asking, setAsking] = useState(false);

  useEffect(() => {
    setChoice(optedOut() ? 'denied' : saved());
    const reopen = () => setAsking(true);
    window.addEventListener(OPEN, reopen);
    return () => window.removeEventListener(OPEN, reopen);
  }, []);

  useEffect(() => {
    if (secret) blocked = true;
    else if (configured && choice === 'granted' && !blocked && !loaded) load(analytics!);
  }, [analytics, choice, configured, secret]);

  if (!configured || secret || choice === undefined || (choice !== null && !asking)) return null;

  function answer(next: Choice) {
    try {
      localStorage.setItem(KEY, next);
    } catch {
      // Private mode: the answer lasts as long as this page.
    }
    setChoice(next);
    setAsking(false);
    // A script that already runs can only be stopped by leaving the document.
    if (next === 'denied' && loaded) window.location.reload();
  }

  const button =
    'min-h-11 px-4 rounded-md border border-border cursor-pointer text-text-primary bg-surface';
  return (
    <section
      aria-label="Cookie consent"
      className="fixed inset-x-0 bottom-0 z-50 border-t border-border bg-surface px-4 py-3 text-md text-text-primary"
    >
      <div className="mx-auto flex max-w-340 flex-wrap items-center gap-3">
        <p className="min-w-60 flex-1">
          May we use analytics and advertising cookies from{' '}
          {[analytics!.gaMeasurementId && 'Google', analytics!.metaPixelId && 'Meta']
            .filter(Boolean)
            .join(' and ')}
          ? The shop works the same either way.
        </p>
        {/* Equal weight: saying no is as easy as saying yes. */}
        <button type="button" className={button} onClick={() => answer('denied')}>
          Decline
        </button>
        <button type="button" className={button} onClick={() => answer('granted')}>
          Accept
        </button>
      </div>
    </section>
  );
}
