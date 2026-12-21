import type { FaqList } from '@storeforge/contracts';
import { Link } from '@tanstack/react-router';

/** Plain text answers, opened one at a time. */
export function FaqPage({ faq }: { faq: FaqList }) {
  return (
    <div className="mx-auto flex max-w-2xl flex-col gap-3">
      <h1 className="text-2xl font-semibold">Frequently asked questions</h1>
      {faq.items.map((entry) => (
        <details key={entry.id} className="rounded-md border border-border p-3">
          <summary className="cursor-pointer font-medium">{entry.question}</summary>
          <p className="mt-2 whitespace-pre-line break-words">{entry.answer}</p>
        </details>
      ))}
      {faq.items.length === 0 ? <p>Nothing here yet.</p> : null}
      <p>
        Still stuck? <Link to="/support">Write to us</Link>.
      </p>
    </div>
  );
}
