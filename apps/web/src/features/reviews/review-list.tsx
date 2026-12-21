/** Staff moderation: every product review, with hide and show. */
import { createApiClient, type components } from '@storeforge/api-client';
import {
  Badge,
  Button,
  EmptyState,
  PageHeader,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeaderCell,
  TableRow,
  TableState,
  useToast,
} from '@storeforge/ui';
import { useState } from 'react';
import { toResult } from '../catalog/api';
import { ErrorMessage } from '../catalog/product-list';
import { shortDate } from '../catalog/status';
import { useResource } from '../catalog/use-resource';

type Review = components['schemas']['AdminReview'];

const client = () =>
  createApiClient({
    baseUrl: globalThis.window?.location.origin ?? '',
    fetch: (request) => globalThis.fetch(request),
  });

export function ReviewList() {
  const toast = useToast();
  const [trail, setTrail] = useState<(string | undefined)[]>([undefined]);
  const cursor = trail[trail.length - 1];
  const { state, reload, retry } = useResource(
    () =>
      toResult(() =>
        client().GET('/api/v1/admin/reviews', { params: { query: cursor ? { cursor } : {} } }),
      ),
    cursor ?? '',
  );
  const next = state.status === 'ready' ? state.data.page.nextCursor : null;

  async function setHidden(review: Review, hidden: boolean) {
    const r = await toResult(() =>
      client().PATCH('/api/v1/admin/reviews/{id}', {
        params: { path: { id: review.id } },
        body: { hidden },
      }),
    );
    if (!r.ok) return toast.show({ tone: 'error', title: r.message });
    reload();
  }

  return (
    <>
      <PageHeader
        title="Reviews"
        description="What buyers wrote about your products. Hide a review to take it off the store."
      />
      {state.status === 'error' ? (
        <div role="alert" className="flex flex-col items-start gap-2">
          <ErrorMessage error={state.error} what="the reviews" />
          <Button onClick={retry}>Try again</Button>
        </div>
      ) : state.status === 'ready' && state.data.data.length === 0 ? (
        <EmptyState title="No reviews yet">
          Buyers can review a product once their order is delivered.
        </EmptyState>
      ) : (
        <Table caption="Product reviews" busy={state.status === 'loading'}>
          <TableHead>
            <TableRow>
              <TableHeaderCell>Product</TableHeaderCell>
              <TableHeaderCell>Review</TableHeaderCell>
              <TableHeaderCell>By</TableHeaderCell>
              <TableHeaderCell>Status</TableHeaderCell>
              <TableHeaderCell>
                <span className="sr-only">Actions</span>
              </TableHeaderCell>
            </TableRow>
          </TableHead>
          <TableBody>
            {state.status === 'loading' ? (
              <TableState columns={5} state="loading" />
            ) : state.status === 'ready' ? (
              state.data.data.map((r) => (
                <TableRow key={r.id}>
                  <TableCell>{r.productTitle}</TableCell>
                  <TableCell>
                    <p className="font-medium">
                      {r.rating}/5 · {r.title}
                    </p>
                    <p className="max-w-120 whitespace-pre-line text-text-secondary">{r.body}</p>
                    {r.photos.length > 0 ? (
                      <ul className="flex flex-wrap gap-2">
                        {r.photos.map((url, n) => (
                          <li key={url}>
                            <a href={url} target="_blank" rel="noreferrer">
                              <img
                                src={url}
                                alt={`Photo ${n + 1} of the review`}
                                className="size-16 rounded-md object-cover"
                              />
                            </a>
                          </li>
                        ))}
                      </ul>
                    ) : null}
                  </TableCell>
                  <TableCell>
                    {r.authorName}
                    <p className="text-sm text-text-secondary">{shortDate(r.createdAt)}</p>
                  </TableCell>
                  <TableCell>
                    <Badge tone={r.hidden ? 'neutral' : 'success'}>
                      {r.hidden ? 'Hidden' : 'Shown'}
                    </Badge>
                  </TableCell>
                  <TableCell>
                    <Button onClick={() => void setHidden(r, !r.hidden)}>
                      {r.hidden ? 'Show' : 'Hide'}
                    </Button>
                  </TableCell>
                </TableRow>
              ))
            ) : null}
          </TableBody>
        </Table>
      )}
      <div className="flex gap-2">
        {trail.length > 1 ? (
          <Button onClick={() => setTrail(trail.slice(0, -1))}>Previous</Button>
        ) : null}
        {next ? <Button onClick={() => setTrail([...trail, next])}>Next</Button> : null}
      </div>
    </>
  );
}
