import { Button, formatMoney } from '@storeforge/ui';
import { Link } from '@tanstack/react-router';
import { useEffect, useMemo } from 'react';
import { ErrorMessage } from '../catalog/product-list';
import { useResource } from '../catalog/use-resource';
import type { ApiResult } from '../catalog/api';
import { browserInvoiceApi, type InvoiceApi, type OrderInvoice } from './api';
import { invoiceDate } from './invoice';

export type SheetKind = 'slips' | 'labels';

/** Order ids from `?ids=a,b,c`: valid ones only, at most 50. */
export function orderIds(value: unknown): string[] {
  if (typeof value !== 'string') return [];
  return [...new Set(value.split(',').filter((id) => /^[0-9a-f-]{36}$/i.test(id)))].slice(0, 50);
}

async function loadAll(api: InvoiceApi, ids: string[]): Promise<ApiResult<OrderInvoice[]>> {
  const out: OrderInvoice[] = [];
  for (const id of ids) {
    const r = await api.invoice(id);
    if (!r.ok) return r;
    out.push(r.data);
  }
  return { ok: true, data: out, etag: null };
}

const address = ({ customer }: OrderInvoice) =>
  [
    customer.street,
    customer.landmark ? `Near ${customer.landmark}` : null,
    customer.municipality,
    customer.district,
    customer.province,
  ]
    .filter(Boolean)
    .join(', ');

/** What the courier is to take at the door. */
export function toCollect({ payment, total }: OrderInvoice): string {
  if (payment.status === 'paid') return 'Paid. Collect nothing.';
  return payment.method === 'cod'
    ? `Cash on delivery: collect ${formatMoney(total)}`
    : 'Bank transfer not received. Do not ship without checking.';
}

/** Packing slips (one per page, no prices) or shipping labels (four to an A4 page). */
export function PrintSheets({
  kind,
  ids,
  api: injected,
}: {
  kind: SheetKind;
  ids: string[];
  api?: InvoiceApi;
}) {
  const api = useMemo(() => injected ?? browserInvoiceApi(), [injected]);
  const { state, retry } = useResource(() => loadAll(api, ids), `${kind}|${ids.join()}`);

  useEffect(() => {
    // Paper is always light.
    const root = document.documentElement;
    const theme = root.getAttribute('data-theme');
    root.setAttribute('data-theme', 'light');
    return () => {
      if (theme === null) root.removeAttribute('data-theme');
      else root.setAttribute('data-theme', theme);
    };
  }, []);

  const orders = state.status === 'ready' ? state.data : [];
  const printable = orders.filter((o) => o.status !== 'cancelled');

  return (
    <main id="main" className="min-h-dvh bg-surface px-4 py-6 text-sm print:p-0">
      <style>{'@page { size: A4; margin: 10mm; }'}</style>
      <div className="mb-4 flex items-center justify-between gap-4 print:hidden">
        <Link to="/admin/orders">Back to orders</Link>
        {printable.length > 0 ? (
          <Button variant="primary" onClick={() => window.print()}>
            Print {printable.length} {kind === 'slips' ? 'packing slips' : 'labels'}
          </Button>
        ) : null}
      </div>
      {ids.length === 0 ? <p>No orders chosen.</p> : null}
      {state.status === 'loading' ? <p>Loading…</p> : null}
      {state.status === 'error' ? (
        <div className="flex flex-col items-start gap-2">
          <ErrorMessage error={state.error} what="these orders" />
          <Button onClick={retry}>Try again</Button>
        </div>
      ) : null}
      {printable.length < orders.length ? (
        <p className="mb-4 text-danger print:hidden">
          {orders.length - printable.length} cancelled order(s) left out.
        </p>
      ) : null}
      <div className={kind === 'labels' ? 'grid max-w-[190mm] grid-cols-2' : 'max-w-[190mm]'}>
        {printable.map((o) =>
          kind === 'slips' ? (
            <PackingSlip key={o.number} order={o} />
          ) : (
            <Label key={o.number} order={o} />
          ),
        )}
      </div>
    </main>
  );
}

function PackingSlip({ order }: { order: OrderInvoice }) {
  return (
    <article
      aria-label={`Packing slip for order #${order.number}`}
      className="mb-8 flex flex-col gap-4 border border-border p-6 break-after-page last:break-after-auto print:mb-0 print:border-0 print:p-0"
    >
      <header className="flex justify-between gap-4">
        <div>
          <p className="text-lg font-semibold">{order.store.name}</p>
          <p>{[order.store.phone, order.store.email].filter(Boolean).join(' · ')}</p>
        </div>
        <div className="text-right">
          <h1 className="text-xl font-semibold">Packing slip #{order.number}</h1>
          <p>{invoiceDate(order.placedAt, order.timezone)}</p>
        </div>
      </header>
      <p>
        <strong>{order.customer.name}</strong>, {order.customer.phone}
        <br />
        {address(order)}
      </p>
      <table className="w-full border-collapse">
        <caption className="sr-only">Items to pack</caption>
        <thead>
          <tr className="border-b border-border-strong text-left">
            <th scope="col" className="w-12 py-2">
              Packed
            </th>
            <th scope="col" className="py-2">
              Item
            </th>
            <th scope="col" className="py-2">
              SKU
            </th>
            <th scope="col" className="py-2 text-right">
              Qty
            </th>
          </tr>
        </thead>
        <tbody>
          {order.lines.map((line, i) => (
            <tr key={i} className="border-b border-border break-inside-avoid">
              <td className="py-2">
                <span className="inline-block size-4 border border-border-strong" />
              </td>
              <td className="py-2">
                {line.productTitle}
                {line.variantLabel ? ` (${line.variantLabel})` : ''}
              </td>
              <td className="py-2">{line.sku}</td>
              <td className="tabular py-2 text-right">{line.quantity}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </article>
  );
}

function Label({ order }: { order: OrderInvoice }) {
  return (
    <article
      aria-label={`Label for order #${order.number}`}
      className="flex h-[135mm] flex-col gap-4 overflow-hidden border border-dashed border-border-strong p-4 break-inside-avoid"
    >
      <p className="text-xs">
        From: {order.store.name}
        {order.store.phone ? `, ${order.store.phone}` : ''}
      </p>
      <div className="flex flex-col gap-1">
        <p className="text-xs uppercase">Deliver to</p>
        <p className="text-xl font-semibold">{order.customer.name}</p>
        <p className="text-lg font-semibold">{order.customer.phone}</p>
        <p className="text-base">{address(order)}</p>
      </div>
      <p className="mt-auto border-t border-border-strong pt-2 text-base font-semibold">
        {toCollect(order)}
      </p>
      <p>Order #{order.number}</p>
    </article>
  );
}
