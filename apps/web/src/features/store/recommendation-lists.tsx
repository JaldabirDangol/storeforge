/** The suggestion lists of one page. Loaded on their own, after the page they are on. */
import type {
  RecommendationPlacement,
  RecommendationSection,
  Recommendations,
} from '@storeforge/contracts';
import { Skeleton } from '@storeforge/ui';
import { useEffect, useRef, useState, type MouseEvent } from 'react';
import { flush, track } from './activity';
import { ListingCard } from './listing-card';
import { SuggestionsChoice } from './suggestions-choice';

/** How long the lists wait for what was just done to be saved. */
const PATIENCE_MS = 1000;

async function load(
  placement: RecommendationPlacement,
  products: readonly string[],
): Promise<Recommendations | null> {
  await Promise.race([flush(), new Promise((r) => setTimeout(r, PATIENCE_MS))]);
  const query = new URLSearchParams({ placement });
  for (const slug of products.slice(0, 20)) query.append('product', slug);
  try {
    const res = await fetch(`/api/v1/store/recommendations?${query}`);
    return res.ok ? ((await res.json()) as Recommendations) : null;
  } catch {
    // The page is complete without suggestions.
    return null;
  }
}

function List({
  section: { strategy, title, products },
  placement,
}: {
  section: RecommendationSection;
  placement: RecommendationPlacement;
}) {
  const box = useRef<HTMLElement>(null);
  const id = `suggested-${strategy}`;
  const slugs = products.map((p) => p.slug).join(' ');

  // Counted as shown once half of it has been on screen.
  useEffect(() => {
    if (!box.current || !('IntersectionObserver' in window)) return;
    const observer = new IntersectionObserver(
      (entries) => {
        if (!entries.some((e) => e.isIntersecting)) return;
        observer.disconnect();
        track({ type: 'recommendation_view', placement, strategy, products: slugs.split(' ') });
      },
      { threshold: 0.5 },
    );
    observer.observe(box.current);
    return () => observer.disconnect();
  }, [placement, strategy, slugs]);

  /** Opening the product, or putting it in the bag from here. */
  function onClick(event: MouseEvent, slug: string) {
    const target = (event.target as Element).closest('a, button');
    if (!target || (target.tagName === 'BUTTON' && !/^Add /.test(target.ariaLabel ?? ''))) return;
    track({ type: 'recommendation_click', placement, strategy, product: slug });
  }

  return (
    <section ref={box} aria-labelledby={id} className="flex flex-col gap-lg">
      <h2 id={id} className="font-headline text-headline-lg text-light-on-surface">
        {title}
      </h2>
      {/* One row to swipe on phones, so several lists do not bury the footer. */}
      <ul className="store-row">
        {products.map((card) => (
          // The card's own links and buttons do the work; this only listens.
          <li key={card.slug} onClickCapture={(e) => onClick(e, card.slug)}>
            <ListingCard card={card} eager={false} picture="aspect-[5/4]" />
          </li>
        ))}
      </ul>
    </section>
  );
}

export default function RecommendationLists({
  placement,
  products,
  onSettled,
}: {
  placement: RecommendationPlacement;
  products: readonly string[];
  /** The lists are there, or there are none. */
  onSettled: () => void;
}) {
  const [answer, setAnswer] = useState<Recommendations | null>();
  const [asked, setAsked] = useState(0);
  const about = products.join(' ');

  useEffect(() => {
    let stale = false;
    // What is on screen stays until the next answer.
    void load(placement, about ? about.split(' ') : []).then((a) => {
      if (stale) return;
      setAnswer(a);
      onSettled();
    });
    return () => {
      stale = true;
    };
  }, [placement, about, asked, onSettled]);

  if (answer === undefined) {
    return (
      <div role="status" className="store-late flex flex-col gap-lg">
        <span className="sr-only">Loading suggestions…</span>
        <Skeleton className="h-9 w-64" />
        <div className="store-row">
          {[1, 2, 3, 4].map((n) => (
            <Skeleton key={n} className="h-80" />
          ))}
        </div>
      </div>
    );
  }
  return (
    <div className="store-lists animate-enter">
      {answer?.sections.map((section) => (
        <List key={section.strategy} section={section} placement={placement} />
      ))}
      {placement === 'home' ? <SuggestionsChoice onChanged={() => setAsked((n) => n + 1)} /> : null}
    </div>
  );
}
