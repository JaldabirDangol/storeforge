import { PushError, type PushClient, type PushMessage, type PushTicket } from './types.js';

/**
 * Expo's push API (https://docs.expo.dev/push-notifications/sending-notifications/):
 * `POST https://exp.host/--/api/v2/push/send` with a JSON array of at most 100 messages. The
 * answer's `data` holds one ticket per message, in order: `{ status: 'ok', id }` or
 * `{ status: 'error', message, details: { error } }`, where `DeviceNotRegistered` means the token
 * is dead and should not be used again. With enhanced push security on, every request needs the
 * project's access token as a bearer token.
 */
export const EXPO_PUSH_URL = 'https://exp.host/--/api/v2/push/send';
/** Expo takes at most this many messages per request. */
export const EXPO_BATCH_SIZE = 100;

interface ExpoTicket {
  status?: unknown;
  details?: { error?: unknown } | null;
}

export function createExpoPushClient(
  { accessToken }: { accessToken: string | undefined },
  { fetch: request = fetch, timeoutMs = 15_000, url = EXPO_PUSH_URL } = {},
): PushClient {
  const headers: Record<string, string> = {
    accept: 'application/json',
    'content-type': 'application/json',
    ...(accessToken ? { authorization: `Bearer ${accessToken}` } : {}),
  };
  return {
    async send(messages: PushMessage[]): Promise<PushTicket[]> {
      const tickets: PushTicket[] = [];
      for (let i = 0; i < messages.length; i += EXPO_BATCH_SIZE) {
        const batch = messages.slice(i, i + EXPO_BATCH_SIZE);
        const res = await request(url, {
          method: 'POST',
          headers,
          body: JSON.stringify(batch.map((m) => ({ ...m, sound: 'default' }))),
          redirect: 'error',
          signal: AbortSignal.timeout(timeoutMs),
        });
        const body = (await res.json().catch(() => null)) as { data?: unknown } | null;
        if (!res.ok || !Array.isArray(body?.data)) {
          // The service's text is not repeated: it could echo a token.
          throw new PushError(
            `expo refused the request (HTTP ${res.status})`,
            res.status >= 400 && res.status < 500 && res.status !== 429,
          );
        }
        const data = body.data as ExpoTicket[];
        for (const [index] of batch.entries()) tickets.push(ticketOf(data[index]));
      }
      return tickets;
    },
  };
}

function ticketOf(ticket: ExpoTicket | undefined): PushTicket {
  if (ticket?.status === 'ok') return { ok: true };
  const error = ticket?.details?.error;
  return { ok: false, error: typeof error === 'string' ? error : undefined };
}
