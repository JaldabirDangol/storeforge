import {
  Banner,
  Button,
  Input,
  PageHeader,
  RadioGroup,
  Select,
  Skeleton,
  useToast,
} from '@storeforge/ui';
import { useState } from 'react';
import type { ApiResult, Category, Collection } from '../catalog/api';
import { useCatalogApi } from '../catalog/catalog-context';
import { loadAllCategories } from '../catalog/categories-tree';
import { useResource } from '../catalog/use-resource';
import { useSettingsApi, type Menu } from './api';
import { SaveFailure, failureOf, type Failure } from './save-failure';

type MenuLink = Menu['footer'][number];
/** A link being edited; the id only keeps React's rows apart. */
type Row = MenuLink & { id: number };

const MAX_HEADER = 8;
const MAX_FOOTER = 12;
const MAX_LABEL = 60;
const MAX_HREF = 500;
/** The API's rule: a path on the shop or an https address; never `//host` or `javascript:`. */
const HREF = /^(\/(?![/\\])[^\s\\]*|https:\/\/[^\s\\]+)$/;
const CUSTOM = 'custom';

let lastId = 0;
const row = (link: MenuLink): Row => ({ ...link, id: ++lastId });

const labelError = (link: MenuLink) => (link.label.trim() ? undefined : 'Enter a label.');

function hrefError(link: MenuLink) {
  const href = link.href.trim();
  if (!href) return 'Enter an address.';
  return HREF.test(href)
    ? undefined
    : 'Use a path of your shop such as /c/shawls, or an https:// address, without spaces.';
}

const valid = (rows: Row[]) => rows.every((r) => !labelError(r) && !hrefError(r));
const cleaned = (rows: Row[]): MenuLink[] =>
  rows.map((r) => ({ label: r.label.trim(), href: r.href.trim() }));

/** The links in the shop's header and footer. */
export function MenuPage() {
  const api = useSettingsApi();
  const catalog = useCatalogApi();
  const me = useResource(() => api.me(), 'me');
  const header = (
    <PageHeader
      title="Menu"
      description="Choose the links at the top and bottom of your shop."
      actions={
        <a href="/" target="_blank" rel="noreferrer" className="text-sm underline">
          View the shop
        </a>
      }
    />
  );

  if (me.state.status === 'ready' && !me.state.data.permissions.includes('settings:manage')) {
    return (
      <>
        {header}
        <Banner tone="info" title="The menu is not available to your role">
          Only the store owner and admins can change the menu.
        </Banner>
      </>
    );
  }
  return (
    <>
      {header}
      {me.state.status === 'ready' ? (
        <Loaded
          loadCategories={() => loadAllCategories(catalog)}
          loadCollections={() => catalog.listCollections()}
        />
      ) : me.state.status === 'error' ? (
        <Banner tone="danger" title="We could not load your account">
          {me.state.error.message} <Button onClick={me.retry}>Try again</Button>
        </Banner>
      ) : (
        <Skeleton className="h-40 w-full" />
      )}
    </>
  );
}

function Loaded({
  loadCategories,
  loadCollections,
}: {
  loadCategories: () => ReturnType<typeof loadAllCategories>;
  loadCollections: () => Promise<ApiResult<{ items: Collection[] }>>;
}) {
  const api = useSettingsApi();
  const resource = useResource(() => api.getMenu(), 'the menu');
  const categories = useResource(loadCategories, 'categories');
  const collections = useResource(loadCollections, 'collections');
  const { state, retry } = resource;
  if (state.status === 'loading') {
    return (
      <div role="status" aria-label="Loading the menu">
        <Skeleton className="h-40 w-full" />
      </div>
    );
  }
  if (state.status === 'error') {
    return (
      <Banner
        tone="danger"
        title="We could not load the menu"
        action={<Button onClick={retry}>Try again</Button>}
      >
        {state.error.message}
      </Banner>
    );
  }
  return (
    <Editor
      // A new version from the server starts the form again.
      key={state.etag}
      saved={state.data}
      etag={state.etag ?? '"0"'}
      categories={categories.state.status === 'ready' ? categories.state.data : []}
      collections={collections.state.status === 'ready' ? collections.state.data.items : []}
      onSaved={resource.reload}
    />
  );
}

function Editor({
  saved,
  etag,
  categories,
  collections,
  onSaved,
}: {
  saved: Menu;
  etag: string;
  categories: Category[];
  collections: Collection[];
  onSaved: () => unknown;
}) {
  const api = useSettingsApi();
  const toast = useToast();
  const [own, setOwn] = useState(saved.header !== null);
  const [header, setHeader] = useState<Row[]>(() => (saved.header ?? []).map(row));
  const [footer, setFooter] = useState<Row[]>(() => saved.footer.map(row));
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<Failure | null>(null);
  const [tried, setTried] = useState(false);

  const emptyHeader = own && header.length === 0;

  async function save() {
    setFailure(null);
    setTried(true);
    if (emptyHeader || (own && !valid(header)) || !valid(footer)) return;
    setBusy(true);
    const result = await api.saveMenu(
      { header: own ? cleaned(header) : null, footer: cleaned(footer) },
      etag,
    );
    setBusy(false);
    if (!result.ok) {
      setFailure(failureOf(result));
      return;
    }
    toast.show({ tone: 'success', title: 'Menu saved' });
    await onSaved();
  }

  const sources = { categories, collections, busy, tried };

  return (
    <div className="flex max-w-200 flex-col gap-4">
      {failure ? <SaveFailure failure={failure} onReload={() => void onSaved()} /> : null}
      <section aria-label="Header links" className="flex flex-col gap-3">
        <h2 className="font-semibold">Header</h2>
        <RadioGroup
          legend="What the header shows"
          name="header-mode"
          value={own ? 'own' : 'categories'}
          onValueChange={(value) => setOwn(value === 'own')}
          options={[
            { value: 'categories', label: 'Show my top categories', disabled: busy },
            { value: 'own', label: 'Use my own links', disabled: busy },
          ]}
        />
        {own ? (
          <Links name="Header" rows={header} setRows={setHeader} max={MAX_HEADER} {...sources} />
        ) : null}
        {tried && emptyHeader ? (
          <p role="alert" className="text-sm text-danger">
            Add at least one header link, or show your top categories.
          </p>
        ) : null}
      </section>
      <section
        aria-label="Footer links"
        className="flex flex-col gap-3 border-t border-border pt-4"
      >
        <h2 className="font-semibold">Footer</h2>
        <p className="text-text-secondary">Extra links at the bottom of every page.</p>
        <Links name="Footer" rows={footer} setRows={setFooter} max={MAX_FOOTER} {...sources} />
      </section>
      <div className="flex flex-wrap items-center justify-end gap-2 border-t border-border pt-4">
        {tried && ((own && !valid(header)) || !valid(footer)) ? (
          <p role="alert" className="mr-auto text-sm text-danger">
            Fix the marked links, then save again.
          </p>
        ) : null}
        <Button variant="primary" loading={busy} onClick={() => void save()}>
          Save menu
        </Button>
      </div>
    </div>
  );
}

function Links({
  name,
  rows,
  setRows,
  max,
  categories,
  collections,
  busy,
  tried,
}: {
  name: 'Header' | 'Footer';
  rows: Row[];
  setRows: (update: (rows: Row[]) => Row[]) => void;
  max: number;
  categories: Category[];
  collections: Collection[];
  busy: boolean;
  tried: boolean;
}) {
  const [adding, setAdding] = useState(CUSTOM);
  const offered = [
    {
      group: 'Categories',
      links: categories
        .filter((c) => c.published)
        .map((c) => ({ label: c.name, href: `/c/${c.slug}` })),
    },
    {
      group: 'Collections',
      links: collections
        .filter((c) => c.published)
        .map((c) => ({ label: c.name, href: `/collections/${c.slug}` })),
    },
  ];

  const change = (id: number, patch: Partial<MenuLink>) =>
    setRows((all) => all.map((r) => (r.id === id ? { ...r, ...patch } : r)));
  const move = (from: number, by: -1 | 1) =>
    setRows((all) => {
      const next = [...all];
      const [moved] = next.splice(from, 1);
      next.splice(from + by, 0, moved!);
      return next;
    });
  const add = () => {
    const found = offered.flatMap((o) => o.links).find((l) => l.href === adding);
    const link = found
      ? { label: found.label.slice(0, MAX_LABEL), href: found.href }
      : { label: '', href: '' };
    setRows((all) => [...all, row(link)]);
  };

  return (
    <>
      <ul className="flex flex-col gap-3">
        {rows.map((link, i) => (
          <li
            key={link.id}
            aria-label={`${name} link ${i + 1}`}
            className="flex flex-col gap-3 rounded-md border border-border bg-surface p-4"
          >
            <div className="grid gap-3 sm:grid-cols-2">
              <Input
                label="Label"
                required
                value={link.label}
                maxLength={MAX_LABEL}
                error={tried ? labelError(link) : undefined}
                onChange={(e) => change(link.id, { label: e.target.value })}
              />
              <Input
                label="Address"
                required
                value={link.href}
                maxLength={MAX_HREF}
                error={tried ? hrefError(link) : undefined}
                onChange={(e) => change(link.id, { href: e.target.value })}
              />
            </div>
            <div className="flex flex-wrap justify-end gap-2">
              <Button variant="quiet" disabled={busy || i === 0} onClick={() => move(i, -1)}>
                Move up
              </Button>
              <Button
                variant="quiet"
                disabled={busy || i === rows.length - 1}
                onClick={() => move(i, 1)}
              >
                Move down
              </Button>
              <Button
                variant="quiet"
                disabled={busy}
                onClick={() => setRows((all) => all.filter((r) => r.id !== link.id))}
              >
                Remove
              </Button>
            </div>
          </li>
        ))}
      </ul>
      {rows.length === 0 ? <p className="text-text-secondary">No links yet.</p> : null}
      <div className="flex flex-wrap items-end gap-2">
        <Select
          label={`New ${name.toLowerCase()} link`}
          value={adding}
          onChange={(e) => setAdding(e.target.value)}
        >
          <option value={CUSTOM}>Typed by hand</option>
          {offered.map(({ group, links }) =>
            links.length ? (
              <optgroup key={group} label={group}>
                {links.map((l) => (
                  <option key={l.href} value={l.href}>
                    {l.label}
                  </option>
                ))}
              </optgroup>
            ) : null,
          )}
        </Select>
        <Button disabled={busy || rows.length >= max} onClick={add}>
          Add {name.toLowerCase()} link
        </Button>
        {rows.length >= max ? (
          <p className="text-sm text-text-secondary">You can have up to {max} links here.</p>
        ) : null}
      </div>
    </>
  );
}
