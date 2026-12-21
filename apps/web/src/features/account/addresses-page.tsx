import type { SavedAddress } from '@storeforge/contracts';
import { Badge, Banner, Button, ConfirmDialog } from '@storeforge/ui';
import { useEffect, useState, type FormEvent } from 'react';
import { FormSkeleton } from '../store/loading';
import { createAddress, deleteAddress, fetchAddresses, updateAddress } from './account-client';
import { AccountNav, useSignInRedirect } from './account-nav';
import { AddressFields, EMPTY_ADDRESS, addressInput, type AddressForm } from './address-fields';

/** Saved delivery addresses: add, change, remove and choose the default. */
export function AddressesPage() {
  const toSignIn = useSignInRedirect();
  const [list, setList] = useState<SavedAddress[] | 'failed' | null>(null);
  /** The id being edited, `new` for a new one, null when the form is closed. */
  const [editing, setEditing] = useState<string | null>(null);
  const [form, setForm] = useState<AddressForm>(EMPTY_ADDRESS);
  const [removing, setRemoving] = useState<SavedAddress | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  async function load() {
    const reply = await fetchAddresses();
    if (reply.ok) setList(reply.data.data);
    else if (reply.status === 401) toSignIn();
    else setList('failed');
  }

  useEffect(() => {
    void load();
  }, []);

  function open(address: SavedAddress | null) {
    setError('');
    setEditing(address?.id ?? 'new');
    setForm(
      address
        ? {
            name: address.name,
            phone: address.phone,
            province: address.province,
            district: address.district,
            municipality: address.municipality,
            street: address.street,
            landmark: address.landmark ?? '',
          }
        : EMPTY_ADDRESS,
    );
  }

  async function onSave(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError('');
    const input = addressInput(form);
    const reply =
      editing === 'new' ? await createAddress(input) : await updateAddress(editing!, input);
    setBusy(false);
    if (reply.ok) {
      setEditing(null);
      await load();
    } else if (reply.status === 401) toSignIn();
    else if (reply.code === 'ADDRESS_LIMIT') setError('Remove an address before adding another.');
    else if (reply.code === 'VALIDATION_FAILED') setError('Check the details you entered.');
    else setError('The address could not be saved. Try again.');
  }

  async function makeDefault(id: string) {
    setError('');
    const reply = await updateAddress(id, { isDefault: true });
    if (reply.ok) await load();
    else if (reply.status === 401) toSignIn();
    else setError('That did not work. Try again.');
  }

  async function remove() {
    const reply = await deleteAddress(removing!.id);
    if (!reply.ok && reply.status !== 404) throw new Error(reply.code);
    if (editing === removing!.id) setEditing(null);
    await load();
  }

  return (
    <div className="mx-auto flex w-full max-w-2xl flex-col gap-5">
      <AccountNav />
      {list === null ? <FormSkeleton label="Loading your addresses…" /> : null}
      {list === 'failed' ? (
        <Banner tone="danger" title="Your addresses could not be loaded.">
          Check your connection and reload the page.
        </Banner>
      ) : null}
      {error ? <Banner tone="danger" title={error} live /> : null}
      {Array.isArray(list) ? (
        <>
          {list.length === 0 ? <p>No saved addresses yet.</p> : null}
          <ul className="flex flex-col gap-3">
            {list.map((a) => (
              <li key={a.id} className="flex flex-col gap-2 rounded-sm border border-border p-3">
                <div className="flex flex-wrap items-center gap-2">
                  <strong>{a.name}</strong>
                  {a.isDefault ? <Badge>Default</Badge> : null}
                </div>
                <p className="text-text-secondary">
                  {[a.street, a.landmark, a.municipality, a.district, a.province]
                    .filter(Boolean)
                    .join(', ')}
                  <br />
                  {a.phone}
                </p>
                <div className="flex flex-wrap gap-2">
                  <Button variant="quiet" onClick={() => open(a)}>
                    Edit
                  </Button>
                  {a.isDefault ? null : (
                    <Button variant="quiet" onClick={() => void makeDefault(a.id)}>
                      Make default
                    </Button>
                  )}
                  <Button variant="quiet" onClick={() => setRemoving(a)}>
                    Remove
                  </Button>
                </div>
              </li>
            ))}
          </ul>
          {editing ? (
            <form onSubmit={(e) => void onSave(e)} className="flex max-w-sm flex-col gap-4">
              <h2 className="text-lg font-semibold">
                {editing === 'new' ? 'New address' : 'Change address'}
              </h2>
              <AddressFields value={form} onChange={setForm} />
              <div className="flex gap-2">
                <Button type="submit" variant="primary" loading={busy}>
                  Save address
                </Button>
                <Button type="button" variant="quiet" onClick={() => setEditing(null)}>
                  Cancel
                </Button>
              </div>
            </form>
          ) : (
            <Button className="self-start" onClick={() => open(null)}>
              Add an address
            </Button>
          )}
        </>
      ) : null}
      <ConfirmDialog
        open={removing !== null}
        onOpenChange={(next) => !next && setRemoving(null)}
        title="Remove this address?"
        description={removing ? `${removing.street}, ${removing.district}` : ''}
        confirmLabel="Remove address"
        cancelLabel="Keep address"
        onConfirm={remove}
      />
    </div>
  );
}
