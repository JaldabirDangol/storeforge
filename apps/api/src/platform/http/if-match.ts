/**
 * The entity tags of an `If-Match` header, as this api wrote them. A proxy that compresses a
 * response changes its `ETag`: Caddy appends the encoding (`"3"` becomes `"3-gzip"`) and others
 * mark it weak (`W/"3"`). The browser sends that back, so both are undone here.
 */
export function ifMatchTags(header: string): string[] {
  return header.split(',').map((tag) =>
    tag
      .trim()
      .replace(/^W\//, '')
      .replace(/-(?:gzip|zstd|br)"$/, '"'),
  );
}
