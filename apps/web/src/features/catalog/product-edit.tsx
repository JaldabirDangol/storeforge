import { MAX_PRODUCT_OPTIONS } from '@storeforge/contracts';
import {
  Banner,
  Breadcrumbs,
  Button,
  ConfirmDialog,
  Money,
  PageHeader,
  Skeleton,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeaderCell,
  TableRow,
  useToast,
} from '@storeforge/ui';
import { Link, useNavigate } from '@tanstack/react-router';
import { useEffect, useRef, useState } from 'react';
import type { Product, ProductOption, ProductVariant } from './api';
import { useCatalogAccess, useCatalogApi } from './catalog-context';
import { loadAllCategories } from './categories-tree';
import { fieldMessage } from './messages';
import { cleanSpecifications, SpecificationFields, VideoField } from './product-extras';
import { ProductImages } from './product-images';
import { ReturnEligibility } from '../returns/return-eligibility';
import { comboLabel } from './options-variants-editor';
import {
  CategoryPicker,
  DetailsFields,
  Section,
  SeoFields,
  type DetailsErrors,
  type DetailsValues,
} from './product-fields';
import { ErrorMessage } from './product-list';
import { ProductStatusBadge, shortDate } from './status';
import { OptionDialog, VariantDialog } from './variant-dialogs';
import { useResource } from './use-resource';

export function ProductEdit({ productId }: { productId: string }) {
  const api = useCatalogApi();
  const access = useCatalogAccess();
  const { state, reload, retry, replace } = useResource(() => api.getProduct(productId), productId);

  const crumbs = (title: string) => (
    <Breadcrumbs
      items={[
        { label: 'Products', link: <Link to="/admin/products">Products</Link> },
        { label: title },
      ]}
    />
  );

  if (access.status === 'ready' && !access.canRead) {
    return (
      <>
        <PageHeader title="Product" breadcrumbs={crumbs('Product')} />
        <Banner tone="info" title="Products are not available to your role">
          Ask the store owner for the Manager role if you need to see or change products.
        </Banner>
      </>
    );
  }
  if (state.status === 'loading') {
    return (
      <>
        <PageHeader title="Product" breadcrumbs={crumbs('Loading…')} />
        <div role="status" aria-label="Loading product" className="flex flex-col gap-3">
          <Skeleton className="h-10 w-full max-w-120" />
          <Skeleton className="h-40 w-full" />
          <Skeleton className="h-40 w-full" />
        </div>
      </>
    );
  }
  if (state.status === 'error') {
    const notFound = state.error.status === 404;
    return (
      <>
        <PageHeader
          title={notFound ? 'Product not found' : 'Product'}
          breadcrumbs={crumbs('Product')}
        />
        <div role="alert" className="flex flex-col items-start gap-2 text-text-secondary">
          {notFound ? (
            <p>This product does not exist in your store. It may have been removed.</p>
          ) : (
            <ErrorMessage error={state.error} what="this product" />
          )}
          {notFound ? (
            <Link to="/admin/products" className="text-accent underline">
              Back to products
            </Link>
          ) : (
            <Button onClick={retry}>Try again</Button>
          )}
        </div>
      </>
    );
  }
  return (
    <Editor
      key={state.data.id}
      product={state.data}
      etag={state.etag ?? `"${state.data.version}"`}
      canWrite={access.canWrite}
      showCost={access.canRead}
      storeCurrency={access.currency}
      readOnly={access.status === 'ready' && !access.canWrite}
      crumbs={crumbs(state.data.title)}
      reload={reload}
      replace={replace}
    />
  );
}

function detailsOf(product: Product): DetailsValues {
  return {
    title: product.title,
    slug: product.slug,
    description: product.description ?? '',
    brand: product.brand ?? '',
    seoTitle: product.seoTitle ?? '',
    seoDescription: product.seoDescription ?? '',
  };
}

function sameIds(a: readonly string[], b: readonly string[]) {
  return a.length === b.length && [...a].sort().join() === [...b].sort().join();
}

function Editor({
  product,
  etag,
  canWrite,
  showCost,
  storeCurrency,
  readOnly,
  crumbs,
  reload,
  replace,
}: {
  product: Product;
  etag: string;
  canWrite: boolean;
  /** Cost price is for roles that may read the catalog's costs (products:read). */
  showCost: boolean;
  storeCurrency: string;
  /** Known to be read-only (not merely still loading), so the page can say so. */
  readOnly: boolean;
  crumbs: React.ReactNode;
  reload: () => Promise<void>;
  replace: (product: Product, etag: string | null) => void;
}) {
  const api = useCatalogApi();
  const toast = useToast();
  const navigate = useNavigate();
  const categories = useResource(() => loadAllCategories(api), 'categories');
  const initial = detailsOf(product);
  const [values, setValues] = useState<DetailsValues>(initial);
  const [categoryIds, setCategoryIds] = useState<string[]>(product.categoryIds);
  const [specifications, setSpecifications] = useState(product.specifications);
  const [videoUrl, setVideoUrl] = useState(product.videoUrl ?? '');
  const [extraErrors, setExtraErrors] = useState<{ specifications?: string; videoUrl?: string }>(
    {},
  );
  const [errors, setErrors] = useState<DetailsErrors>({});
  const [failure, setFailure] = useState<{ message: string; stale: boolean } | null>(null);
  const [saving, setSaving] = useState(false);
  const [statusBusy, setStatusBusy] = useState(false);
  const [archiveOpen, setArchiveOpen] = useState(false);
  const [optionDialog, setOptionDialog] = useState<{ option?: ProductOption } | null>(null);
  const [variantDialog, setVariantDialog] = useState<{ variant?: ProductVariant } | null>(null);
  const [deleting, setDeleting] = useState<ProductVariant | null>(null);

  // "Load the latest" asks for a fresh copy; when it arrives the form starts over from it.
  const resetNext = useRef(false);
  useEffect(() => {
    if (!resetNext.current) return;
    resetNext.current = false;
    setValues(detailsOf(product));
    setCategoryIds(product.categoryIds);
    setSpecifications(product.specifications);
    setVideoUrl(product.videoUrl ?? '');
    setErrors({});
    setExtraErrors({});
  }, [product]);

  const dirty =
    (Object.keys(initial) as (keyof DetailsValues)[]).some((k) => values[k] !== initial[k]) ||
    !sameIds(categoryIds, product.categoryIds) ||
    videoUrl !== (product.videoUrl ?? '') ||
    JSON.stringify(specifications) !== JSON.stringify(product.specifications);
  const currency = product.variants[0]?.price.currency ?? storeCurrency;

  function markStale(message: string) {
    setFailure({ message, stale: true });
  }

  const staleFromDialog = () =>
    markStale('This product changed since you opened it. Load the latest, then try again.');

  async function deleteVariant() {
    if (!deleting) return;
    const result = await api.deleteVariant(product.id, deleting.id, etag);
    if (!result.ok) {
      if (result.status === 412) staleFromDialog();
      toast.show({
        tone: 'error',
        title: 'Could not delete the variant',
        description: result.message,
      });
      throw new Error(result.code);
    }
    toast.show({ tone: 'success', title: 'Variant deleted' });
    await reload();
  }

  async function save(event: React.FormEvent) {
    event.preventDefault();
    setFailure(null);
    const next: DetailsErrors = {};
    if (!values.title.trim()) next.title = 'Enter a product name.';
    if (values.slug && !/^[a-z0-9]+(-[a-z0-9]+)*$/.test(values.slug.trim())) {
      next.slug = 'Use lower-case letters, digits and single hyphens.';
    }
    if (!values.slug.trim()) next.slug = 'Enter a URL name.';
    setErrors(next);
    const facts = cleanSpecifications(specifications);
    const half = facts.some((f) => !f.name || !f.value);
    setExtraErrors(half ? { specifications: 'Give each specification a name and a value.' } : {});
    if (Object.keys(next).length > 0 || half) return;
    setSaving(true);
    const result = await api.updateProduct(
      product.id,
      {
        title: values.title.trim(),
        slug: values.slug.trim(),
        description: values.description.trim() || null,
        brand: values.brand.trim() || null,
        seoTitle: values.seoTitle.trim() || null,
        seoDescription: values.seoDescription.trim() || null,
        categoryIds,
        specifications: facts,
        videoUrl: videoUrl.trim() || null,
      },
      etag,
    );
    setSaving(false);
    if (!result.ok) {
      const fieldErrors: DetailsErrors = {};
      for (const [path, code] of Object.entries(result.fields)) {
        if (path in values) fieldErrors[path as keyof DetailsErrors] = fieldMessage(code);
      }
      if (result.code === 'SLUG_TAKEN') fieldErrors.slug = result.message;
      setErrors(fieldErrors);
      if (result.fields.videoUrl) setExtraErrors({ videoUrl: 'Use a YouTube or Vimeo link.' });
      setFailure({
        message: result.message + (result.requestId ? ` (reference ${result.requestId})` : ''),
        stale: result.status === 412,
      });
      return;
    }
    toast.show({ tone: 'success', title: 'Product saved' });
    setValues(detailsOf(result.data));
    setCategoryIds(result.data.categoryIds);
    setSpecifications(result.data.specifications);
    setVideoUrl(result.data.videoUrl ?? '');
    replace(result.data, result.etag);
  }

  async function changeStatus(kind: 'publish' | 'unpublish') {
    setStatusBusy(true);
    setFailure(null);
    const result =
      kind === 'publish'
        ? await api.publishProduct(product.id, etag)
        : await api.unpublishProduct(product.id, etag);
    setStatusBusy(false);
    if (!result.ok) {
      setFailure({ message: result.message, stale: result.status === 412 });
      return;
    }
    toast.show({
      tone: 'success',
      title: kind === 'publish' ? 'Product is published' : 'Product is back to draft',
    });
    replace(result.data, result.etag);
  }

  const patch = (p: Partial<DetailsValues>) => setValues((v) => ({ ...v, ...p }));

  return (
    <>
      <form noValidate onSubmit={(e) => void save(e)}>
        <PageHeader
          title={product.title}
          breadcrumbs={crumbs}
          description={`Last changed ${shortDate(product.updatedAt)}`}
          actions={<ProductStatusBadge status={product.status} />}
        />
        {readOnly ? (
          <Banner tone="info" title="You can view this product but not change it" className="mb-4">
            Your role has read-only access to the catalog.
          </Banner>
        ) : null}
        {failure ? (
          <Banner
            tone="danger"
            live
            title={failure.stale ? 'This product changed since you opened it' : 'That did not work'}
            className="mb-4"
            action={
              failure.stale ? (
                <Button
                  onClick={() => {
                    setFailure(null);
                    resetNext.current = true;
                    void reload();
                  }}
                >
                  Load the latest
                </Button>
              ) : undefined
            }
          >
            {failure.message}
          </Banner>
        ) : null}

        <div className="grid gap-4 lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
          <div className="flex flex-col gap-4">
            <DetailsFields
              values={values}
              errors={errors}
              disabled={!canWrite || saving}
              slugHelper="Part of the product's web address. Changing it changes the link."
              onChange={patch}
            />
            <SpecificationFields
              rows={specifications}
              disabled={!canWrite || saving}
              error={extraErrors.specifications}
              onChange={setSpecifications}
            />
            <VideoField
              value={videoUrl}
              disabled={!canWrite || saving}
              error={extraErrors.videoUrl}
              onChange={setVideoUrl}
            />
            <ProductImages
              productId={product.id}
              images={product.images}
              etag={etag}
              canWrite={canWrite}
              onChange={(images, nextEtag) =>
                replace(
                  { ...product, images, version: Number(nextEtag.replace(/"/g, '')) },
                  nextEtag,
                )
              }
              onReload={() => void reload()}
            />
            <OptionsSection
              product={product}
              canWrite={canWrite}
              onAdd={() => setOptionDialog({})}
              onEdit={(option) => setOptionDialog({ option })}
            />
            <VariantsSection
              product={product}
              canWrite={canWrite}
              showCost={showCost}
              onAdd={() => setVariantDialog({})}
              onEdit={(variant) => setVariantDialog({ variant })}
              onDelete={setDeleting}
            />
          </div>
          <div className="flex flex-col gap-4">
            <Section title="Status" description={statusText(product)}>
              <div className="flex flex-wrap gap-2">
                {canWrite && product.status === 'published' ? (
                  <Button loading={statusBusy} onClick={() => void changeStatus('unpublish')}>
                    Unpublish
                  </Button>
                ) : null}
                {canWrite && product.status !== 'published' ? (
                  <Button
                    variant="primary"
                    loading={statusBusy}
                    onClick={() => void changeStatus('publish')}
                  >
                    {product.status === 'archived' ? 'Restore and publish' : 'Publish'}
                  </Button>
                ) : null}
                {canWrite && product.status === 'archived' ? (
                  <Button loading={statusBusy} onClick={() => void changeStatus('unpublish')}>
                    Restore as draft
                  </Button>
                ) : null}
                {canWrite && product.status !== 'archived' ? (
                  <Button variant="quiet" onClick={() => setArchiveOpen(true)}>
                    Archive
                  </Button>
                ) : null}
              </div>
            </Section>
            <ReturnEligibility productId={product.id} canWrite={canWrite} />
            <CategoryPicker
              categories={categories.state.status === 'ready' ? categories.state.data : []}
              selected={categoryIds}
              loading={categories.state.status === 'loading'}
              error={
                categories.state.status === 'error' ? categories.state.error.message : undefined
              }
              disabled={!canWrite || saving}
              onChange={setCategoryIds}
            />
            <SeoFields
              values={values}
              errors={errors}
              disabled={!canWrite || saving}
              onChange={patch}
            />
          </div>
        </div>

        {canWrite && dirty ? (
          <div
            role="region"
            aria-label="Unsaved changes"
            className="sticky bottom-0 z-10 mt-4 flex items-center justify-end gap-2 border-t border-border bg-bg py-3 max-sm:bottom-16"
          >
            <span className="mr-auto text-sm text-text-secondary">You have unsaved changes.</span>
            <Button
              disabled={saving}
              onClick={() => {
                setValues(initial);
                setCategoryIds(product.categoryIds);
                setSpecifications(product.specifications);
                setVideoUrl(product.videoUrl ?? '');
                setErrors({});
                setExtraErrors({});
              }}
            >
              Discard
            </Button>
            <Button type="submit" variant="primary" loading={saving}>
              Save changes
            </Button>
          </div>
        ) : null}
      </form>

      <ConfirmDialog
        open={archiveOpen}
        onOpenChange={setArchiveOpen}
        title={`Archive “${product.title}”?`}
        description="It disappears from your store and from the product list. You can restore it later; its URL name stays reserved."
        confirmLabel="Archive product"
        cancelLabel="Keep product"
        onConfirm={async () => {
          const result = await api.archiveProduct(product.id, etag);
          if (!result.ok) {
            setFailure({ message: result.message, stale: result.status === 412 });
            throw new Error(result.code);
          }
          toast.show({ tone: 'success', title: `“${product.title}” was archived` });
          void navigate({ to: '/admin/products' });
        }}
      />
      {optionDialog ? (
        <OptionDialog
          key={optionDialog.option?.id ?? 'new'}
          open
          productId={product.id}
          option={optionDialog.option}
          etag={etag}
          onOpenChange={(open) => !open && setOptionDialog(null)}
          onSaved={() => void reload()}
          onStale={staleFromDialog}
        />
      ) : null}
      {variantDialog ? (
        <VariantDialog
          key={variantDialog.variant?.id ?? 'new'}
          open
          product={product}
          variant={variantDialog.variant}
          currency={currency}
          showCost={showCost}
          etag={etag}
          onOpenChange={(open) => !open && setVariantDialog(null)}
          onSaved={() => void reload()}
          onStale={staleFromDialog}
        />
      ) : null}
      <ConfirmDialog
        open={deleting !== null}
        onOpenChange={(open) => !open && setDeleting(null)}
        title={`Delete variant “${deleting ? labelOf(deleting) : ''}”?`}
        description="The variant is removed from this product. This cannot be undone."
        confirmLabel="Delete variant"
        cancelLabel="Keep variant"
        onConfirm={deleteVariant}
      />
    </>
  );
}

function statusText(product: Product): string {
  if (product.status === 'published') {
    return `Visible in your store since ${shortDate(product.publishedAt ?? product.updatedAt)}.`;
  }
  if (product.status === 'archived') return 'Archived. Not visible in your store.';
  return 'Draft. Not visible in your store until you publish it.';
}

function sortedValues(option: ProductOption): string {
  return [...option.values]
    .sort((x, y) => x.position - y.position)
    .map((v) => v.value)
    .join(', ');
}

function labelOf(variant: ProductVariant): string {
  return comboLabel(Object.fromEntries(variant.optionValues.map((o) => [o.option, o.value])));
}

function OptionsSection({
  product,
  canWrite,
  onAdd,
  onEdit,
}: {
  product: Product;
  canWrite: boolean;
  onAdd: () => void;
  onEdit: (option: ProductOption) => void;
}) {
  const options = [...product.options].sort((a, b) => a.position - b.position);
  return (
    <Section
      title="Options"
      description={
        options.length === 0
          ? 'This product has a single version, with no sizes or colours.'
          : 'What shoppers choose between.'
      }
    >
      {options.length > 0 ? (
        <ul className="flex flex-col divide-y divide-border">
          {options.map((option) => (
            <li key={option.id} className="flex items-center gap-3 py-2">
              <div className="min-w-0 flex-1">
                <p className="font-medium">{option.name}</p>
                <p className="truncate text-sm text-text-secondary">{sortedValues(option)}</p>
              </div>
              {canWrite ? (
                <Button variant="quiet" onClick={() => onEdit(option)}>
                  Edit<span className="sr-only"> option {option.name}</span>
                </Button>
              ) : null}
            </li>
          ))}
        </ul>
      ) : null}
      {canWrite && options.length < MAX_PRODUCT_OPTIONS ? (
        <div className="mt-2">
          <Button onClick={onAdd}>Add option</Button>
        </div>
      ) : null}
    </Section>
  );
}

function VariantsSection({
  product,
  canWrite,
  showCost,
  onAdd,
  onEdit,
  onDelete,
}: {
  product: Product;
  canWrite: boolean;
  showCost: boolean;
  onAdd: () => void;
  onEdit: (variant: ProductVariant) => void;
  onDelete: (variant: ProductVariant) => void;
}) {
  const variants = [...product.variants].sort((a, b) => a.position - b.position);
  return (
    <Section
      title={product.options.length > 0 ? 'Variants' : 'Price'}
      description="Each variant has its own SKU and price."
    >
      <Table caption="Variants of this product">
        <TableHead>
          <TableRow>
            <TableHeaderCell>Variant</TableHeaderCell>
            <TableHeaderCell>SKU</TableHeaderCell>
            <TableHeaderCell align="right">Price</TableHeaderCell>
            {showCost ? <TableHeaderCell align="right">Cost</TableHeaderCell> : null}
            <TableHeaderCell>
              <span className="sr-only">Actions</span>
            </TableHeaderCell>
          </TableRow>
        </TableHead>
        <TableBody>
          {variants.map((variant) => (
            <TableRow key={variant.id} className="h-12">
              <TableCell className="font-medium">{labelOf(variant)}</TableCell>
              <TableCell className="text-text-secondary">{variant.sku ?? 'None'}</TableCell>
              <TableCell numeric>
                <Money value={variant.price} compareAt={variant.compareAtPrice} />
              </TableCell>
              {showCost ? (
                <TableCell numeric>
                  {variant.costPrice ? <Money value={variant.costPrice} /> : 'Not set'}
                </TableCell>
              ) : null}
              <TableCell align="right">
                {canWrite ? (
                  <span className="inline-flex gap-1">
                    <Button variant="quiet" onClick={() => onEdit(variant)}>
                      Edit<span className="sr-only"> variant {labelOf(variant)}</span>
                    </Button>
                    {variants.length > 1 ? (
                      <Button variant="quiet" onClick={() => onDelete(variant)}>
                        Delete<span className="sr-only"> variant {labelOf(variant)}</span>
                      </Button>
                    ) : null}
                  </span>
                ) : null}
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
      <p>
        <Link
          to="/admin/stock"
          search={{ productId: product.id }}
          className="text-sm text-accent underline"
        >
          See and adjust stock
        </Link>
      </p>
      {canWrite && product.options.length > 0 ? (
        <div>
          <Button onClick={onAdd}>Add a variant</Button>
        </div>
      ) : null}
    </Section>
  );
}
