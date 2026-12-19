import { Badge, Banner, Button, ConfirmDialog, Input, useToast } from '@storeforge/ui';
import { useRef, useState } from 'react';
import type { ApiFailure, ProductImage } from './api';
import { useCatalogApi } from './catalog-context';
import { Section } from './product-fields';

export const MAX_UPLOAD_BYTES = 10 * 1024 * 1024;
export const ACCEPTED_IMAGES = 'image/jpeg,image/png,image/webp,image/avif';
const MAX_IMAGES = 20;

/** The smallest generated file, enough for a thumbnail. */
function previewOf(image: ProductImage): string | undefined {
  return image.files.filter((f) => f.format === 'webp').sort((a, b) => a.width - b.width)[0]?.url;
}

/**
 * The product's gallery. Each change is saved at once (not with the page's Save button) and moves
 * the product's ETag, which `onChange` hands back to the editor so its own save still works.
 */
export function ProductImages({
  productId,
  images,
  etag,
  canWrite,
  onChange,
  onReload,
}: {
  productId: string;
  images: ProductImage[];
  etag: string;
  canWrite: boolean;
  onChange: (images: ProductImage[], etag: string) => void;
  onReload: () => void;
}) {
  const api = useCatalogApi();
  const toast = useToast();
  const picker = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<string | null>(null);
  const [stale, setStale] = useState(false);
  const [deleting, setDeleting] = useState<ProductImage | null>(null);
  const ordered = [...images].sort((a, b) => a.position - b.position);

  function fail(error: ApiFailure, what?: string) {
    setStale(error.status === 412);
    setFailure(what ? `${what}: ${error.message}` : error.message);
  }

  function start() {
    setBusy(true);
    setFailure(null);
    setStale(false);
  }

  async function upload(files: File[]) {
    start();
    let current = ordered;
    let tag = etag;
    for (const file of files) {
      if (file.size > MAX_UPLOAD_BYTES) {
        setFailure(`${file.name}: That file is too large. An image can be at most 10 MB.`);
        continue;
      }
      const result = await api.uploadImage(productId, file, tag);
      if (!result.ok) {
        fail(result, file.name);
        break;
      }
      current = [...current, result.data];
      tag = result.etag ?? tag;
      onChange(current, tag);
    }
    setBusy(false);
  }

  async function move(from: number, to: number) {
    const ids = ordered.map((i) => i.id);
    const [moved] = ids.splice(from, 1);
    ids.splice(to, 0, moved!);
    start();
    const result = await api.reorderImages(productId, ids, etag);
    setBusy(false);
    if (!result.ok) return fail(result);
    onChange(result.data.data, result.etag ?? etag);
  }

  async function saveAlt(image: ProductImage, altText: string) {
    start();
    const result = await api.updateImage(productId, image.id, altText, etag);
    setBusy(false);
    if (!result.ok) return fail(result);
    onChange(
      ordered.map((i) => (i.id === image.id ? result.data : i)),
      result.etag ?? etag,
    );
    toast.show({ tone: 'success', title: 'Description saved' });
  }

  async function remove() {
    if (!deleting) return;
    const result = await api.deleteImage(productId, deleting.id, etag);
    if (!result.ok) {
      fail(result);
      throw new Error(result.code);
    }
    const rest = ordered
      .filter((i) => i.id !== deleting.id)
      .map((image, position) => ({ ...image, position }));
    onChange(rest, result.etag ?? etag);
    toast.show({ tone: 'success', title: 'Image deleted' });
  }

  return (
    <Section
      title="Images"
      description="The first photo is the main one. Image changes are saved at once."
    >
      {failure ? (
        <Banner
          tone="danger"
          live
          title={stale ? 'This product changed since you opened it' : 'That did not work'}
          action={
            stale ? (
              <Button
                onClick={() => {
                  setFailure(null);
                  onReload();
                }}
              >
                Load the latest
              </Button>
            ) : undefined
          }
        >
          {failure}
        </Banner>
      ) : null}
      {ordered.length === 0 ? (
        <p className="text-sm text-text-secondary">No photos yet.</p>
      ) : (
        <ul className="flex flex-col divide-y divide-border">
          {ordered.map((image, index) => (
            <ImageRow
              key={image.id}
              image={image}
              index={index}
              count={ordered.length}
              canWrite={canWrite}
              busy={busy}
              onMove={(to) => void move(index, to)}
              onSaveAlt={(altText) => void saveAlt(image, altText)}
              onDelete={() => setDeleting(image)}
            />
          ))}
        </ul>
      )}
      {canWrite ? (
        <div className="flex flex-wrap items-center gap-3">
          <Button
            loading={busy}
            disabled={ordered.length >= MAX_IMAGES}
            onClick={() => picker.current?.click()}
          >
            Upload images
          </Button>
          <input
            ref={picker}
            type="file"
            multiple
            accept={ACCEPTED_IMAGES}
            aria-label="Choose images to upload"
            className="sr-only"
            tabIndex={-1}
            onChange={(e) => {
              const files = Array.from(e.target.files ?? []);
              e.target.value = '';
              if (files.length > 0) void upload(files);
            }}
          />
          <p className="text-sm text-text-secondary">JPEG, PNG, WebP or AVIF, up to 10 MB each.</p>
        </div>
      ) : null}
      <ConfirmDialog
        open={deleting !== null}
        onOpenChange={(open) => !open && setDeleting(null)}
        title="Delete this image?"
        description="It is removed from the product and from your store. This cannot be undone."
        confirmLabel="Delete image"
        cancelLabel="Keep image"
        onConfirm={remove}
      />
    </Section>
  );
}

function ImageRow({
  image,
  index,
  count,
  canWrite,
  busy,
  onMove,
  onSaveAlt,
  onDelete,
}: {
  image: ProductImage;
  index: number;
  count: number;
  canWrite: boolean;
  busy: boolean;
  onMove: (to: number) => void;
  onSaveAlt: (altText: string) => void;
  onDelete: () => void;
}) {
  const saved = image.altText ?? '';
  const [alt, setAlt] = useState(saved);
  const name = `image ${index + 1}`;
  return (
    <li className="flex flex-col gap-3 py-3 sm:flex-row sm:items-start">
      <div className="flex shrink-0 flex-col items-start gap-1">
        <img
          src={previewOf(image)}
          alt={saved || `Product ${name}`}
          width={96}
          height={96}
          className="size-24 rounded-md border border-border bg-surface-sunken object-cover"
        />
        {index === 0 ? <Badge tone="neutral">Main</Badge> : null}
      </div>
      <div className="flex min-w-0 flex-1 flex-col gap-2">
        <Input
          label={`Description of ${name}`}
          helper="Read aloud to shoppers who cannot see the photo."
          value={alt}
          maxLength={300}
          disabled={!canWrite}
          onChange={(e) => setAlt(e.target.value)}
          onKeyDown={(e) => {
            // Enter saves this description, not the whole product form around it.
            if (e.key !== 'Enter') return;
            e.preventDefault();
            if (alt.trim() !== saved) onSaveAlt(alt.trim());
          }}
        />
        {canWrite ? (
          <div className="flex flex-wrap gap-2">
            {alt.trim() !== saved ? (
              <Button disabled={busy} onClick={() => onSaveAlt(alt.trim())}>
                Save description
              </Button>
            ) : null}
            <Button
              variant="quiet"
              disabled={busy || index === 0}
              onClick={() => onMove(index - 1)}
            >
              Move up<span className="sr-only"> {name}</span>
            </Button>
            <Button
              variant="quiet"
              disabled={busy || index === count - 1}
              onClick={() => onMove(index + 1)}
            >
              Move down<span className="sr-only"> {name}</span>
            </Button>
            {index > 1 ? (
              <Button variant="quiet" disabled={busy} onClick={() => onMove(0)}>
                Make main<span className="sr-only"> {name}</span>
              </Button>
            ) : null}
            <Button variant="quiet" disabled={busy} onClick={onDelete}>
              Delete<span className="sr-only"> {name}</span>
            </Button>
          </div>
        ) : null}
      </div>
    </li>
  );
}
