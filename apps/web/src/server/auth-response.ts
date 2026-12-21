/**
 * Staff auth endpoints on the API (Better Auth mounted at /api/v1/auth, see
 * docs/security/authentication.md and docs/api/conventions.md). Every path the
 * web app uses lives here, so a change on the API side is a one-line change.
 *
 * Paths follow Better Auth 1.7's defaults with the email/password and
 * organization plugins. They are assumptions until the API module lands.
 */
export const STAFF_AUTH_PATHS = {
  enableTwoFactor: '/api/v1/auth/two-factor/enable',
  verifyTotp: '/api/v1/auth/two-factor/verify-totp',
  verifyRecoveryCode: '/api/v1/auth/two-factor/verify-backup-code',
  disableTwoFactor: '/api/v1/auth/two-factor/disable',
  newRecoveryCodes: '/api/v1/auth/two-factor/generate-backup-codes',
  session: '/api/v1/auth/get-session',
  signIn: '/api/v1/auth/sign-in/email',
  signUp: '/api/v1/auth/sign-up/email',
  signOut: '/api/v1/auth/sign-out',
  requestPasswordReset: '/api/v1/auth/request-password-reset',
  resetPassword: '/api/v1/auth/reset-password',
  getInvitation: (id: string) =>
    `/api/v1/auth/organization/get-invitation?id=${encodeURIComponent(id)}`,
  acceptInvitation: '/api/v1/auth/organization/accept-invitation',
} as const;

/** What a page needs to know about a failed call. No stack, no raw body. */
export interface AuthFailure {
  ok: false;
  status: number;
  /** Better Auth error code (e.g. INVALID_EMAIL_OR_PASSWORD) or our own. */
  code: string;
  /** From a problem-details body or the x-request-id header, for support. */
  requestId?: string;
}
export type AuthResult<T> = { ok: true; data: T } | AuthFailure;

/** The API could not be reached at all (container down, DNS, timeout). */
export const API_UNREACHABLE: AuthFailure = { ok: false, status: 503, code: 'API_UNREACHABLE' };

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

async function readJson(res: Response): Promise<unknown> {
  const text = await res.text();
  if (!text) return null;
  try {
    return JSON.parse(text) as unknown;
  } catch {
    // Not JSON (an HTML error page from a proxy): treat as no body.
    return null;
  }
}

/**
 * Turns an API response into an AuthResult. Errors keep only a code and the
 * request id: Better Auth sends { code, message }, our own API problem details
 * ({ type, title, status, requestId }).
 */
export async function readAuthResponse<T>(res: Response): Promise<AuthResult<T>> {
  const body = await readJson(res);
  if (res.ok) return { ok: true, data: body as T };
  const record = isRecord(body) ? body : {};
  const code =
    typeof record.code === 'string'
      ? record.code
      : typeof record.type === 'string'
        ? (record.type.split('/').pop() ?? `HTTP_${res.status}`)
        : `HTTP_${res.status}`;
  const requestId =
    typeof record.requestId === 'string'
      ? record.requestId
      : (res.headers.get('x-request-id') ?? undefined);
  return { ok: false, status: res.status, code, ...(requestId ? { requestId } : {}) };
}

/** Where to go after signing in: only dashboard paths, never another host. */
export function safeAdminRedirect(value: unknown): string {
  if (typeof value !== 'string') return '/admin';
  if (!value.startsWith('/admin') || value.startsWith('//') || value.includes('\\')) {
    return '/admin';
  }
  return value;
}

/** Minimal session shape the dashboard reads. */
export interface StaffSession {
  user: {
    id: string;
    name: string;
    email: string;
    image?: string | null;
    twoFactorEnabled?: boolean | null;
  };
  session: { activeOrganizationId?: string | null };
}

export interface Invitation {
  id: string;
  email: string;
  role: string;
  status: 'pending' | 'accepted' | 'rejected' | 'canceled';
  expiresAt: string;
  organizationName?: string;
  inviterEmail?: string;
}

/** The invitation as the page should present it. */
export type InvitationState = 'open' | 'expired' | 'cancelled' | 'used';

export function invitationState(invitation: Invitation, now = new Date()): InvitationState {
  if (invitation.status === 'canceled' || invitation.status === 'rejected') return 'cancelled';
  if (invitation.status === 'accepted') return 'used';
  if (new Date(invitation.expiresAt).getTime() <= now.getTime()) return 'expired';
  return 'open';
}
