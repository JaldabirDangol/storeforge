import {
  Badge,
  Banner,
  Button,
  Input,
  PageHeader,
  Select,
  Skeleton,
  Textarea,
  useToast,
} from '@storeforge/ui';
import { useState } from 'react';
import type { ApiResult, Category, Collection } from '../catalog/api';
import { useCatalogApi } from '../catalog/catalog-context';
import { loadAllCategories } from '../catalog/categories-tree';
import { useResource } from '../catalog/use-resource';
import { useSettingsApi, type Homepage } from './api';
import { SaveFailure, failureOf, type Failure } from './save-failure';

type Section = Homepage['sections'][number];
type Type = Section['type'];

const MAX_SECTIONS = 12;

const NAMES: Record<Type, string> = {
  hero: 'Hero',
  categories: 'Category row',
  latest: 'New arrivals',
  products: 'Products from a category',
  collection: 'Collection',
  sale: 'Flash sales',
  banner: 'Banner',
  text: 'Text',
};
/** A second one of these would only repeat the first. */
const ONCE: Type[] = ['hero', 'sale', 'categories', 'latest'];

function blank(type: Type, id: string): Section {
  const base = { id, hidden: false };
  switch (type) {
    case 'hero':
      return { ...base, type, title: null, text: null };
    case 'sale':
    case 'categories':
    case 'latest':
      return { ...base, type, title: null };
    case 'products':
      return { ...base, type, title: null, category: null };
    case 'collection':
      return { ...base, type, title: null, collection: null };
    case 'banner':
      return { ...base, type, title: '', text: null, linkLabel: null, href: null };
    case 'text':
      return { ...base, type, title: null, body: '' };
  }
}

/** The order and words of the shop's home page. */
export function HomepagePage() {
  const api = useSettingsApi();
  const catalog = useCatalogApi();
  const me = useResource(() => api.me(), 'me');
  const header = (
    <PageHeader
      title="Home page"
      description="Choose what shoppers see first. Sections show in this order."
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
        <Banner tone="info" title="The home page is not available to your role">
          Only the store owner and admins can change the home page.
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
  const resource = useResource(() => api.getHomepage(), 'the home page');
  const categories = useResource(loadCategories, 'categories');
  const collections = useResource(loadCollections, 'collections');
  const { state, retry } = resource;
  if (state.status === 'loading') {
    return (
      <div role="status" aria-label="Loading the home page">
        <Skeleton className="h-40 w-full" />
      </div>
    );
  }
  if (state.status === 'error') {
    return (
      <Banner
        tone="danger"
        title="We could not load the home page"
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
  saved: Homepage;
  etag: string;
  categories: Category[];
  collections: Collection[];
  onSaved: () => unknown;
}) {
  const api = useSettingsApi();
  const toast = useToast();
  const [sections, setSections] = useState<Section[]>(saved.sections);
  const [adding, setAdding] = useState<Type>('banner');
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<Failure | null>(null);
  const [tried, setTried] = useState(false);

  const change = (id: string, patch: Partial<Section>) =>
    setSections((all) => all.map((s) => (s.id === id ? ({ ...s, ...patch } as Section) : s)));
  const move = (from: number, by: -1 | 1) =>
    setSections((all) => {
      const next = [...all];
      const [moved] = next.splice(from, 1);
      next.splice(from + by, 0, moved!);
      return next;
    });

  const offered = (Object.keys(NAMES) as Type[]).filter(
    (type) => !ONCE.includes(type) || !sections.some((s) => s.type === type),
  );
  const chosen = offered.includes(adding) ? adding : offered[0]!;

  const missing = (s: Section) =>
    (s.type === 'banner' && !s.title.trim()) || (s.type === 'text' && !s.body.trim());

  async function save(next: Section[] | null) {
    setFailure(null);
    setTried(true);
    if (next?.some(missing)) return;
    setBusy(true);
    const result = await api.saveHomepage({ sections: next }, etag);
    setBusy(false);
    if (!result.ok) {
      setFailure(failureOf(result));
      return;
    }
    toast.show({ tone: 'success', title: next ? 'Home page saved' : 'Standard layout restored' });
    await onSaved();
  }

  const text = (
    section: Section,
    key: string,
    label: string,
    options: { max: number; helper?: string; required?: boolean },
  ) => {
    const value = (section as unknown as Record<string, string | null>)[key] ?? '';
    return (
      <Input
        label={label}
        value={value}
        maxLength={options.max}
        required={options.required}
        helper={options.helper}
        error={tried && options.required && !value.trim() ? 'Enter a heading.' : undefined}
        onChange={(e) =>
          change(section.id, {
            [key]: e.target.value === '' && !options.required ? null : e.target.value,
          } as Partial<Section>)
        }
      />
    );
  };

  return (
    <div className="flex max-w-200 flex-col gap-4">
      {failure ? <SaveFailure failure={failure} onReload={() => void onSaved()} /> : null}
      <ul className="flex flex-col gap-3">
        {sections.map((section, i) => (
          <li
            key={section.id}
            aria-label={`${NAMES[section.type]}, position ${i + 1}`}
            className="flex flex-col gap-3 rounded-md border border-border bg-surface p-4"
          >
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="mr-auto font-semibold">{NAMES[section.type]}</h2>
              {section.hidden ? <Badge tone="neutral">Hidden</Badge> : null}
              <Button variant="quiet" disabled={busy || i === 0} onClick={() => move(i, -1)}>
                Move up
              </Button>
              <Button
                variant="quiet"
                disabled={busy || i === sections.length - 1}
                onClick={() => move(i, 1)}
              >
                Move down
              </Button>
              <Button
                variant="quiet"
                disabled={busy}
                onClick={() => change(section.id, { hidden: !section.hidden })}
              >
                {section.hidden ? 'Show' : 'Hide'}
              </Button>
              <Button
                variant="quiet"
                disabled={busy}
                onClick={() => setSections((all) => all.filter((s) => s.id !== section.id))}
              >
                Remove
              </Button>
            </div>
            {text(section, 'title', 'Heading', {
              max: 80,
              required: section.type === 'banner',
              helper: section.type === 'banner' ? undefined : 'Empty uses the standard heading.',
            })}
            {section.type === 'hero' ? text(section, 'text', 'Line below it', { max: 200 }) : null}
            {section.type === 'products' ? (
              <Select
                label="Category"
                value={section.category ?? ''}
                placeholder="First category with products"
                options={categories
                  .filter((c) => c.published)
                  .map((c) => ({ value: c.slug, label: c.name }))}
                onChange={(e) => change(section.id, { category: e.target.value || null })}
              />
            ) : null}
            {section.type === 'collection' ? (
              <Select
                label="Which collection"
                value={section.collection ?? ''}
                placeholder="Choose a collection"
                helper="A section without a collection, or with a hidden one, is not shown."
                options={collections
                  .filter((c) => c.published)
                  .map((c) => ({ value: c.slug, label: c.name }))}
                onChange={(e) => change(section.id, { collection: e.target.value || null })}
              />
            ) : null}
            {section.type === 'banner' ? (
              <>
                {text(section, 'text', 'Text', { max: 200 })}
                {text(section, 'href', 'Link', {
                  max: 500,
                  helper: 'A page of your shop such as /c/shawls, or an https:// address.',
                })}
                {text(section, 'linkLabel', 'Button label', { max: 40 })}
              </>
            ) : null}
            {section.type === 'text' ? (
              <Textarea
                label="Text"
                required
                value={section.body}
                maxLength={2000}
                error={tried && !section.body.trim() ? 'Enter some text.' : undefined}
                onChange={(e) => change(section.id, { body: e.target.value })}
              />
            ) : null}
          </li>
        ))}
      </ul>
      {sections.length === 0 ? (
        <p className="text-text-secondary">No sections. The home page will be empty.</p>
      ) : null}
      <div className="flex flex-wrap items-end gap-2">
        <Select
          label="New section"
          value={chosen}
          options={offered.map((type) => ({ value: type, label: NAMES[type] }))}
          onChange={(e) => setAdding(e.target.value as Type)}
        />
        <Button
          disabled={busy || sections.length >= MAX_SECTIONS}
          onClick={() => {
            setTried(false);
            setSections((all) => [...all, blank(chosen, `s-${Date.now().toString(36)}`)]);
          }}
        >
          Add section
        </Button>
      </div>
      <div className="flex flex-wrap justify-end gap-2 border-t border-border pt-4">
        {saved.custom ? (
          <Button variant="quiet" disabled={busy} onClick={() => void save(null)}>
            Restore the standard layout
          </Button>
        ) : null}
        <Button variant="primary" loading={busy} onClick={() => void save(sections)}>
          Save home page
        </Button>
      </div>
    </div>
  );
}
