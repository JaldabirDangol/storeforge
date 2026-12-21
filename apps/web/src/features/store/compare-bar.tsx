/** The controls that put products into the comparison, and the way to it. */
import { Link } from '@tanstack/react-router';
import { useState } from 'react';
import { COMPARE_LIMIT, toggleCompare, useCompare } from './compare-client';

const FULL = `You can compare ${COMPARE_LIMIT} products. Remove one first.`;

/** `aria-pressed` button, plus what to say when the list is full. */
function useToggle(slug: string) {
  const list = useCompare();
  const [full, setFull] = useState(false);
  return {
    list,
    selected: list.includes(slug),
    full,
    toggle: () => setFull(!toggleCompare(slug)),
  };
}

export function CompareButton({
  slug,
  title,
  className,
}: {
  slug: string;
  title: string;
  className: string;
}) {
  const { selected, full, toggle } = useToggle(slug);
  return (
    <>
      <button
        type="button"
        aria-pressed={selected}
        aria-label={`Compare ${title}`}
        title={full ? FULL : 'Compare'}
        onClick={toggle}
        className={`${className} ${selected ? 'border-light-primary text-light-secondary' : ''}`}
      >
        <svg
          viewBox="0 0 24 24"
          width="18"
          height="18"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.75"
          aria-hidden="true"
        >
          <path d="M8 4v16M16 4v16M4 8h4M16 16h4" />
        </svg>
      </button>
      <span role="status" className="sr-only">
        {full ? FULL : ''}
      </span>
    </>
  );
}

const LINK = 'font-label text-label-lg text-light-secondary underline underline-offset-4';

export function CompareToggle({ slug }: { slug: string }) {
  const { list, selected, full, toggle } = useToggle(slug);
  return (
    <div className="flex flex-wrap items-center gap-md">
      <button
        type="button"
        aria-pressed={selected}
        onClick={toggle}
        className="press min-h-11 px-lg rounded-sm border border-light-outline-variant hover:border-light-primary font-label text-label-lg cursor-pointer"
      >
        {selected ? 'Remove from comparison' : 'Add to comparison'}
      </button>
      {list.length > 0 ? (
        <Link to="/compare" search={{ p: [...list] }} className={LINK}>
          Compare ({list.length})
        </Link>
      ) : null}
      {full ? (
        <p role="alert" className="font-body text-body-md">
          {FULL}
        </p>
      ) : null}
    </div>
  );
}

/** Stays at the foot of listing pages while something is chosen. */
export function CompareBar() {
  const list = useCompare();
  if (list.length === 0) return null;
  return (
    <aside
      aria-label="Comparison"
      className="sticky bottom-0 z-10 flex items-center justify-center gap-md border-t border-light-outline-variant bg-light-surface px-md py-sm"
    >
      <p className="font-mono text-mono-sm">
        {list.length} {list.length === 1 ? 'product' : 'products'} chosen
      </p>
      <Link to="/compare" search={{ p: [...list] }} className={LINK}>
        Compare
      </Link>
    </aside>
  );
}
