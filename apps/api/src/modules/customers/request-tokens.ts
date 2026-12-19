import type { Request } from 'express';

export const SHOPPER_SESSION_COOKIE = '__Host-store_session';

/** What a session token looks like: 32 random bytes in base64url. */
const TOKEN = /^[A-Za-z0-9_-]{43}$/;

export function cookieOf(req: Pick<Request, 'headers'>, name: string): string | undefined {
  for (const part of (req.headers.cookie ?? '').split(';')) {
    const i = part.indexOf('=');
    if (i > 0 && part.slice(0, i).trim() === name) return part.slice(i + 1).trim();
  }
  return undefined;
}

/** The session tokens a request carries: the store cookie first, then a bearer header. */
export function sessionTokensOf(req: Pick<Request, 'headers'>): string[] {
  const header = req.headers.authorization ?? '';
  const bearer = header.startsWith('Bearer ') ? header.slice(7) : undefined;
  return [cookieOf(req, SHOPPER_SESSION_COOKIE), bearer].filter(
    (t): t is string => t !== undefined && TOKEN.test(t),
  );
}

/** Host-only (`__Host-`: Secure, Path=/, no Domain), out of reach of scripts, same-site. */
export function sessionCookie(token: string, maxAgeSeconds: number): string {
  return `${SHOPPER_SESSION_COOKIE}=${token}; Path=/; Secure; HttpOnly; SameSite=Lax; Max-Age=${maxAgeSeconds}`;
}
