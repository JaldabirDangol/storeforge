/**
 * Server functions for staff sign-in, password reset and invitations. Each
 * one forwards to the API through `callAuth`; the web app holds no auth rules.
 *
 * Forwarded to the API: the browser's cookie, its Origin (Better Auth refuses
 * cookie POSTs without a trusted Origin, so the CSRF check still sees the
 * real page) and X-Forwarded-For (rate limits count the shopper's IP, not the
 * web container's). Set-Cookie from the API is passed back to the browser,
 * so the `__Host-` session cookie is set on the dashboard host only.
 * Session tokens in response bodies are never returned to the browser.
 */
import { createServerFn } from '@tanstack/react-start';
import {
  appendResponseHeader,
  getRequestHeader,
  getRequestHost,
  getRequestIP,
  getRequestUrl,
} from '@tanstack/react-start/server';
import { apiBaseUrl, buildApiRequest } from './api';
import {
  API_UNREACHABLE,
  STAFF_AUTH_PATHS,
  readAuthResponse,
  type AuthResult,
  type Invitation,
  type StaffSession,
} from './auth-response';

async function callAuth<T>(path: string, body?: unknown): Promise<AuthResult<T>> {
  const headers = new Headers();
  const origin = getRequestHeader('origin');
  if (origin) headers.set('origin', origin);
  const forwardedFor = getRequestHeader('x-forwarded-for') ?? getRequestIP();
  if (forwardedFor) headers.set('x-forwarded-for', forwardedFor);
  // The API answers auth calls only for the dashboard host; this call reaches it on the
  // internal address, so the dashboard host travels in X-Forwarded-Host.
  const host = getRequestHost();
  if (host) headers.set('x-forwarded-host', host);
  if (body !== undefined) headers.set('content-type', 'application/json');

  const request = buildApiRequest(path, {
    baseUrl: apiBaseUrl(),
    cookie: getRequestHeader('cookie'),
    init: {
      method: body === undefined ? 'GET' : 'POST',
      headers,
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    },
  });

  let res: Response;
  try {
    res = await fetch(request);
  } catch (error) {
    console.error('staff auth: API unreachable', { path, error: String(error) });
    return API_UNREACHABLE;
  }
  for (const cookie of res.headers.getSetCookie()) appendResponseHeader('set-cookie', cookie);
  return readAuthResponse<T>(res);
}

/** Drops the response body: the browser only needs to know it worked. */
function done(result: AuthResult<unknown>): AuthResult<null> {
  return result.ok ? { ok: true, data: null } : result;
}

function text(value: unknown, field: string, max = 320): string {
  if (typeof value !== 'string' || value.length === 0 || value.length > max) {
    throw new TypeError(`Invalid ${field}`);
  }
  return value;
}

function record(input: unknown): Record<string, unknown> {
  if (typeof input !== 'object' || input === null) throw new TypeError('Invalid input');
  return input as Record<string, unknown>;
}

/** The page's own origin, used for links in emails (Better Auth checks it against trusted origins). */
function selfOrigin(): string {
  return getRequestUrl().origin;
}

export const getStaffSession = createServerFn({ method: 'GET' }).handler(async () =>
  callAuth<StaffSession | null>(STAFF_AUTH_PATHS.session),
);

export const signIn = createServerFn({ method: 'POST' })
  .validator((input: unknown) => {
    const r = record(input);
    return { email: text(r.email, 'email'), password: text(r.password, 'password', 1024) };
  })
  .handler(async ({ data }): Promise<AuthResult<{ twoFactor: boolean }>> => {
    const result = await callAuth<{ twoFactorRedirect?: boolean } | null>(
      STAFF_AUTH_PATHS.signIn,
      data,
    );
    // With two-factor on, the API sets a pending-sign-in cookie instead of a session.
    return result.ok
      ? { ok: true, data: { twoFactor: result.data?.twoFactorRedirect === true } }
      : result;
  });

export const signUp = createServerFn({ method: 'POST' })
  .validator((input: unknown) => {
    const r = record(input);
    return {
      name: text(r.name, 'name', 200),
      email: text(r.email, 'email'),
      password: text(r.password, 'password', 1024),
      returnTo: text(r.returnTo, 'returnTo', 500),
      invitationId: text(r.invitationId, 'invitation id', 200),
    };
  })
  .handler(async ({ data }) =>
    done(
      await callAuth(STAFF_AUTH_PATHS.signUp, {
        name: data.name,
        email: data.email,
        password: data.password,
        invitationId: data.invitationId,
        callbackURL: `${selfOrigin()}${data.returnTo.startsWith('/admin') ? data.returnTo : '/admin'}`,
      }),
    ),
  );

export const signOut = createServerFn({ method: 'POST' }).handler(async () =>
  done(await callAuth(STAFF_AUTH_PATHS.signOut, {})),
);

export const requestPasswordReset = createServerFn({ method: 'POST' })
  .validator((input: unknown) => ({ email: text(record(input).email, 'email') }))
  .handler(async ({ data }) =>
    done(
      await callAuth(STAFF_AUTH_PATHS.requestPasswordReset, {
        email: data.email,
        redirectTo: `${selfOrigin()}/admin/reset-password`,
      }),
    ),
  );

export const resetPassword = createServerFn({ method: 'POST' })
  .validator((input: unknown) => {
    const r = record(input);
    return {
      token: text(r.token, 'token', 500),
      newPassword: text(r.newPassword, 'password', 1024),
    };
  })
  .handler(async ({ data }) => done(await callAuth(STAFF_AUTH_PATHS.resetPassword, data)));

export const getInvitation = createServerFn({ method: 'GET' })
  .validator((input: unknown) => ({ id: text(record(input).id, 'invitation id', 200) }))
  .handler(async ({ data }) => callAuth<Invitation>(STAFF_AUTH_PATHS.getInvitation(data.id)));

export const acceptInvitation = createServerFn({ method: 'POST' })
  .validator((input: unknown) => ({
    invitationId: text(record(input).invitationId, 'invitation id', 200),
  }))
  .handler(async ({ data }) => done(await callAuth(STAFF_AUTH_PATHS.acceptInvitation, data)));

const password = (input: unknown) => ({
  password: text(record(input).password, 'password', 1024),
});
const code = (input: unknown) => ({ code: text(record(input).code, 'code', 64).trim() });

/** Starts two-factor setup. The secret and recovery codes are shown to their owner once. */
export const enableTwoFactor = createServerFn({ method: 'POST' })
  .validator(password)
  .handler(
    async ({ data }): Promise<AuthResult<{ totpURI: string; recoveryCodes: string[] }>> => {
      const result = await callAuth<{ totpURI: string; backupCodes: string[] }>(
        STAFF_AUTH_PATHS.enableTwoFactor,
        data,
      );
      return result.ok
        ? {
            ok: true,
            data: { totpURI: result.data.totpURI, recoveryCodes: result.data.backupCodes },
          }
        : result;
    },
  );

/** Confirms setup when signed in; finishes a sign-in when not. */
export const verifyTwoFactorCode = createServerFn({ method: 'POST' })
  .validator(code)
  .handler(async ({ data }) => done(await callAuth(STAFF_AUTH_PATHS.verifyTotp, data)));

export const verifyRecoveryCode = createServerFn({ method: 'POST' })
  .validator(code)
  .handler(async ({ data }) => done(await callAuth(STAFF_AUTH_PATHS.verifyRecoveryCode, data)));

export const disableTwoFactor = createServerFn({ method: 'POST' })
  .validator(password)
  .handler(async ({ data }) => done(await callAuth(STAFF_AUTH_PATHS.disableTwoFactor, data)));

export const newRecoveryCodes = createServerFn({ method: 'POST' })
  .validator(password)
  .handler(async ({ data }): Promise<AuthResult<{ recoveryCodes: string[] }>> => {
    const result = await callAuth<{ backupCodes: string[] }>(
      STAFF_AUTH_PATHS.newRecoveryCodes,
      data,
    );
    return result.ok ? { ok: true, data: { recoveryCodes: result.data.backupCodes } } : result;
  });
