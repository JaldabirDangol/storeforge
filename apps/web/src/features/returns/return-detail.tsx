/** One return: what, why, the photos, and the next step staff can take. */
import {
  Badge,
  Banner,
  Breadcrumbs,
  Button,
  Input,
  Money,
  PageHeader,
  Select,
  Skeleton,
  Textarea,
} from '@storeforge/ui';
import { Link } from '@tanstack/react-router';
import { useState } from 'react';
import { toResult } from '../catalog/api';
import { formatPriceInput, parsePrice } from '../catalog/money-input';
import { ErrorMessage } from '../catalog/product-list';
import { shortDate } from '../catalog/status';
import { useResource } from '../catalog/use-resource';
import { RETURN_REASON, RETURN_STATUS, returnsClient, type AdminReturn } from './client';

export function ReturnDetail({ returnId }: { returnId: string }) {
  const params = { path: { id: returnId } };
  const { state, retry, replace } = useResource(
    () => toResult(() => returnsClient().GET('/api/v1/admin/returns/{id}', { params })),
    returnId,
  );
  const me = useResource(() => toResult(() => returnsClient().GET('/api/v1/admin/me')), 'me');
  const permissions: string[] =
    me.state.status === 'ready' ? (me.state.data as { permissions: string[] }).permissions : [];
  const crumbs = (
    <Breadcrumbs
      items={[
        { label: 'Returns', link: <Link to="/admin/returns">Returns</Link> },
        { label: 'Return' },
      ]}
    />
  );

  if (state.status === 'loading') return <Skeleton className="h-40 w-full" />;
  if (state.status === 'error') {
    return (
      <>
        <PageHeader title="Return" breadcrumbs={crumbs} />
        <div role="alert" className="flex flex-col items-start gap-2">
          <ErrorMessage error={state.error} what="this return" />
          <Button onClick={retry}>Try again</Button>
        </div>
      </>
    );
  }
  const found = state.data;
  return (
    <>
      <PageHeader title={`Return of order #${found.orderNumber}`} breadcrumbs={crumbs} />
      <div className="flex max-w-160 flex-col gap-4">
        <p className="flex flex-wrap items-center gap-2">
          <Badge tone="neutral">{RETURN_STATUS[found.status]}</Badge>
          <span className="text-text-secondary">Asked {shortDate(found.createdAt)}</span>
          <Link
            to="/admin/orders/$orderId"
            params={{ orderId: found.orderId }}
            className="text-accent underline"
          >
            Open the order
          </Link>
        </p>
        <p>
          {found.name}, {found.phone}, {found.email}
        </p>
        <p>
          <strong>{RETURN_REASON[found.reason]}</strong>
          {found.details ? `: ${found.details}` : ''}
        </p>
        <ul>
          {found.items.map((i) => (
            <li key={i.id}>
              {i.quantity} x {i.productTitle}
              {i.variantLabel ? ` (${i.variantLabel})` : ''}
              {i.disposition === 'restock' ? ' (back in stock)' : ''}
              {i.disposition === 'write_off' ? ' (written off)' : ''}
            </li>
          ))}
        </ul>
        <p>
          Paid for these items: <Money value={found.value} />
        </p>
        {found.photos.length > 0 ? (
          <ul className="flex flex-wrap gap-2">
            {found.photos.map((url, n) => (
              <li key={url}>
                <a href={url} target="_blank" rel="noreferrer">
                  <img
                    src={url}
                    alt={`Photo ${n + 1} from the customer`}
                    className="size-32 rounded-md object-cover"
                  />
                </a>
              </li>
            ))}
          </ul>
        ) : null}
        {found.decisionNote ? <p>Told the customer: {found.decisionNote}</p> : null}
        {found.refund ? (
          <p>
            Refund <Money value={found.refund.amount} />:{' '}
            {found.refund.paidAt ? `sent ${shortDate(found.refund.paidAt)}` : 'still to send'}
          </p>
        ) : null}
        <Actions
          key={found.status}
          found={found}
          permissions={permissions}
          onChanged={(next) => replace(next, null)}
        />
      </div>
    </>
  );
}

function Actions({
  found,
  permissions,
  onChanged,
}: {
  found: AdminReturn;
  permissions: string[];
  onChanged: (next: AdminReturn) => void;
}) {
  const [note, setNote] = useState('');
  const [reference, setReference] = useState('');
  const [amount, setAmount] = useState(() =>
    formatPriceInput(found.maxRefund.amount, found.maxRefund.currency),
  );
  const [dispositions, setDispositions] = useState<Record<string, 'restock' | 'write_off'>>({});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const params = { path: { id: found.id } };
  const client = returnsClient();
  const fulfil = permissions.includes('orders:fulfil');
  const refunds = permissions.includes('orders:refund');
  const decision = note.trim() ? { note: note.trim() } : {};

  async function run(call: Parameters<typeof toResult<AdminReturn>>[0]) {
    setBusy(true);
    setError('');
    const r = await toResult(call);
    setBusy(false);
    if (r.ok) onChanged(r.data);
    else setError(r.message);
  }

  const message = (
    <Textarea
      label="Message to the customer (optional)"
      value={note}
      maxLength={500}
      onChange={(e) => setNote(e.target.value)}
    />
  );
  const failed = error ? <Banner tone="danger" title={error} live /> : null;

  if (found.status === 'requested' && fulfil) {
    return (
      <div className="flex flex-col gap-3">
        {message}
        {failed}
        <div className="flex gap-2">
          <Button
            disabled={busy}
            onClick={() =>
              void run(() =>
                client.POST('/api/v1/admin/returns/{id}/approve', { params, body: decision }),
              )
            }
          >
            Approve
          </Button>
          <Button
            variant="quiet"
            disabled={busy}
            onClick={() =>
              void run(() =>
                client.POST('/api/v1/admin/returns/{id}/reject', { params, body: decision }),
              )
            }
          >
            Decline
          </Button>
        </div>
      </div>
    );
  }
  if (found.status === 'approved' && fulfil) {
    return (
      <div className="flex flex-col gap-3">
        {found.items.map((i) => (
          <Select
            key={i.id}
            label={`${i.productTitle}: what happens to it`}
            value={dispositions[i.id] ?? 'restock'}
            onChange={(e) =>
              setDispositions({
                ...dispositions,
                [i.id]: e.target.value as 'restock' | 'write_off',
              })
            }
            options={[
              { value: 'restock', label: 'Back into stock' },
              { value: 'write_off', label: 'Write off' },
            ]}
          />
        ))}
        {failed}
        <div className="flex gap-2">
          <Button
            disabled={busy}
            onClick={() =>
              void run(() =>
                client.POST('/api/v1/admin/returns/{id}/receive', {
                  params,
                  body: {
                    items: found.items.map((i) => ({
                      itemId: i.id,
                      disposition: dispositions[i.id] ?? 'restock',
                    })),
                  },
                }),
              )
            }
          >
            Mark items received
          </Button>
          <Button
            variant="quiet"
            disabled={busy}
            onClick={() =>
              void run(() => client.POST('/api/v1/admin/returns/{id}/cancel', { params, body: {} }))
            }
          >
            Cancel return
          </Button>
        </div>
      </div>
    );
  }
  if (found.status === 'received' && refunds) {
    const { currency } = found.maxRefund;
    const give = (value: number) =>
      void run(() =>
        client.POST('/api/v1/admin/returns/{id}/refund', {
          params,
          body: { amount: { amount: value, currency }, ...decision },
        }),
      );
    return (
      <div className="flex flex-col gap-3">
        {found.paymentStatus === 'pending' ? (
          <Banner tone="info" title="No payment is recorded for this order">
            Confirm the payment on the order first if the customer paid.
          </Banner>
        ) : null}
        <Input
          label={`Refund amount (${currency})`}
          helper={`At most ${formatPriceInput(found.maxRefund.amount, currency)}`}
          inputMode="decimal"
          value={amount}
          onChange={(e) => setAmount(e.target.value)}
        />
        {message}
        {failed}
        <div className="flex gap-2">
          <Button
            disabled={busy}
            onClick={() => {
              const parsed = parsePrice(amount, currency);
              if (parsed !== null) give(parsed);
              else setError('Enter an amount.');
            }}
          >
            Refund and finish
          </Button>
          <Button variant="quiet" disabled={busy} onClick={() => give(0)}>
            Finish without a refund
          </Button>
        </div>
      </div>
    );
  }
  if (found.refund && !found.refund.paidAt && refunds) {
    return (
      <div className="flex flex-col gap-3">
        {found.paymentMethod === 'khalti' ? (
          <p>
            This order was paid with Khalti. You can send the refund from the order’s payments, or
            send it yourself and record it here.
          </p>
        ) : null}
        <Input
          label="Transfer or voucher number (optional)"
          value={reference}
          maxLength={100}
          onChange={(e) => setReference(e.target.value)}
        />
        {failed}
        <Button
          disabled={busy}
          onClick={() =>
            void run(() =>
              client.POST('/api/v1/admin/returns/{id}/refund/paid', {
                params,
                body: reference.trim() ? { reference: reference.trim() } : {},
              }),
            )
          }
        >
          Record refund as sent
        </Button>
      </div>
    );
  }
  return null;
}
