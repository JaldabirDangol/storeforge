/**
 * "Reviews & Ratings" as designed in Stitch: the average, the spread of stars, the newest reviews
 * and, for a shopper who received the product, the form to write one.
 */
import { MAX_REVIEW_PHOTOS, type MyReview, type StoreProductReviews } from '@storeforge/contracts';
import { Spinner } from '@storeforge/ui';
import { Link } from '@tanstack/react-router';
import { useState, type FormEvent } from 'react';

const FIELD =
  'w-full px-sm py-xs bg-light-surface-container-low border border-light-outline-variant rounded-sm font-body text-body-md text-light-on-surface';
const NOTE = 'font-mono text-mono-sm text-light-on-surface-variant';
const BUTTON =
  'press inline-flex min-h-11 items-center justify-center gap-sm px-lg py-sm rounded-sm border font-label text-label-lg cursor-pointer aria-busy:cursor-progress disabled:opacity-50';

export function Stars({ value }: { value: number }) {
  const full = Math.round(value);
  return (
    <span role="img" aria-label={`${value} out of 5 stars`} className="text-light-secondary">
      {'★'.repeat(full)}
      {'☆'.repeat(5 - full)}
    </span>
  );
}

const day = (iso: string) =>
  new Date(iso).toLocaleDateString('en-GB', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    timeZone: 'Asia/Kathmandu',
  });

type State =
  | { step: 'closed' | 'loading' | 'sign-in' | 'failed' }
  | { step: 'form'; mine: MyReview; saving?: boolean; error?: string }
  | { step: 'saved'; hidden: boolean; mine: MyReview };

/** The signed-in shopper's own review, called from the browser with the session cookie. */
async function call(slug: string, body?: unknown): Promise<MyReview | 'sign-in' | null> {
  try {
    const res = await fetch(`/api/v1/store/me/reviews/${encodeURIComponent(slug)}`, {
      ...(body
        ? {
            method: 'PUT',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify(body),
          }
        : {}),
    });
    if (res.status === 401) return 'sign-in';
    return res.ok ? ((await res.json()) as MyReview) : null;
  } catch {
    return null;
  }
}

/** Adds (a file) or removes (a photo id) one photo of the shopper's review. */
async function changePhoto(slug: string, change: File | string): Promise<MyReview | null> {
  const base = `/api/v1/store/me/reviews/${encodeURIComponent(slug)}/photos`;
  try {
    let res: Response;
    if (typeof change === 'string') {
      res = await fetch(`${base}/${change}`, { method: 'DELETE' });
    } else {
      const body = new FormData();
      body.set('file', change);
      res = await fetch(base, { method: 'POST', body });
    }
    return res.ok ? ((await res.json()) as MyReview) : null;
  } catch {
    return null;
  }
}

/** Optional photos, once there is a review to attach them to. */
function ReviewPhotos({ slug, initial }: { slug: string; initial: MyReview }) {
  const [mine, setMine] = useState(initial);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const photos = mine.review?.photos ?? [];

  async function change(value: File | string) {
    setBusy(true);
    setFailed(false);
    const next = await changePhoto(slug, value);
    setBusy(false);
    if (next) setMine(next);
    else setFailed(true);
  }

  return (
    <div className="flex flex-col gap-sm">
      <ul className="flex flex-wrap gap-sm">
        {photos.map((p, i) => (
          <li key={p.id} className="flex flex-col items-start gap-xs">
            <img
              src={p.url}
              alt={`Your photo ${i + 1}`}
              className="size-20 object-cover rounded-sm"
            />
            <button
              type="button"
              disabled={busy}
              onClick={() => void change(p.id)}
              className={`${NOTE} underline cursor-pointer`}
            >
              Remove photo {i + 1}
            </button>
          </li>
        ))}
      </ul>
      {photos.length < MAX_REVIEW_PHOTOS ? (
        <label className="flex flex-col gap-xs">
          <span className={NOTE}>Add a photo (optional)</span>
          <input
            type="file"
            accept="image/jpeg,image/png,image/webp"
            disabled={busy}
            onChange={(e) => {
              const file = e.target.files?.[0];
              e.target.value = '';
              if (file) void change(file);
            }}
          />
        </label>
      ) : null}
      {busy ? <Spinner /> : null}
      {failed ? (
        <p role="alert" className={NOTE}>
          That did not work. Try another photo, up to 10 MB.
        </p>
      ) : null}
    </div>
  );
}

function WriteReview({ slug }: { slug: string }) {
  const [state, setState] = useState<State>({ step: 'closed' });

  async function open() {
    if (state.step === 'loading') return;
    setState({ step: 'loading' });
    const mine = await call(slug);
    if (mine === 'sign-in') setState({ step: 'sign-in' });
    else setState(mine ? { step: 'form', mine } : { step: 'failed' });
  }

  async function submit(event: FormEvent<HTMLFormElement>, mine: MyReview) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    setState({ step: 'form', mine, saving: true });
    const saved = await call(slug, {
      rating: Number(form.get('rating')),
      title: form.get('title'),
      body: form.get('body'),
      authorName: form.get('authorName'),
    });
    if (saved === 'sign-in') setState({ step: 'sign-in' });
    else if (saved) setState({ step: 'saved', hidden: saved.review?.hidden ?? false, mine: saved });
    else setState({ step: 'form', mine, error: 'Could not save your review. Try again.' });
  }

  if (state.step === 'sign-in') {
    return (
      <p role="status" className={`${NOTE} animate-enter`}>
        <Link to="/account" className="text-light-secondary underline">
          Sign in
        </Link>{' '}
        to review a product you have received.
      </p>
    );
  }
  if (state.step === 'saved') {
    return (
      <div className="animate-enter flex flex-col gap-md">
        <p role="status" className={NOTE}>
          {state.hidden
            ? 'Saved. The store has hidden this review.'
            : 'Thank you. Reload the page to see your review.'}
        </p>
        <ReviewPhotos slug={slug} initial={state.mine} />
      </div>
    );
  }
  if (state.step === 'form' && !state.mine.canReview) {
    return (
      <p role="status" className={`${NOTE} animate-enter`}>
        You can review this once an order with it has been delivered to you.
      </p>
    );
  }
  if (state.step === 'form') {
    const own = state.mine.review;
    return (
      <form
        onSubmit={(e) => void submit(e, state.mine)}
        className="animate-enter bg-light-surface-container-lowest border border-light-outline-variant p-md flex flex-col gap-md"
      >
        <label className="flex flex-col gap-xs">
          <span className={NOTE}>Rating</span>
          <select name="rating" required defaultValue={own?.rating ?? ''} className={FIELD}>
            <option value="" disabled>
              Choose
            </option>
            {[5, 4, 3, 2, 1].map((n) => (
              <option key={n} value={n}>
                {n} {n === 1 ? 'star' : 'stars'}
              </option>
            ))}
          </select>
        </label>
        <label className="flex flex-col gap-xs">
          <span className={NOTE}>Headline</span>
          <input
            name="title"
            required
            maxLength={120}
            defaultValue={own?.title}
            className={FIELD}
          />
        </label>
        <label className="flex flex-col gap-xs">
          <span className={NOTE}>Review</span>
          <textarea
            name="body"
            required
            rows={4}
            maxLength={2000}
            defaultValue={own?.body}
            className={FIELD}
          />
        </label>
        <label className="flex flex-col gap-xs">
          <span className={NOTE}>Name shown with it</span>
          <input
            name="authorName"
            required
            maxLength={60}
            defaultValue={own?.authorName}
            className={FIELD}
          />
        </label>
        {state.error ? (
          <p role="alert" className={`${NOTE} animate-enter`}>
            {state.error}
          </p>
        ) : null}
        <button
          type="submit"
          disabled={state.saving}
          aria-busy={state.saving || undefined}
          className={`${BUTTON} bg-light-primary hover:bg-light-primary-container text-light-on-primary border-light-primary`}
        >
          {state.saving ? <Spinner /> : null}
          Submit review
        </button>
      </form>
    );
  }
  return (
    <>
      <button
        type="button"
        aria-busy={state.step === 'loading' || undefined}
        onClick={() => void open()}
        className={`${BUTTON} bg-light-surface-container-lowest text-light-on-surface border-light-outline-variant hover:border-light-primary`}
      >
        {state.step === 'loading' ? <Spinner /> : null}
        Write a review
      </button>
      {state.step === 'failed' ? (
        <p role="alert" className={`${NOTE} animate-enter`}>
          Could not open the form. Try again.
        </p>
      ) : null}
    </>
  );
}

export function Reviews({ slug, reviews }: { slug: string; reviews: StoreProductReviews }) {
  const [all, setAll] = useState(false);
  const { summary, stars, latest } = reviews;
  const shown = all ? latest : latest.slice(0, 3);
  return (
    <section
      id="reviews"
      aria-labelledby="reviews-heading"
      className="bg-light-surface border-b border-light-outline-variant"
    >
      <div className="max-w-[1360px] mx-auto px-md md:px-xl py-3xl grid grid-cols-1 lg:grid-cols-12 gap-2xl items-start">
        <div className="lg:col-span-4 flex flex-col gap-lg">
          <div>
            <span className="font-mono text-mono-sm text-light-secondary uppercase tracking-wider">
              Verified Feedback
            </span>
            <h2 id="reviews-heading" className="font-headline text-headline-lg mt-xs">
              Reviews & Ratings
            </h2>
          </div>
          {summary ? (
            <>
              <div className="flex items-baseline gap-md pb-lg border-b border-light-outline-variant">
                <span className="font-headline text-display-lg text-light-primary tabular-nums">
                  {summary.average}
                </span>
                <div className="flex flex-col gap-xs">
                  <Stars value={summary.average} />
                  <span className={NOTE}>
                    {summary.count} verified {summary.count === 1 ? 'review' : 'reviews'}
                  </span>
                </div>
              </div>
              <ul className="flex flex-col gap-sm">
                {[5, 4, 3, 2, 1].map((n) => (
                  <li key={n} className="flex items-center gap-md">
                    <span className={`${NOTE} w-8`}>{n} ★</span>
                    <span className="flex-1 h-2 bg-light-surface-container rounded-sm overflow-hidden">
                      <span
                        className="block h-full bg-light-primary"
                        style={{ width: `${(stars[n - 1]! / summary.count) * 100}%` }}
                      />
                    </span>
                    <span className={`${NOTE} w-6 text-right`}>{stars[n - 1]}</span>
                  </li>
                ))}
              </ul>
            </>
          ) : null}
          <WriteReview slug={slug} />
        </div>
        <div className="lg:col-span-8 flex flex-col gap-md min-w-0">
          {summary ? (
            <p className={`${NOTE} pb-md border-b border-light-outline-variant`}>
              Showing {shown.length} of {summary.count} reviews, newest first
            </p>
          ) : (
            <p className="font-body text-body-md text-light-on-surface-variant">
              No reviews yet. Buyers can write one after delivery.
            </p>
          )}
          {shown.map((r, i) => (
            <article
              key={i}
              className={`bg-light-surface-container-lowest border border-light-outline-variant p-lg flex flex-col gap-sm break-words ${i > 2 ? 'animate-enter' : ''}`}
            >
              <div className="flex flex-wrap items-center justify-between gap-sm">
                <Stars value={r.rating} />
                <span className={NOTE}>{day(r.createdAt)}</span>
              </div>
              <h3 className="font-title text-title-md text-light-on-surface">{r.title}</h3>
              {/* Shopper text: React escapes it; line breaks are kept by CSS. */}
              <p className="whitespace-pre-line font-body text-body-md text-light-on-surface-variant">
                {r.body}
              </p>
              {r.photos.length > 0 ? (
                <ul className="flex flex-wrap gap-sm">
                  {r.photos.map((url, n) => (
                    <li key={url}>
                      <a href={url} target="_blank" rel="noreferrer">
                        <img
                          src={url}
                          alt={`Photo ${n + 1} from ${r.authorName}`}
                          loading="lazy"
                          className="size-20 object-cover rounded-sm"
                        />
                      </a>
                    </li>
                  ))}
                </ul>
              ) : null}
              <div className="pt-xs flex flex-wrap items-center justify-between gap-sm border-t border-light-outline-variant">
                <span className="font-mono text-mono-sm">{r.authorName} · Verified Buyer</span>
                {r.variantLabel ? <span className={NOTE}>{r.variantLabel}</span> : null}
              </div>
            </article>
          ))}
          {!all && latest.length > 3 ? (
            <button
              type="button"
              onClick={() => setAll(true)}
              className={`${BUTTON} self-start border-light-outline-variant hover:border-light-primary`}
            >
              Show more reviews
            </button>
          ) : null}
        </div>
      </div>
    </section>
  );
}
