/**
 * Browser-side client for the Team screen. Members and invitations are Better Auth's
 * organization endpoints on the dashboard host (`/api/v1/auth/organization/*`); the api
 * decides who may do what (docs/security/authentication.md). `me` is our own admin API.
 */
import { createApiClient } from '@storeforge/api-client';
import type { StaffRole } from '@storeforge/contracts';
import { toResult, type ApiResult, type StaffMe } from '../catalog/api';

export interface Member {
  id: string;
  userId: string;
  role: StaffRole;
  user: { name: string; email: string };
}

export interface TeamInvitation {
  id: string;
  email: string;
  role: StaffRole;
  status: 'pending' | 'accepted' | 'rejected' | 'canceled';
  expiresAt: string;
}

/** Every role that can be given to someone else. The owner role never is. */
export type GrantableRole = Exclude<StaffRole, 'owner'>;

export interface TeamApi {
  me(): Promise<ApiResult<StaffMe>>;
  members(): Promise<ApiResult<Member[]>>;
  invitations(): Promise<ApiResult<TeamInvitation[]>>;
  invite(email: string, role: GrantableRole, resend?: boolean): Promise<ApiResult<unknown>>;
  cancelInvitation(invitationId: string): Promise<ApiResult<unknown>>;
  changeRole(memberId: string, role: GrantableRole): Promise<ApiResult<unknown>>;
  remove(memberId: string): Promise<ApiResult<unknown>>;
}

const BASE = '/api/v1/auth/organization';

function failure(status: number, code: string, message: string, requestId?: string | null) {
  return {
    ok: false as const,
    status,
    code,
    message,
    fields: {},
    ...(requestId ? { requestId } : {}),
  };
}

/** Better Auth answers errors as `{ code, message }`, written to be shown. */
export async function callOrganization<T>(
  path: string,
  body?: unknown,
  fetcher: typeof fetch = globalThis.fetch,
): Promise<ApiResult<T>> {
  let response: Response;
  try {
    response = await fetcher(`${BASE}/${path}`, {
      method: body === undefined ? 'GET' : 'POST',
      ...(body === undefined
        ? {}
        : { headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }),
    });
  } catch {
    return failure(0, 'NETWORK', 'We could not reach the server. Check your connection.');
  }
  const data = (await response.json().catch(() => null)) as Record<string, unknown> | null;
  if (response.ok) return { ok: true, data: data as T, etag: null };
  const code = typeof data?.code === 'string' ? data.code : `HTTP_${response.status}`;
  const message =
    response.status < 500 && typeof data?.message === 'string'
      ? data.message
      : 'Something went wrong on our side. Try again.';
  return failure(response.status, code, message, response.headers.get('x-request-id'));
}

export function createTeamApi(): TeamApi {
  // Built on first use: the page also renders on the server, which has no `window`.
  let client: ReturnType<typeof createApiClient> | undefined;
  const admin = () =>
    (client ??= createApiClient({
      baseUrl: window.location.origin,
      fetch: (request) => globalThis.fetch(request),
    }));
  return {
    me: () => toResult(() => admin().GET('/api/v1/admin/me')) as Promise<ApiResult<StaffMe>>,
    members: async () => {
      const result = await callOrganization<{ members: Member[] }>('list-members');
      return result.ok ? { ...result, data: result.data.members } : result;
    },
    invitations: () => callOrganization<TeamInvitation[]>('list-invitations'),
    invite: (email, role, resend) =>
      callOrganization('invite-member', { email, role, ...(resend ? { resend: true } : {}) }),
    cancelInvitation: (invitationId) => callOrganization('cancel-invitation', { invitationId }),
    changeRole: (memberId, role) => callOrganization('update-member-role', { memberId, role }),
    remove: (memberId) => callOrganization('remove-member', { memberIdOrEmail: memberId }),
  };
}

let browserApi: TeamApi | undefined;

export function browserTeamApi(): TeamApi {
  browserApi ??= createTeamApi();
  return browserApi;
}
