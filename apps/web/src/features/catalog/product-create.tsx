import { Banner, Breadcrumbs, Button, PageHeader, buttonVariants, useToast } from '@storeforge/ui';
import { Link, useNavigate } from '@tanstack/react-router';
import { useState } from 'react';
import { useCatalogAccess, useCatalogApi } from './catalog-context';
import { loadAllCategories } from './categories-tree';
import { OptionsVariantsEditor } from './options-variants-editor';
import {
  buildProductCreate,
  emptyDraft,
  errorsFromApi,
  hasErrors,
  type DraftErrors,
  type ProductDraft,
} from './product-draft';
import { CategoryPicker, DetailsFields, Section, SeoFields } from './product-fields';
import { fieldMessage } from './messages';
import { useResource } from './use-resource';

const NO_ERRORS: DraftErrors = { options: {}, variants: {} };

/** Create a product with its options and variants in one request. It is saved as a draft. */
export function ProductCreate() {
  const api = useCatalogApi();
  const access = useCatalogAccess();
  const toast = useToast();
  const navigate = useNavigate();
  const [draft, setDraft] = useState<ProductDraft>(emptyDraft);
  const [errors, setErrors] = useState<DraftErrors>(NO_ERRORS);
  const [failure, setFailure] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const categories = useResource(() => loadAllCategories(api), 'categories');

  const breadcrumbs = (
    <Breadcrumbs
      items={[
        { label: 'Products', link: <Link to="/admin/products">Products</Link> },
        { label: 'New product' },
      ]}
    />
  );

  if (access.status === 'ready' && !access.canWrite) {
    return (
      <>
        <PageHeader title="New product" breadcrumbs={breadcrumbs} />
        <Banner tone="info" title="You cannot add products">
          Your role can view the catalog but not change it.
        </Banner>
      </>
    );
  }

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    setFailure(null);
    const built = buildProductCreate(draft, access.currency);
    if (!built.ok) {
      setErrors(built.errors);
      setFailure('Some fields need attention. Fix the highlighted fields and try again.');
      return;
    }
    setErrors(NO_ERRORS);
    setSaving(true);
    const result = await api.createProduct(built.body);
    setSaving(false);
    if (!result.ok) {
      const fromApi = errorsFromApi(result.fields, fieldMessage);
      if (result.code === 'SLUG_TAKEN') fromApi.slug = result.message;
      setErrors(fromApi);
      setFailure(result.message + (result.requestId ? ` (reference ${result.requestId})` : ''));
      return;
    }
    toast.show({ tone: 'success', title: `“${result.data.title}” was saved as a draft` });
    void navigate({ to: '/admin/products/$productId', params: { productId: result.data.id } });
  }

  const patch = (next: Partial<ProductDraft>) => setDraft((d) => ({ ...d, ...next }));

  return (
    <form noValidate onSubmit={(e) => void submit(e)}>
      <PageHeader
        title="New product"
        breadcrumbs={breadcrumbs}
        description="It is saved as a draft. Publish it from the product page when it is ready."
      />
      {failure ? (
        <Banner tone="danger" title="The product was not saved" live className="mb-4">
          {failure}
        </Banner>
      ) : null}
      <div className="grid gap-4 lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
        <div className="flex flex-col gap-4">
          <DetailsFields
            values={draft}
            errors={errors}
            disabled={saving}
            onChange={(p) => patch(p)}
          />
          <OptionsVariantsEditor
            options={draft.options}
            variants={draft.variants}
            errors={errors}
            currency={access.currency}
            disabled={saving}
            showCost
            onChange={patch}
          />
        </div>
        <div className="flex flex-col gap-4">
          <CategoryPicker
            categories={categories.state.status === 'ready' ? categories.state.data : []}
            selected={draft.categoryIds}
            loading={categories.state.status === 'loading'}
            error={categories.state.status === 'error' ? categories.state.error.message : undefined}
            disabled={saving}
            onChange={(categoryIds) => patch({ categoryIds })}
          />
          <SeoFields values={draft} errors={errors} disabled={saving} onChange={(p) => patch(p)} />
          <Section title="Images" description="Photos of the product.">
            <p className="text-sm text-text-secondary">
              Save the product first, then add its photos on the product page.
            </p>
          </Section>
        </div>
      </div>
      <div className="sticky bottom-0 z-10 mt-4 flex items-center justify-end gap-2 border-t border-border bg-bg py-3 max-sm:bottom-16">
        {hasErrors(errors) ? (
          <span className="mr-auto text-sm text-danger">Fix the highlighted fields.</span>
        ) : null}
        <Link to="/admin/products" className={buttonVariants({ variant: 'quiet' })}>
          Cancel
        </Link>
        <Button type="submit" variant="primary" loading={saving}>
          Save product
        </Button>
      </div>
    </form>
  );
}
