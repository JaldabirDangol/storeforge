/** Product questions waiting for an answer, and those already decided. */
import {
  Badge,
  Button,
  EmptyState,
  PageHeader,
  Select,
  Skeleton,
  Textarea,
  useToast,
} from '@storeforge/ui';
import { useState, type FormEvent } from 'react';
import type { ApiResult } from '../catalog/api';
import { ErrorMessage } from '../catalog/product-list';
import { shortDate } from '../catalog/status';
import { useResource } from '../catalog/use-resource';
import { useSupportApi, type Question, type SupportApi } from './api';

const LABEL = { pending: 'Waiting', published: 'Shown', rejected: 'Not shown' } as const;

export function QuestionsPage({ api: injected }: { api?: SupportApi }) {
  const api = useSupportApi(injected);
  const toast = useToast();
  const [status, setStatus] = useState<Question['status'] | ''>('pending');
  const [trail, setTrail] = useState<(string | undefined)[]>([undefined]);
  const cursor = trail.at(-1);
  const { state, reload, retry } = useResource(
    () => api.questions({ ...(status ? { status } : {}), ...(cursor ? { cursor } : {}) }),
    `${status}|${cursor ?? ''}`,
  );

  async function run(action: () => Promise<ApiResult<unknown>>) {
    const result = await action();
    if (!result.ok) {
      toast.show({ tone: 'error', title: 'That did not work', description: result.message });
    }
    await reload();
  }

  function publish(event: FormEvent<HTMLFormElement>, id: string) {
    event.preventDefault();
    const answer = String(new FormData(event.currentTarget).get('answer') ?? '').trim();
    if (answer) void run(() => api.moderate(id, { answer, status: 'published' }));
  }

  return (
    <div className="flex max-w-3xl flex-col gap-4">
      <PageHeader
        title="Product questions"
        description="An answered question shows on the product page once you publish it."
      />
      <Select
        label="Show"
        value={status}
        onChange={(e) => {
          setStatus(e.target.value as Question['status'] | '');
          setTrail([undefined]);
        }}
        options={[
          { value: '', label: 'All' },
          ...Object.entries(LABEL).map(([value, label]) => ({ value, label })),
        ]}
      />
      {state.status === 'loading' ? (
        <Skeleton className="h-40 w-full" />
      ) : state.status === 'error' ? (
        <div role="alert" className="flex flex-col items-start gap-2">
          <ErrorMessage error={state.error} what="the questions" />
          <Button onClick={retry}>Try again</Button>
        </div>
      ) : state.data.data.length === 0 ? (
        <EmptyState title="No questions here">Shoppers ask from a product page.</EmptyState>
      ) : (
        <ul className="divide-y divide-border border-y border-border">
          {state.data.data.map((q) => (
            <li key={q.id} className="flex flex-col gap-2 py-3">
              <span className="flex flex-wrap items-center gap-2 text-sm">
                <Badge tone={q.status === 'pending' ? 'warning' : 'neutral'}>
                  {LABEL[q.status]}
                </Badge>
                <span>{q.productTitle}</span>
                <span className="text-text-muted">
                  {q.authorName}, {shortDate(q.createdAt)}
                </span>
              </span>
              <p className="whitespace-pre-line break-words">{q.body}</p>
              <form onSubmit={(e) => publish(e, q.id)} className="flex flex-col gap-2">
                <Textarea
                  label="Answer"
                  name="answer"
                  required
                  maxLength={2000}
                  defaultValue={q.answer ?? ''}
                />
                <div className="flex gap-2">
                  <Button type="submit">Publish answer</Button>
                  {q.status !== 'rejected' ? (
                    <Button
                      variant="quiet"
                      onClick={() => void run(() => api.moderate(q.id, { status: 'rejected' }))}
                    >
                      Do not show
                    </Button>
                  ) : null}
                  <Button variant="quiet" onClick={() => void run(() => api.removeQuestion(q.id))}>
                    Delete
                  </Button>
                </div>
              </form>
            </li>
          ))}
        </ul>
      )}
      <div className="flex gap-2">
        {trail.length > 1 ? (
          <Button onClick={() => setTrail(trail.slice(0, -1))}>Previous</Button>
        ) : null}
        {state.status === 'ready' && state.data.page.nextCursor ? (
          <Button onClick={() => setTrail([...trail, state.data.page.nextCursor!])}>Next</Button>
        ) : null}
      </div>
    </div>
  );
}
