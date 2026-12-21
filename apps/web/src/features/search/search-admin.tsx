/** What shoppers searched for, and the words the shop treats as the same. */
import {
  Banner,
  Button,
  Input,
  PageHeader,
  Select,
  Skeleton,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeaderCell,
  TableRow,
} from '@storeforge/ui';
import { useState, type FormEvent } from 'react';
import { ErrorMessage } from '../catalog/product-list';
import { useResource } from '../catalog/use-resource';
import { useSearchApi, type SearchReport } from './api';

export function SearchAdmin() {
  const api = useSearchApi();
  const me = useResource(() => api.me(), 'me');
  const permissions = me.state.status === 'ready' ? me.state.data.permissions : null;
  if (permissions && !permissions.includes('products:read')) {
    return (
      <>
        <PageHeader title="Search" />
        <Banner tone="info" title="Search reports are not available to your role">
          Ask the store owner for the Manager role.
        </Banner>
      </>
    );
  }
  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title="Search"
        description="What shoppers look for in your shop. Only the words and the day are kept, never who searched."
      />
      <Synonyms canWrite={permissions?.includes('products:write') === true} />
      <Report />
    </div>
  );
}

function Synonyms({ canWrite }: { canWrite: boolean }) {
  const api = useSearchApi();
  const { state, retry, reload } = useResource(() => api.synonyms(), 'the synonyms');
  const [text, setText] = useState('');
  const [error, setError] = useState<string>();
  const [busy, setBusy] = useState(false);

  async function add(event: FormEvent) {
    event.preventDefault();
    const terms = text
      .split(',')
      .map((t) => t.trim())
      .filter(Boolean);
    if (terms.length < 2) return setError('Enter at least two words, separated by commas.');
    setBusy(true);
    const result = await api.addSynonym(terms);
    setBusy(false);
    if (!result.ok) return setError(result.message);
    setError(undefined);
    setText('');
    await reload();
  }

  async function remove(id: string) {
    const result = await api.removeSynonym(id);
    if (!result.ok) return setError(result.message);
    await reload();
  }

  return (
    <section aria-labelledby="synonyms" className="flex max-w-200 flex-col gap-3">
      <h2 id="synonyms" className="text-lg font-semibold">
        Words that mean the same
      </h2>
      <p>A search for any word of a group also finds the others, for example “sofa, couch”.</p>
      {canWrite ? (
        <form noValidate onSubmit={(e) => void add(e)} className="flex flex-wrap items-end gap-3">
          <Input
            label="New group"
            value={text}
            maxLength={400}
            helper="Separate the words with commas."
            error={error}
            onChange={(e) => setText(e.target.value)}
          />
          <Button type="submit" variant="primary" loading={busy}>
            Add group
          </Button>
        </form>
      ) : null}
      {state.status === 'loading' ? <Skeleton className="h-16 w-full" /> : null}
      {state.status === 'error' ? (
        <div>
          <ErrorMessage error={state.error} what="the synonyms" />
          <Button onClick={retry}>Try again</Button>
        </div>
      ) : null}
      {state.status === 'ready' ? (
        state.data.items.length === 0 ? (
          <p>No groups yet.</p>
        ) : (
          <ul className="flex flex-col gap-2">
            {state.data.items.map((group) => (
              <li key={group.id} className="flex items-center justify-between gap-3">
                <span>{group.terms.join(', ')}</span>
                {canWrite ? (
                  <Button
                    aria-label={`Remove ${group.terms.join(', ')}`}
                    onClick={() => void remove(group.id)}
                  >
                    Remove
                  </Button>
                ) : null}
              </li>
            ))}
          </ul>
        )
      ) : null}
    </section>
  );
}

function Report() {
  const api = useSearchApi();
  const [days, setDays] = useState(30);
  const { state, retry } = useResource(() => api.report(days), String(days));
  return (
    <section aria-label="Searches" className="flex max-w-200 flex-col gap-4">
      <Select label="Period" value={String(days)} onChange={(e) => setDays(Number(e.target.value))}>
        <option value="7">Last 7 days</option>
        <option value="30">Last 30 days</option>
        <option value="90">Last 90 days</option>
      </Select>
      {state.status === 'loading' ? <Skeleton className="h-40 w-full" /> : null}
      {state.status === 'error' ? (
        <div>
          <ErrorMessage error={state.error} what="the searches" />
          <Button onClick={retry}>Try again</Button>
        </div>
      ) : null}
      {state.status === 'ready' ? (
        <>
          <Terms
            title="Searches that found nothing"
            note="Add a synonym, or a product, for what people could not find."
            rows={state.data.zeroResults}
          />
          <Terms title="Most frequent searches" rows={state.data.popular} />
        </>
      ) : null}
    </section>
  );
}

function Terms({
  title,
  note,
  rows,
}: {
  title: string;
  note?: string;
  rows: SearchReport['popular'];
}) {
  return (
    <div className="flex flex-col gap-2">
      <h2 className="text-lg font-semibold">{title}</h2>
      {note ? <p>{note}</p> : null}
      {rows.length === 0 ? (
        <p>None in this period.</p>
      ) : (
        <Table caption={title}>
          <TableHead>
            <TableRow>
              <TableHeaderCell>Search</TableHeaderCell>
              <TableHeaderCell>Times</TableHeaderCell>
              <TableHeaderCell>Last</TableHeaderCell>
            </TableRow>
          </TableHead>
          <TableBody>
            {rows.map((row) => (
              <TableRow key={row.term}>
                <TableCell>{row.term}</TableCell>
                <TableCell>{row.searches}</TableCell>
                <TableCell>{row.lastSearched}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      )}
    </div>
  );
}
