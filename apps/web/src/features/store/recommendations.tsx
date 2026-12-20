import type { RecommendationPlacement } from '@storeforge/contracts';
import {
  Component,
  Suspense,
  lazy,
  useCallback,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from 'react';

const Lists = lazy(() => import('./recommendation-lists'));

/** Suggestions are an extra: if they break, the page goes on without them. */
class Optional extends Component<
  { children: ReactNode; onBroken: () => void },
  { broken: boolean }
> {
  override state = { broken: false };
  static getDerivedStateFromError() {
    return { broken: true };
  }
  override componentDidCatch() {
    this.props.onBroken();
  }
  override render() {
    return this.state.broken ? null : this.props.children;
  }
}

/**
 * Where suggestions go on a page. Their code and data are fetched only when the shopper gets
 * near, so the page itself costs nothing more.
 */
export function Recommended({
  placement,
  products = [],
  ready = true,
}: {
  placement: RecommendationPlacement;
  /** Slugs of the products the page is about. */
  products?: readonly string[];
  /** False while the page does not know its products yet. */
  ready?: boolean;
}) {
  const box = useRef<HTMLDivElement>(null);
  const [near, setNear] = useState(false);
  const [settled, setSettled] = useState(false);
  const onSettled = useCallback(() => setSettled(true), []);

  useEffect(() => {
    if (near || !box.current) return;
    if (!('IntersectionObserver' in window)) return setNear(true);
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) setNear(true);
      },
      { rootMargin: '1200px' },
    );
    observer.observe(box.current);
    return () => observer.disconnect();
  }, [near]);

  return (
    <div
      ref={box}
      className={`stitch store-suggested font-body text-light-on-surface ${settled ? '' : 'is-coming'}`}
    >
      {near && ready ? (
        <Optional onBroken={onSettled}>
          <Suspense>
            <Lists placement={placement} products={products} onSettled={onSettled} />
          </Suspense>
        </Optional>
      ) : null}
    </div>
  );
}
