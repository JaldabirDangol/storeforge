/** The dashboard editor of the shop's text pages. */
import {
  Banner,
  Button,
  Checkbox,
  Input,
  PageHeader,
  Select,
  Skeleton,
  Textarea,
  useToast,
} from '@storeforge/ui';
import { useState } from 'react';
import { useResource } from '../catalog/use-resource';
import { failureOf, SaveFailure, type Failure } from '../settings/save-failure';
import { usePagesApi, type AdminStorePage, type StorePageSlug } from './api';

const PAGES: readonly { slug: StorePageSlug; label: string }[] = [
  { slug: 'privacy', label: 'Privacy policy' },
  { slug: 'terms', label: 'Terms of service' },
  { slug: 'returns', label: 'Returns and refunds' },
  { slug: 'about', label: 'About us' },
  { slug: 'contact', label: 'Contact us' },
];
/** The API refuses to publish a text that still holds this. */
const MARKER = '[REVIEW BEFORE PUBLISHING';
const TITLE_MAX = 120;
const BODY_MAX = 20_000;

export function PagesEditor() {
  const api = usePagesApi();
  const me = useResource(() => api.me(), 'me');
  const [slug, setSlug] = useState<StorePageSlug>('privacy');
  const header = (
    <PageHeader
      title="Pages"
      description="Your policies and information pages. Published pages are linked in the shop footer."
    />
  );

  if (me.state.status === 'ready' && !me.state.data.permissions.includes('settings:manage')) {
    return (
      <>
        {header}
        <Banner tone="info" title="Pages are not available to your role">
          Only the store owner and admins can change these pages.
        </Banner>
      </>
    );
  }
  return (
    <>
      {header}
      <div className="flex max-w-200 flex-col gap-4">
        <Select
          label="Page"
          value={slug}
          onChange={(e) => setSlug(e.target.value as StorePageSlug)}
        >
          {PAGES.map((p) => (
            <option key={p.slug} value={p.slug}>
              {p.label}
            </option>
          ))}
        </Select>
        {me.state.status === 'error' ? (
          <Banner tone="danger" title="We could not load your account">
            {me.state.error.message} <Button onClick={me.retry}>Try again</Button>
          </Banner>
        ) : me.state.status === 'ready' ? (
          <Loaded key={slug} slug={slug} />
        ) : (
          <Skeleton className="h-40 w-full" />
        )}
      </div>
    </>
  );
}

function Loaded({ slug }: { slug: StorePageSlug }) {
  const api = usePagesApi();
  const { state, retry, reload, replace } = useResource(() => api.getPage(slug), 'the page');
  if (state.status === 'loading') {
    return (
      <div role="status" aria-label="Loading the page">
        <Skeleton className="h-40 w-full" />
      </div>
    );
  }
  if (state.status === 'error') {
    return (
      <Banner
        tone="danger"
        title="We could not load this page"
        action={<Button onClick={retry}>Try again</Button>}
      >
        {state.error.message}
      </Banner>
    );
  }
  return (
    <Form
      key={state.etag}
      page={state.data}
      etag={state.etag ?? '"0"'}
      onSaved={replace}
      onReload={reload}
    />
  );
}

function Form({
  page,
  etag,
  onSaved,
  onReload,
}: {
  page: AdminStorePage;
  etag: string;
  onSaved: (page: AdminStorePage, etag: string | null) => void;
  onReload: () => Promise<void>;
}) {
  const api = usePagesApi();
  const toast = useToast();
  const [title, setTitle] = useState(page.title);
  const [body, setBody] = useState(page.body);
  const [published, setPublished] = useState(page.published);
  const [busy, setBusy] = useState(false);
  const [tried, setTried] = useState(false);
  const [failure, setFailure] = useState<Failure | null>(null);
  const unreviewed = body.includes(MARKER);

  async function save(event: React.FormEvent) {
    event.preventDefault();
    setTried(true);
    setFailure(null);
    if (!title.trim() || !body.trim() || (published && unreviewed)) return;
    setBusy(true);
    const result = await api.savePage(
      page.slug,
      { title: title.trim(), body: body.trim(), published },
      etag,
    );
    setBusy(false);
    if (!result.ok) return setFailure(failureOf(result));
    toast.show({ tone: 'success', title: published ? 'Page published' : 'Page saved as a draft' });
    onSaved(result.data, result.etag);
  }

  return (
    <form noValidate onSubmit={(e) => void save(e)} className="flex flex-col gap-4">
      {failure ? <SaveFailure failure={failure} onReload={() => void onReload()} /> : null}
      {unreviewed ? (
        <Banner tone="warning" title="Review this text before publishing it">
          It is a starting template, not legal advice. Check it, replace the parts in [brackets] and
          delete the first paragraph.
        </Banner>
      ) : null}
      <Input
        label="Title"
        required
        maxLength={TITLE_MAX}
        value={title}
        error={tried && !title.trim() ? 'Enter a title.' : undefined}
        onChange={(e) => setTitle(e.target.value)}
      />
      <Textarea
        label="Text"
        required
        rows={18}
        maxLength={BODY_MAX}
        value={body}
        helper="Plain text. Start a heading with “## ” and a list item with “- ”."
        error={tried && !body.trim() ? 'Enter some text.' : undefined}
        onChange={(e) => setBody(e.target.value)}
      />
      <Checkbox
        label="Show this page in the shop"
        checked={published}
        onChange={(e) => setPublished(e.target.checked)}
      />
      {tried && published && unreviewed ? (
        <p role="alert" className="text-sm text-danger">
          Delete the review paragraph before publishing, or untick the box to save a draft.
        </p>
      ) : null}
      <div className="flex justify-end">
        <Button type="submit" variant="primary" loading={busy}>
          Save page
        </Button>
      </div>
    </form>
  );
}
