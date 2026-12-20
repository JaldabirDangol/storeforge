import {
  Badge,
  Banner,
  Button,
  Checkbox,
  ConfirmDialog,
  Dialog,
  EmptyState,
  Input,
  PageHeader,
  Skeleton,
  Textarea,
  useToast,
} from '@storeforge/ui';
import { useState, type FormEvent } from 'react';
import type { Collection, ProductSummary } from './api';
import { useCatalogAccess, useCatalogApi } from './catalog-context';
import { useResource } from './use-resource';

const MAX_PRODUCTS = 48;

/** Hand-picked groups of products, each with its own page in the shop. */
export function CollectionList() {
  const api = useCatalogApi();
  const access = useCatalogAccess();
  const toast = useToast();
  const { state, reload, retry } = useResource(() => api.listCollections(), 'collections');
  const [editing, setEditing] = useState<Collection | 'new' | null>(null);
  const [deleting, setDeleting] = useState<Collection | null>(null);
  const canWrite = access.canWrite;

  const add = canWrite ? (
    <Button variant="primary" onClick={() => setEditing('new')}>
      Add collection
    </Button>
  ) : null;

  return (
    <>
      <PageHeader
        title="Collections"
        description="Pick products by hand, such as “Winter picks”, and show them on the home page."
        actions={add}
      />
      {state.status === 'loading' ? (
        <div role="status" aria-label="Loading collections">
          <Skeleton className="h-40 w-full" />
        </div>
      ) : state.status === 'error' ? (
        <Banner
          tone="danger"
          title="We could not load collections"
          action={<Button onClick={retry}>Try again</Button>}
        >
          {state.error.message}
        </Banner>
      ) : state.data.items.length === 0 ? (
        <EmptyState title="No collections yet" action={add ?? undefined}>
          Make one, choose its products, then add it to the home page.
        </EmptyState>
      ) : (
        <ul className="flex flex-col gap-3">
          {state.data.items.map((c) => (
            <li
              key={c.id}
              aria-label={c.name}
              className="flex flex-wrap items-center gap-3 rounded-md border border-border bg-surface p-4"
            >
              <div className="mr-auto min-w-0">
                <p className="font-semibold">{c.name}</p>
                <p className="text-sm text-text-secondary">
                  {c.products.length} {c.products.length === 1 ? 'product' : 'products'} ·
                  /collections/{c.slug}
                </p>
              </div>
              <Badge tone={c.published ? 'success' : 'neutral'}>
                {c.published ? 'Shown' : 'Hidden'}
              </Badge>
              {canWrite ? (
                <>
                  <Button variant="quiet" onClick={() => setEditing(c)}>
                    Edit
                  </Button>
                  <Button variant="quiet" onClick={() => setDeleting(c)}>
                    Delete
                  </Button>
                </>
              ) : null}
            </li>
          ))}
        </ul>
      )}

      {editing ? (
        <CollectionDialog
          collection={editing === 'new' ? null : editing}
          onClose={() => setEditing(null)}
          onSaved={() => {
            setEditing(null);
            void reload();
          }}
        />
      ) : null}
      <ConfirmDialog
        open={deleting !== null}
        onOpenChange={(open) => !open && setDeleting(null)}
        title={`Delete “${deleting?.name ?? ''}”?`}
        description="The collection and its page are removed. The products stay."
        confirmLabel="Delete collection"
        cancelLabel="Keep collection"
        errorMessage="That did not work. Try again."
        onConfirm={async () => {
          if (!deleting) return;
          const result = await api.deleteCollection(deleting.id);
          if (!result.ok) throw new Error(result.code);
          toast.show({ tone: 'success', title: `“${deleting.name}” was deleted` });
          await reload();
        }}
      />
    </>
  );
}

type Member = Pick<ProductSummary, 'id' | 'title'>;

function CollectionDialog({
  collection,
  onClose,
  onSaved,
}: {
  collection: Collection | null;
  onClose: () => void;
  onSaved: () => void;
}) {
  const api = useCatalogApi();
  const [name, setName] = useState(collection?.name ?? '');
  const [description, setDescription] = useState(collection?.description ?? '');
  const [published, setPublished] = useState(collection?.published ?? true);
  const [members, setMembers] = useState<Member[]>(collection?.products ?? []);
  const [query, setQuery] = useState('');
  const [matches, setMatches] = useState<Member[] | null>(null);
  const [nameError, setNameError] = useState<string | undefined>(undefined);
  const [failure, setFailure] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  async function find() {
    const result = await api.listProducts({ q: query.trim(), limit: 10 });
    setMatches(result.ok ? result.data.data.map(({ id, title }) => ({ id, title })) : []);
  }

  const move = (from: number, by: -1 | 1) =>
    setMembers((all) => {
      const next = [...all];
      const [moved] = next.splice(from, 1);
      next.splice(from + by, 0, moved!);
      return next;
    });

  async function submit(event: FormEvent) {
    event.preventDefault();
    setFailure(null);
    if (!name.trim()) {
      setNameError('Enter a name.');
      return;
    }
    setSaving(true);
    const body = {
      name: name.trim(),
      description: description.trim() || null,
      published,
      productIds: members.map((m) => m.id),
    };
    const result = collection
      ? await api.updateCollection(collection.id, body)
      : await api.createCollection(body);
    setSaving(false);
    if (!result.ok) {
      setFailure(result.message);
      return;
    }
    onSaved();
  }

  const formId = 'collection-form';
  return (
    <Dialog
      open
      onOpenChange={(open) => !open && !saving && onClose()}
      title={collection ? `Edit “${collection.name}”` : 'Add collection'}
      dismissible={!saving}
      footer={
        <>
          <Button disabled={saving} onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" form={formId} variant="primary" loading={saving}>
            Save collection
          </Button>
        </>
      }
    >
      <form id={formId} noValidate onSubmit={(e) => void submit(e)} className="flex flex-col gap-3">
        {failure ? (
          <p role="alert" className="text-sm text-danger">
            {failure}
          </p>
        ) : null}
        <Input
          label="Name"
          required
          value={name}
          maxLength={80}
          error={nameError}
          onChange={(e) => setName(e.target.value)}
        />
        <Textarea
          label="Description"
          value={description}
          maxLength={500}
          onChange={(e) => setDescription(e.target.value)}
        />
        <Checkbox
          label="Show this collection in the shop"
          checked={published}
          onChange={(e) => setPublished(e.target.checked)}
        />
        <fieldset className="flex flex-col gap-2">
          <legend className="font-semibold">
            Products ({members.length} of {MAX_PRODUCTS})
          </legend>
          <p className="text-sm text-text-secondary">Only published products show in the shop.</p>
          <ol className="flex flex-col gap-1">
            {members.map((m, i) => (
              <li key={m.id} aria-label={m.title} className="flex items-center gap-1">
                <span className="mr-auto min-w-0 truncate">{m.title}</span>
                <Button variant="quiet" disabled={i === 0} onClick={() => move(i, -1)}>
                  Up
                </Button>
                <Button
                  variant="quiet"
                  disabled={i === members.length - 1}
                  onClick={() => move(i, 1)}
                >
                  Down
                </Button>
                <Button
                  variant="quiet"
                  onClick={() => setMembers((all) => all.filter((x) => x.id !== m.id))}
                >
                  Remove
                </Button>
              </li>
            ))}
          </ol>
          <div className="flex items-end gap-2">
            <Input
              label="Find products"
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              onKeyDown={(e) => {
                if (e.key !== 'Enter') return;
                e.preventDefault();
                void find();
              }}
            />
            <Button onClick={() => void find()}>Search</Button>
          </div>
          {matches ? (
            <ul aria-label="Search results" className="flex flex-col gap-1">
              {matches.length === 0 ? (
                <li className="text-sm text-text-secondary">No products found.</li>
              ) : null}
              {matches.map((p) => {
                const added = members.some((m) => m.id === p.id);
                return (
                  <li key={p.id} aria-label={p.title} className="flex items-center gap-2">
                    <span className="mr-auto min-w-0 truncate">{p.title}</span>
                    <Button
                      variant="quiet"
                      disabled={added || members.length >= MAX_PRODUCTS}
                      onClick={() => setMembers((all) => [...all, p])}
                    >
                      {added ? 'Added' : 'Add'}
                    </Button>
                  </li>
                );
              })}
            </ul>
          ) : null}
        </fieldset>
      </form>
    </Dialog>
  );
}
