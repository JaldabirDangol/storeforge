/** The questions and answers of the shop's FAQ page. */
import { Button, Checkbox, Input, PageHeader, Skeleton, Textarea, useToast } from '@storeforge/ui';
import { useState, type FormEvent } from 'react';
import type { ApiResult } from '../catalog/api';
import { ErrorMessage } from '../catalog/product-list';
import { useResource } from '../catalog/use-resource';
import { useSupportApi, type Faq, type SupportApi } from './api';

export function FaqEditor({ api: injected }: { api?: SupportApi }) {
  const api = useSupportApi(injected);
  const toast = useToast();
  const { state, reload, retry } = useResource(() => api.faq(), 'faq');
  const me = useResource(() => api.me(), 'me');
  const [added, setAdded] = useState(0);
  const canEdit =
    me.state.status === 'ready' && me.state.data.permissions.includes('settings:manage');

  async function run(action: () => Promise<ApiResult<unknown>>): Promise<boolean> {
    const result = await action();
    if (!result.ok) {
      toast.show({ tone: 'error', title: 'That did not work', description: result.message });
    }
    await reload();
    return result.ok;
  }

  function save(event: FormEvent<HTMLFormElement>, id: string | null) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    void run(() =>
      api.saveFaq(id, {
        question: String(form.get('question') ?? '').trim(),
        answer: String(form.get('answer') ?? '').trim(),
        position: Number(form.get('position') ?? 0),
        published: form.get('published') !== null,
      }),
    ).then((ok) => {
      // A fresh, empty form for the next entry.
      if (ok && id === null) setAdded((n) => n + 1);
    });
  }

  const fields = (entry?: Faq, next = 0) => (
    <>
      <Input
        label="Question"
        name="question"
        required
        maxLength={200}
        defaultValue={entry?.question}
      />
      <Textarea
        label="Answer"
        name="answer"
        required
        maxLength={4000}
        defaultValue={entry?.answer}
      />
      <Input
        label="Order (lower comes first)"
        name="position"
        type="number"
        min="0"
        max="10000"
        required
        defaultValue={entry?.position ?? next}
      />
      <Checkbox
        label="Shown in the shop"
        name="published"
        defaultChecked={entry?.published ?? true}
      />
    </>
  );

  return (
    <div className="flex max-w-2xl flex-col gap-4">
      <PageHeader title="FAQ" description="Shown to shoppers on the /faq page." />
      {state.status === 'loading' ? (
        <Skeleton className="h-40 w-full" />
      ) : state.status === 'error' ? (
        <div role="alert" className="flex flex-col items-start gap-2">
          <ErrorMessage error={state.error} what="the FAQ" />
          <Button onClick={retry}>Try again</Button>
        </div>
      ) : (
        <>
          {state.data.items.map((entry) => (
            <form
              key={entry.id}
              aria-label={entry.question}
              onSubmit={(e) => save(e, entry.id)}
              className="flex flex-col gap-2 rounded-md border border-border p-3"
            >
              {fields(entry)}
              {canEdit ? (
                <div className="flex gap-2">
                  <Button type="submit">Save</Button>
                  <Button variant="quiet" onClick={() => void run(() => api.removeFaq(entry.id))}>
                    Delete
                  </Button>
                </div>
              ) : null}
            </form>
          ))}
          {canEdit ? (
            <form
              key={added}
              aria-label="New entry"
              onSubmit={(e) => save(e, null)}
              className="flex flex-col gap-2 rounded-md border border-border p-3"
            >
              <h2 className="text-lg font-semibold">New entry</h2>
              {fields(undefined, state.data.items.length)}
              <Button type="submit">Add</Button>
            </form>
          ) : null}
        </>
      )}
    </div>
  );
}
