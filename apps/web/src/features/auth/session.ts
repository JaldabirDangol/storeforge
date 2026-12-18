import { getStaffSession } from '../../server/staff-auth';
import type { AuthResult, StaffSession } from '../../server/auth-response';

/**
 * The dashboard checks the session before every page. In the browser the
 * answer is reused for a minute so moving between pages does not wait on the
 * API each time; the API still checks the session on every data call.
 */
const TTL_MS = 60_000;
let cached: { at: number; result: AuthResult<StaffSession | null> } | null = null;

export async function loadStaffSession(): Promise<AuthResult<StaffSession | null>> {
  const inBrowser = typeof window !== 'undefined';
  if (inBrowser && cached && Date.now() - cached.at < TTL_MS) return cached.result;
  const result = await getStaffSession();
  if (inBrowser && result.ok) cached = { at: Date.now(), result };
  return result;
}

/** Call after sign-in, sign-out or accepting an invitation. */
export function forgetStaffSession() {
  cached = null;
}
