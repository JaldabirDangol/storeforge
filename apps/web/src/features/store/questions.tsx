/** Questions and answers on a product page; asking needs a signed-in shopper. */
import type { StoreQuestionList } from '@storeforge/contracts';
import { Banner, Button, Input, Textarea } from '@storeforge/ui';
import { Link } from '@tanstack/react-router';
import { useEffect, useState, type FormEvent } from 'react';
import { askQuestion, fetchQuestions, supportError } from './support-client';

export function Questions({ slug }: { slug: string }) {
  const [items, setItems] = useState<StoreQuestionList['items']>([]);
  const [state, setState] = useState<'closed' | 'open' | 'sending' | 'sent' | 'sign-in'>('closed');
  const [error, setError] = useState('');

  useEffect(() => {
    let live = true;
    setItems([]);
    setState('closed');
    void fetchQuestions(slug).then((r) => live && r.ok && setItems(r.data.items));
    return () => {
      live = false;
    };
  }, [slug]);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    setState('sending');
    setError('');
    const reply = await askQuestion(slug, {
      authorName: String(form.get('authorName') ?? '').trim(),
      body: String(form.get('body') ?? '').trim(),
    });
    if (reply.ok) setState('sent');
    else if (reply.status === 401) setState('sign-in');
    else {
      setState('open');
      setError(supportError(reply.code));
    }
  }

  return (
    <section
      aria-labelledby="questions-heading"
      className="mx-auto flex max-w-[1360px] flex-col gap-3 px-md md:px-xl py-xl"
    >
      <h2 id="questions-heading" className="text-lg font-semibold">
        Questions
      </h2>
      {items.length > 0 ? (
        <dl className="flex max-w-2xl flex-col gap-3">
          {items.map((q, i) => (
            <div key={i}>
              <dt className="font-medium break-words">
                {q.body} <span className="text-text-secondary">({q.authorName})</span>
              </dt>
              <dd className="whitespace-pre-line break-words">{q.answer}</dd>
            </div>
          ))}
        </dl>
      ) : (
        <p className="text-text-secondary">No questions yet.</p>
      )}
      {state === 'sent' ? (
        <p role="status">Thank you. Your question shows here once the store answers it.</p>
      ) : state === 'sign-in' ? (
        <p role="status">
          <Link to="/account/sign-in" search={{ redirect: `/p/${slug}` }}>
            Sign in
          </Link>{' '}
          to ask a question.
        </p>
      ) : state === 'closed' ? (
        <div>
          <Button variant="quiet" onClick={() => setState('open')}>
            Ask a question
          </Button>
        </div>
      ) : (
        <form onSubmit={(e) => void submit(e)} className="flex max-w-xl flex-col gap-3">
          <Input label="Name to show" name="authorName" required maxLength={60} />
          <Textarea label="Your question" name="body" required maxLength={500} />
          {error ? <Banner tone="danger" title={error} live /> : null}
          <Button type="submit" loading={state === 'sending'}>
            Send question
          </Button>
        </form>
      )}
    </section>
  );
}
