import {
  Banner,
  Button,
  PageHeader,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeaderCell,
  TableRow,
  buttonVariants,
} from '@storeforge/ui';
import { Link } from '@tanstack/react-router';
import { useState } from 'react';
import { useResource } from '../catalog/use-resource';
import { useBulkApi, type BulkApi, type ProductImportResult } from './api';

const count = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;

/** CSV import with a check before it writes, and the export of the same columns. */
export function ImportPage({ api: injected }: { api?: BulkApi }) {
  const api = useBulkApi(injected);
  const me = useResource(() => api.me(), 'me');
  const [file, setFile] = useState<{ name: string; csv: string } | null>(null);
  const [result, setResult] = useState<ProductImportResult | null>(null);
  const [failure, setFailure] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function run(dryRun: boolean) {
    if (!file) return;
    setBusy(true);
    setFailure(null);
    const r = await api.importProducts(file.csv, dryRun);
    setBusy(false);
    if (r.ok) setResult(r.data);
    else setFailure(r.status === 413 ? 'The file is too large. Split it.' : r.message);
  }

  const permissions = me.state.status === 'ready' ? me.state.data.permissions : null;
  if (permissions && !permissions.includes('products:read')) {
    return (
      <>
        <PageHeader title="Import and export" />
        <Banner tone="info" title="Products are not available to your role">
          Ask the store owner for the Manager role.
        </Banner>
      </>
    );
  }
  const ready = result && result.dryRun && result.errors.length === 0;

  return (
    <div className="flex max-w-3xl flex-col gap-4">
      <PageHeader
        title="Import and export"
        description="Add or change many products with a spreadsheet saved as CSV."
        actions={<Link to="/admin/bulk-edit">Bulk edit prices and stock</Link>}
      />
      <p>
        <a
          href="/api/v1/admin/bulk/products/export"
          download
          className={buttonVariants({ variant: 'secondary' })}
        >
          Export products
        </a>
      </p>
      <ul className="list-disc pl-5 text-sm text-text-secondary">
        <li>Use the export as your template: one row per variant, the same handle per product.</li>
        <li>A new handle (or none) makes a draft product. A known handle updates that product.</li>
        <li>An empty cell leaves the value as it is.</li>
        <li>
          <strong>stock</strong> is the counted total and replaces what is in stock now. Leave it
          empty unless you counted.
        </li>
        <li>If any row is wrong, nothing is imported.</li>
      </ul>
      <label className="flex flex-col gap-1 font-medium">
        CSV file
        <input
          type="file"
          accept=".csv,text/csv"
          onChange={(e) => {
            const chosen = e.target.files?.[0];
            setResult(null);
            setFailure(null);
            setFile(null);
            if (chosen) void chosen.text().then((csv) => setFile({ name: chosen.name, csv }));
          }}
        />
      </label>
      <div className="flex gap-2">
        <Button disabled={!file || busy} onClick={() => void run(true)}>
          Check file
        </Button>
        <Button variant="primary" disabled={!ready || busy} onClick={() => void run(false)}>
          Import
        </Button>
      </div>
      {failure ? (
        <Banner tone="danger" title="Could not read the file">
          {failure}
        </Banner>
      ) : null}
      {result && result.errors.length === 0 ? (
        <Banner
          tone={result.applied ? 'success' : 'info'}
          title={result.applied ? 'Imported' : 'The file is fine. Nothing is imported yet.'}
        >
          {count(result.rows, 'row')}: {count(result.productsCreated, 'new product')},{' '}
          {count(result.productsUpdated, 'product')} changed.
        </Banner>
      ) : null}
      {result && result.errors.length > 0 ? (
        <>
          <Banner tone="danger" title="Nothing was imported">
            Fix these rows and choose the file again.
          </Banner>
          <Table caption="Problems in the file">
            <TableHead>
              <TableRow>
                <TableHeaderCell>Row</TableHeaderCell>
                <TableHeaderCell>Column</TableHeaderCell>
                <TableHeaderCell>Problem</TableHeaderCell>
              </TableRow>
            </TableHead>
            <TableBody>
              {result.errors.map((error, i) => (
                <TableRow key={i}>
                  <TableCell numeric>{error.row}</TableCell>
                  <TableCell>{error.column}</TableCell>
                  <TableCell>{error.message}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </>
      ) : null}
    </div>
  );
}
