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
  Select,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeaderCell,
  TableRow,
  TableState,
  Textarea,
  useToast,
} from '@storeforge/ui';
import { useState } from 'react';
import type { Category } from './api';
import { useCatalogAccess, useCatalogApi } from './catalog-context';
import { buildTree, loadAllCategories } from './categories-tree';
import { fieldMessage } from './messages';
import { ErrorMessage } from './product-list';
import { useResource } from './use-resource';

const COLUMNS = 4;

type DialogState = { category?: Category; parentId?: string } | null;

/** Categories in two levels: add and edit in a dialog, reorder with move up and down. */
export function CategoryList() {
  const api = useCatalogApi();
  const access = useCatalogAccess();
  const toast = useToast();
  const { state, reload, retry } = useResource(() => loadAllCategories(api), 'all');
  const [dialog, setDialog] = useState<DialogState>(null);
  const [deleting, setDeleting] = useState<Category | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const canWrite = access.canWrite;

  const header = (
    <PageHeader
      title="Categories"
      description="Group products so shoppers can browse. A category can have one level of subcategories."
      actions={
        canWrite ? (
          <Button variant="primary" onClick={() => setDialog({})}>
            Add category
          </Button>
        ) : null
      }
    />
  );

  if (access.status === 'ready' && !access.canRead) {
    return (
      <>
        {header}
        <Banner tone="info" title="Categories are not available to your role">
          Ask the store owner for the Manager role if you need to see or change categories.
        </Banner>
      </>
    );
  }

  const all = state.status === 'ready' ? state.data : [];
  const tree = buildTree(all);

  async function toggle(category: Category) {
    setBusyId(category.id);
    const result = category.published
      ? await api.unpublishCategory(category.id)
      : await api.publishCategory(category.id);
    setBusyId(null);
    if (!result.ok) {
      toast.show({
        tone: 'error',
        title: `Could not change “${category.name}”`,
        description: result.message,
      });
      return;
    }
    toast.show({
      tone: 'success',
      title: category.published
        ? `“${category.name}” is hidden`
        : `“${category.name}” is shown in the store`,
    });
    await reload();
  }

  /** Renumbers the siblings after moving one, changing only the positions that differ. */
  async function move(siblings: Category[], index: number, by: -1 | 1) {
    const target = index + by;
    if (target < 0 || target >= siblings.length) return;
    const order = [...siblings];
    const [moved] = order.splice(index, 1);
    order.splice(target, 0, moved!);
    setBusyId(moved!.id);
    for (const [position, category] of order.entries()) {
      if (category.position === position) continue;
      const result = await api.updateCategory(category.id, { position });
      if (!result.ok) {
        setBusyId(null);
        toast.show({
          tone: 'error',
          title: 'Could not reorder categories',
          description: result.message,
        });
        await reload();
        return;
      }
    }
    setBusyId(null);
    await reload();
  }

  function row(category: Category, siblings: Category[], index: number, child: boolean) {
    return (
      <TableRow key={category.id} aria-busy={busyId === category.id || undefined} className="h-12">
        <TableCell className={child ? 'pl-10!' : 'font-medium'}>
          {child ? (
            <span aria-hidden="true" className="mr-2 text-text-muted">
              └
            </span>
          ) : null}
          {category.name}
        </TableCell>
        <TableCell className="text-text-secondary">{category.slug}</TableCell>
        <TableCell>
          <Badge tone={category.published ? 'success' : 'neutral'}>
            {category.published ? 'Shown' : 'Hidden'}
          </Badge>
        </TableCell>
        <TableCell align="right">
          {canWrite ? (
            <span className="inline-flex flex-wrap justify-end gap-1">
              <Button
                variant="quiet"
                disabled={index === 0 || busyId !== null}
                onClick={() => void move(siblings, index, -1)}
              >
                Move up<span className="sr-only"> {category.name}</span>
              </Button>
              <Button
                variant="quiet"
                disabled={index === siblings.length - 1 || busyId !== null}
                onClick={() => void move(siblings, index, 1)}
              >
                Move down<span className="sr-only"> {category.name}</span>
              </Button>
              {!child ? (
                <Button variant="quiet" onClick={() => setDialog({ parentId: category.id })}>
                  Add subcategory<span className="sr-only"> to {category.name}</span>
                </Button>
              ) : null}
              <Button
                variant="quiet"
                disabled={busyId !== null}
                onClick={() => void toggle(category)}
              >
                {category.published ? 'Hide' : 'Show'}
                <span className="sr-only"> {category.name}</span>
              </Button>
              <Button variant="quiet" onClick={() => setDialog({ category })}>
                Edit<span className="sr-only"> {category.name}</span>
              </Button>
              <Button variant="quiet" onClick={() => setDeleting(category)}>
                Delete<span className="sr-only"> {category.name}</span>
              </Button>
            </span>
          ) : null}
        </TableCell>
      </TableRow>
    );
  }

  const empty = state.status === 'ready' && all.length === 0;
  return (
    <>
      {header}
      {access.status === 'ready' && !canWrite ? (
        <Banner tone="info" title="You can view categories but not change them" className="mb-4">
          Your role has read-only access to the catalog.
        </Banner>
      ) : null}
      {empty ? (
        <EmptyState
          title="No categories yet"
          action={
            canWrite ? (
              <Button variant="primary" onClick={() => setDialog({})}>
                Add category
              </Button>
            ) : undefined
          }
        >
          Categories such as “Clothing” or “Home” help shoppers find products. Add one, then place
          products in it from the product page.
        </EmptyState>
      ) : (
        <Table caption="Categories" busy={state.status === 'loading'}>
          <TableHead>
            <TableRow>
              <TableHeaderCell>Name</TableHeaderCell>
              <TableHeaderCell>URL name</TableHeaderCell>
              <TableHeaderCell>In the store</TableHeaderCell>
              <TableHeaderCell>
                <span className="sr-only">Actions</span>
              </TableHeaderCell>
            </TableRow>
          </TableHead>
          <TableBody>
            {state.status === 'loading' ? <TableState columns={COLUMNS} state="loading" /> : null}
            {state.status === 'error' ? (
              <TableState columns={COLUMNS} state="error">
                <ErrorMessage error={state.error} what="categories" />
                <Button onClick={retry}>Try again</Button>
              </TableState>
            ) : null}
            {tree.flatMap(({ category, children }, i) => [
              row(
                category,
                tree.map((n) => n.category),
                i,
                false,
              ),
              ...children.map((child, j) => row(child, children, j, true)),
            ])}
          </TableBody>
        </Table>
      )}

      {dialog ? (
        <CategoryDialog
          key={dialog.category?.id ?? `new-${dialog.parentId ?? 'top'}`}
          state={dialog}
          all={all}
          onClose={() => setDialog(null)}
          onSaved={() => {
            setDialog(null);
            void reload();
          }}
        />
      ) : null}
      <ConfirmDialog
        open={deleting !== null}
        onOpenChange={(open) => !open && setDeleting(null)}
        title={`Delete “${deleting?.name ?? ''}”?`}
        description="The category is removed and its products are taken out of it. The products themselves stay. A category with subcategories cannot be deleted."
        confirmLabel="Delete category"
        cancelLabel="Keep category"
        errorMessage="That did not work. If this category has subcategories, move or delete them first."
        onConfirm={async () => {
          if (!deleting) return;
          const result = await api.deleteCategory(deleting.id);
          if (!result.ok) {
            toast.show({
              tone: 'error',
              title: `Could not delete “${deleting.name}”`,
              description: result.message,
            });
            throw new Error(result.code);
          }
          toast.show({ tone: 'success', title: `“${deleting.name}” was deleted` });
          await reload();
        }}
      />
    </>
  );
}

function CategoryDialog({
  state,
  all,
  onClose,
  onSaved,
}: {
  state: NonNullable<DialogState>;
  all: Category[];
  onClose: () => void;
  onSaved: () => void;
}) {
  const api = useCatalogApi();
  const editing = state.category;
  const hasChildren = editing ? all.some((c) => c.parentId === editing.id) : false;
  const [name, setName] = useState(editing?.name ?? '');
  const [slug, setSlug] = useState(editing?.slug ?? '');
  const [description, setDescription] = useState(editing?.description ?? '');
  const [parentId, setParentId] = useState(editing?.parentId ?? state.parentId ?? '');
  const [published, setPublished] = useState(editing?.published ?? false);
  const [errors, setErrors] = useState<{ name?: string; slug?: string; description?: string }>({});
  const [failure, setFailure] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  // Only a top-level category can be a parent, and a category with subcategories stays top level.
  const parentOptions = all
    .filter((c) => c.parentId === null && c.id !== editing?.id)
    .map((c) => ({ value: c.id, label: c.name }));

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    setFailure(null);
    const next: typeof errors = {};
    if (!name.trim()) next.name = 'Enter a name.';
    if (slug.trim() && !/^[a-z0-9]+(-[a-z0-9]+)*$/.test(slug.trim())) {
      next.slug = 'Use lower-case letters, digits and single hyphens.';
    }
    setErrors(next);
    if (Object.keys(next).length > 0) return;
    setSaving(true);
    const result = editing
      ? await api.updateCategory(editing.id, {
          name: name.trim(),
          slug: slug.trim() || editing.slug,
          description: description.trim() || null,
          parentId: parentId || null,
          published,
        })
      : await api.createCategory({
          name: name.trim(),
          ...(slug.trim() ? { slug: slug.trim() } : {}),
          ...(description.trim() ? { description: description.trim() } : {}),
          ...(parentId ? { parentId } : {}),
          published,
        });
    setSaving(false);
    if (!result.ok) {
      const fieldErrors: typeof errors = {};
      for (const [path, code] of Object.entries(result.fields)) {
        if (path === 'name' || path === 'slug' || path === 'description') {
          fieldErrors[path] = fieldMessage(code);
        }
      }
      if (result.code === 'SLUG_TAKEN') fieldErrors.slug = result.message;
      setErrors(fieldErrors);
      setFailure(result.message);
      return;
    }
    onSaved();
  }

  const formId = 'category-form';
  return (
    <Dialog
      open
      onOpenChange={(open) => !open && !saving && onClose()}
      title={
        editing ? `Edit “${editing.name}”` : state.parentId ? 'Add subcategory' : 'Add category'
      }
      dismissible={!saving}
      footer={
        <>
          <Button disabled={saving} onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" form={formId} variant="primary" loading={saving}>
            {editing ? 'Save category' : 'Add category'}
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
          maxLength={120}
          disabled={saving}
          error={errors.name}
          onChange={(e) => setName(e.target.value)}
        />
        <Input
          label="URL name"
          value={slug}
          maxLength={80}
          disabled={saving}
          error={errors.slug}
          helper="Lower-case letters, digits and hyphens. Made from the name if left empty."
          onChange={(e) => setSlug(e.target.value)}
        />
        <Textarea
          label="Description"
          value={description}
          maxLength={2000}
          disabled={saving}
          error={errors.description}
          onChange={(e) => setDescription(e.target.value)}
        />
        <Select
          label="Parent category"
          value={parentId}
          placeholder="None (top level)"
          options={parentOptions}
          disabled={saving || hasChildren}
          helper={
            hasChildren
              ? 'This category has subcategories, so it stays at the top level.'
              : undefined
          }
          onChange={(e) => setParentId(e.target.value)}
        />
        <Checkbox
          label="Show this category in the store"
          checked={published}
          disabled={saving}
          onChange={(e) => setPublished(e.target.checked)}
        />
      </form>
    </Dialog>
  );
}
