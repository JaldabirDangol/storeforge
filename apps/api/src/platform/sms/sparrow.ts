import { SmsError, type SmsMessage, type SmsSender } from './types.js';

/**
 * Sparrow SMS API v2, "Send SMS" (https://docs.sparrowsms.com/sms/outgoing_sendsms/):
 * `POST {base}/sms/` with `token`, `from` (the sender identity Sparrow gave the account), `to`
 * (10-digit mobile numbers) and `text`. Success is HTTP 200 with `response_code` 200; errors are
 * HTTP 403 with a `response_code` of 1000 or more. The server's IP address must be allowed in the
 * Sparrow account (error 1001).
 */
export const SPARROW_DEFAULT_URL = 'https://api.sparrowsms.com/v2';

/** Invalid receiver, empty text, no valid receiver: the message itself is refused. */
const PERMANENT_CODES = new Set([1007, 1010, 1011]);

export interface SparrowSettings {
  token: string;
  from: string;
  url: string;
}

export function createSparrowSender(
  { token, from, url }: SparrowSettings,
  { fetch: request = fetch, timeoutMs = 10_000 } = {},
): SmsSender {
  const endpoint = `${url.replace(/\/+$/, '')}/sms/`;
  return {
    async send({ to, text }: SmsMessage): Promise<void> {
      // POST, so the token never appears in a URL.
      const res = await request(endpoint, {
        method: 'POST',
        body: new URLSearchParams({ token, from, to: to.replace(/^\+977/, ''), text }),
        redirect: 'error',
        signal: AbortSignal.timeout(timeoutMs),
      });
      const body = (await res.json().catch(() => null)) as { response_code?: unknown } | null;
      const code = typeof body?.response_code === 'number' ? body.response_code : undefined;
      if (res.ok && code === 200) return;
      // The provider's text is not repeated: it could echo the request.
      throw new SmsError(
        `sparrow refused the message (HTTP ${res.status}, code ${code ?? 'none'})`,
        code !== undefined && PERMANENT_CODES.has(code),
      );
    },
  };
}
