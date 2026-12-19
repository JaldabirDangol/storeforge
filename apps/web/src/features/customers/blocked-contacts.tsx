import { createApiClient, type components } from '@storeforge/api-client';
import { Button, Input, useToast } from '@storeforge/ui';
import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { toResult } from '../catalog/api';

type BlockedContact = components['schemas']['BlockedContact'];

// Only built in the browser, from effects and event handlers.
const client = () =>
  createApiClient({
    baseUrl: window.location.origin,
    fetch: (request) => globalThis.fetch(request),
  });

/** Phone numbers and emails checkout refuses, for stopping fake cash on delivery orders. */
export function BlockedContacts() {
  const toast = useToast();
  const [rows, setRows] = useState<BlockedContact[] | null>(null);
  const [value, setValue] = useState('');

  const load = useCallback(async () => {
    const result = await toResult(() => client().GET('/api/v1/admin/blocked-contacts'));
    if (result.ok) setRows(result.data.data);
  }, []);
  useEffect(() => void load(), [load]);

  // Nothing to show to someone who may not manage orders.
  if (rows === null) return null;

  const failed = (message: string) =>
    toast.show({ tone: 'error', title: 'That did not work', description: message });

  async function add(event: FormEvent) {
    event.preventDefault();
    const entry = value.trim();
    if (!entry) return;
    const kind = entry.includes('@') ? ('email' as const) : ('phone' as const);
    const result = await toResult(() =>
      client().POST('/api/v1/admin/blocked-contacts', { body: { kind, value: entry } }),
    );
    if (!result.ok) return failed(result.message);
    setValue('');
    await load();
  }

  async function remove(id: string) {
    const response = await client().DELETE('/api/v1/admin/blocked-contacts/{id}', {
      params: { path: { id } },
    });
    if (response.error) failed('Could not unblock it. Try again.');
    await load();
  }

  return (
    <section aria-labelledby="blocked" className="mt-8 flex max-w-md flex-col gap-2">
      <h2 id="blocked" className="font-semibold">
        Blocked from ordering
      </h2>
      <form className="flex items-end gap-2" onSubmit={(e) => void add(e)}>
        <Input
          label="Phone number or email"
          wrapperClassName="flex-1"
          maxLength={254}
          value={value}
          onChange={(e) => setValue(e.target.value)}
        />
        <Button type="submit">Block</Button>
      </form>
      {rows.length === 0 ? (
        <p className="text-text-muted">Nobody is blocked.</p>
      ) : (
        <ul className="divide-y divide-border">
          {rows.map((row) => (
            <li key={row.id} className="flex items-center justify-between gap-4 py-2">
              <span>{row.value}</span>
              <Button variant="quiet" onClick={() => void remove(row.id)}>
                Unblock<span className="sr-only"> {row.value}</span>
              </Button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
