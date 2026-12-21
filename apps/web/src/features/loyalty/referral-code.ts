/**
 * A friend's referral link (`/?ref=CODE`) is kept in the browser until checkout, where the
 * server decides whether it applies.
 */
const KEY = 'referralCode';
const CODE = /^[A-Z0-9]{8}$/;

export function keepReferralCode(search: string): void {
  const code = new URLSearchParams(search).get('ref')?.trim().toUpperCase();
  if (code && CODE.test(code)) store(code);
}

export function keptReferralCode(): string {
  try {
    const code = globalThis.localStorage.getItem(KEY) ?? '';
    return CODE.test(code) ? code : '';
  } catch {
    return '';
  }
}

export const forgetReferralCode = () => store(null);

function store(code: string | null): void {
  try {
    if (code) globalThis.localStorage.setItem(KEY, code);
    else globalThis.localStorage.removeItem(KEY);
  } catch {
    // Private windows may refuse storage; the code can still be typed.
  }
}
