/** The web container is healthy when it can answer HTTP; it has no database. */
export function healthResponse(): Response {
  return new Response('ok', {
    status: 200,
    headers: { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'no-store' },
  });
}
